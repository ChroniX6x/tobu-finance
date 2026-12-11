import { Router, type Request, type Response } from 'express';
import { Types, type ClientSession } from 'mongoose';
import { DateTime } from 'luxon';
import { QueryLinkedDeletePreviewSchema, QueryTransactionDeleteSchema } from '@tobu/contracts/transactions';
import Transaction from '../models/Transaction.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import { CreateTx, PatchTx, QueryTx, monthFromYYYYMM } from '../validation/transactions.js';
import { requireAccountContext, resolveAccountContext } from '../auth/account-context.js';
import { User } from '../auth/models.js';
import { activityRoute, creationReply, changedPatch, requireMutationProof, validateReferences, DomainRejection } from '../services/activity-route.js';
import { creationId, fingerprint } from '../services/creation-proof.js';
import { activityCommand, type ActivityIntent } from '../services/activity-writer.js';
import { childDatesAgree, resolveCreateDates, resolvePatchDates, type MonthRuleError } from '../lib/transaction-dates.js';
import { foreignReference, isObjectId, requireAccountAccess } from '../auth/account-access.js';
import Recurrence from '../models/Recurrence.js';
import RecurrenceOccurrence from '../models/RecurrenceOccurrence.js';
import RecurrenceRevision from '../models/RecurrenceRevision.js';
import RecurrenceRoot from '../models/RecurrenceRoot.js';
import Event from '../models/Event.js';
import { recurrenceAmountAdoptionEnabled, recurrenceAssignmentEnabled, recurrenceDetailReadEnabled, recurrenceInteropEnabled, recurrenceLinkedDeleteEnabled, recurrenceLinkEnabled } from '../config/recurrence-features.js';
import { deleteLinkedTransaction, linkedDeleteIdentity, readLinkedDelete, verifyLinkedDelete } from '../services/recurrence-transaction-delete.js';
import { recurrenceUpdateActivityScope, writeNextRecurrenceRevision, type RecurrenceRevisionHead } from '../services/recurrence-update.js';
import { now } from '../lib/clock.js';
import { readRecurrenceBookings } from '../services/recurrence-insights.js';

const r = Router();

function withoutTransactionProvenance<T extends { provenance?: unknown }>(transaction: T) {
    const projected = { ...transaction };
    delete projected.provenance;
    return projected;
}

/** The transaction must exist and belong to an account of the caller; otherwise 404 (indistinguishable). */
async function loadAuthorizedTransaction(req: Request, res: Response, id: unknown) {
    const target = isObjectId(id) ? await Transaction.findById(id, { accountId: 1, parentTransactionId: 1, categoryId: 1 }).lean() : null;
    if (!target) {
        res.sendStatus(404);
        return null;
    }
    return (await requireAccountAccess(req, res, target.accountId)) ? target : null;
}

/** Category, payer and recurrence of a write must belong to the same account. Answers 422 and returns false otherwise. */
async function referencesBelongToAccount(res: Response, accountId: unknown, refs: { categoryId?: unknown; paidByMemberId?: unknown; recurrenceId?: unknown }): Promise<boolean> {
    let field = await foreignReference(accountId, { categoryId: refs.categoryId, memberIds: { paidByMemberId: refs.paidByMemberId } });
    if (!field && refs.recurrenceId && !(await Recurrence.exists({ _id: refs.recurrenceId, accountId }))) field = 'recurrenceId';
    if (!field) return true;
    res.status(422).json({ error: 'REFERENCE_NOT_IN_ACCOUNT', field });
    return false;
}

// ─── helpers ──────────────────────────────────────────────────────────────────

/** Business rule violation inside a transaction: aborts it and is answered with the given status/body. */
const HttpError = DomainRejection;

const monthRuleStatus = (error: MonthRuleError) => (error === 'MONTH_REQUIRED' ? { status: 422, body: { error, message: 'Provide bookDate or month.' } } : { status: 422, body: { error } });

function failMonthRule(error: MonthRuleError): never {
    const { status, body } = monthRuleStatus(error);
    throw new HttpError(status, body);
}

/**
 * Serializes concurrent split writes: children are separate documents, so two transactions that only read the parent
 * would not conflict (write skew: split sum, children left behind after a date change). A write to the parent makes
 * them conflict; MongoDB aborts one and the driver reruns it against the committed state.
 */
async function lockParent(parentId: Types.ObjectId, session: ClientSession): Promise<void> {
    await Transaction.updateOne({ _id: parentId }, { $inc: { mutationVersion: 1 }, $set: { updatedAt: DateTime.utc().toJSDate() } }, { session, timestamps: false });
}

/** Sum amountMinor of all direct children of a parent (excluding one optional id). */
async function sumChildren(parentId: Types.ObjectId, session: ClientSession, excludeId?: Types.ObjectId): Promise<number> {
    const parent = await Transaction.findById(parentId, { accountId: 1 }).session(session);
    if (!parent) throw new HttpError(422, { error: 'PARENT_NOT_FOUND' });
    if (await Transaction.exists({ parentTransactionId: parentId, accountId: { $ne: parent.accountId } }).session(session)) throw new HttpError(422, { error: 'SPLIT_ACCOUNT_MISMATCH' });
    const match: Record<string, unknown> = { parentTransactionId: parentId, accountId: parent.accountId };
    if (excludeId) match._id = { $ne: excludeId };
    const agg = await Transaction.aggregate<{ total: number }>([{ $match: match }, { $group: { _id: null, total: { $sum: '$amountMinor' } } }]).session(session);
    return agg[0]?.total ?? 0;
}

// ─── GET /api/transactions ────────────────────────────────────────────────────

r.get('/', validateQuery(QueryTx), async (req, res) => {
    const { accountId, transactionId, month, monthFrom, monthTo, status, q: search, parentTransactionId: ptxId, categoryIds, page, pageSize, sort } = (req as Request & { q: ReturnType<typeof QueryTx.parse> }).q;
    if (!(await requireAccountAccess(req, res, accountId))) return;

    // Determine mode: parent-list mode (default) vs. child-list mode (explicit ObjectId)
    const isParentMode = !ptxId || ptxId === 'null';

    const filter: Record<string, unknown> = {
        accountId: new Types.ObjectId(accountId),
        parentTransactionId: isParentMode ? null : new Types.ObjectId(ptxId)
    };
    if (transactionId) filter._id = new Types.ObjectId(transactionId);

    if (status) filter.status = status;

    // Build $or clauses for category and search filters
    const orClauses: Array<Record<string, unknown>> = [];

    // Category filter with support for __UNCATEGORIZED__ marker
    // Ensure categoryIds is always an array (query parsers might return string for single value)
    const categoryIdsArray = categoryIds ? (Array.isArray(categoryIds) ? categoryIds : [categoryIds]) : [];

    if (categoryIdsArray.length > 0) {
        const hasUncategorized = categoryIdsArray.includes('__UNCATEGORIZED__');
        const realCategoryIds = categoryIdsArray.filter((id: string) => id !== '__UNCATEGORIZED__').map((id: string) => new Types.ObjectId(id));

        if (hasUncategorized && realCategoryIds.length > 0) {
            // Combine: uncategorized OR specific categories
            orClauses.push({ categoryId: null });
            orClauses.push({ categoryId: { $in: realCategoryIds } });
        } else if (hasUncategorized) {
            // Only uncategorized
            filter.categoryId = null;
        } else if (realCategoryIds.length > 0) {
            // Only specific categories
            filter.categoryId = { $in: realCategoryIds };
        }
    }

    if (month) {
        filter.month = monthFromYYYYMM(month);
    } else if (monthFrom || monthTo) {
        const range: Record<string, Date> = {};
        if (monthFrom) range.$gte = monthFromYYYYMM(monthFrom);
        if (monthTo) range.$lte = monthFromYYYYMM(monthTo);
        filter.month = range;
    }

    // Search filter
    if (search) {
        const literal = search.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
        const searchOr = [{ title: { $regex: literal, $options: 'i' } }, { notes: { $regex: literal, $options: 'i' } }];

        // If we already have category OR clauses, we need to combine with $and
        if (orClauses.length > 0) {
            filter.$and = [{ $or: orClauses }, { $or: searchOr }];
        } else {
            filter.$or = searchOr;
        }
    } else if (orClauses.length > 0) {
        // Only category OR clauses, no search
        filter.$or = orClauses;
    }

    const sortField = sort.startsWith('amount') ? 'amountMinor' : 'bookDate';
    const sortDir = sort.endsWith('Asc') ? 1 : -1;
    const skip = (page - 1) * pageSize;

    const [parents, total] = await Promise.all([
        Transaction.find(filter)
            .sort({ [sortField]: sortDir, _id: 1 })
            .skip(skip)
            .limit(pageSize)
            .lean(),
        Transaction.countDocuments(filter)
    ]);

    let items: unknown[];

    if (isParentMode && parents.length > 0) {
        const revisionIds = parents.flatMap((parent) => (parent.provenance?.generatedFrom ? [parent.provenance.generatedFrom.sourceRevisionId] : []));
        const adoptionRootIds = recurrenceAmountAdoptionEnabled ? parents.flatMap((parent) => (parent.status === 'pending' && parent.provenance?.generatedFrom ? [parent.provenance.generatedFrom.recurrenceId] : [])) : [];
        const adoptionRoots = adoptionRootIds.length ? await RecurrenceRoot.find({ _id: { $in: adoptionRootIds }, accountId }, { currentRevisionId: 1, mutationVersion: 1 }).lean() : [];
        revisionIds.push(...adoptionRoots.map((root) => root.currentRevisionId));
        const adoptionRootsById = new Map(adoptionRoots.map((root) => [String(root._id), root]));
        const revisions = revisionIds.length ? await RecurrenceRevision.find({ _id: { $in: revisionIds }, accountId }).lean() : [];
        const revisionsById = new Map(revisions.map((revision) => [String(revision._id), revision]));
        // Batch-fetch all children for the returned page of parents in one query
        const parentIds = parents.map((p) => p._id);
        const historicalRootIds = parents.flatMap((parent) => (parent.provenance?.generatedFrom ? [String(parent.provenance.generatedFrom.recurrenceId)] : []));
        const recurrenceBookings = recurrenceInteropEnabled ? await readRecurrenceBookings(req, accountId, { parentIds, historicalRootIds }) : undefined;
        if (recurrenceBookings === null) return res.sendStatus(404);
        const bookingLinks = new Map(recurrenceBookings?.links.map(({ transactionId, recurrenceId, occurrenceKey }) => [transactionId, { recurrenceId, occurrenceKey }]));
        const allChildren = await Transaction.find({ accountId: new Types.ObjectId(accountId), parentTransactionId: { $in: parentIds } })
            .sort({ amountMinor: -1, _id: 1 })
            .lean();

        // Group children by parentTransactionId string key
        const childMap = new Map<string, typeof allChildren>();
        for (const child of allChildren) {
            const pid = (child.parentTransactionId as Types.ObjectId).toString();
            if (!childMap.has(pid)) childMap.set(pid, []);
            childMap.get(pid)!.push(child);
        }

        items = parents.map((parent) => {
            const origin = parent.provenance?.generatedFrom;
            const revision = origin && revisionsById.get(String(origin.sourceRevisionId));
            const assignment = parent.provenance?.currentAssignment;
            const bookingLink = bookingLinks.get(String(parent._id)) ?? null;
            const assignmentTarget = recurrenceInteropEnabled ? bookingLink : assignment && { recurrenceId: String(assignment.recurrenceId), occurrenceKey: assignment.occurrenceKey };
            const verifiedOrigin = origin && (!recurrenceInteropEnabled || (recurrenceBookings?.live.has(String(origin.recurrenceId)) && (bookingLink !== null || !assignment)));
            const adoptionRoot =
                parent.status === 'pending' &&
                origin &&
                assignment &&
                String(assignment.recurrenceId) === String(origin.recurrenceId) &&
                String(assignment.sourceRevisionId) === String(origin.sourceRevisionId) &&
                assignment.occurrenceKey === origin.occurrenceKey
                    ? adoptionRootsById.get(String(origin.recurrenceId))
                    : undefined;
            const template = adoptionRoot && revisionsById.get(String(adoptionRoot.currentRevisionId));
            return {
                ...withoutTransactionProvenance(parent),
                ...(recurrenceInteropEnabled ? { recurrenceOccurrenceLink: bookingLink } : {}),
                ...(!parent.parentTransactionId && (assignment || (origin && parent.status === 'pending'))
                    ? { transactionDeletePolicy: recurrenceLinkedDeleteEnabled && assignmentTarget && parent.provenance?.origin === 'manual' ? 'linked' : 'protected' }
                    : {}),
                ...(recurrenceAssignmentEnabled && assignmentTarget && !parent.parentTransactionId && (!origin || parent.status === 'booked') ? { recurrenceAssignment: assignmentTarget } : {}),
                ...(recurrenceLinkEnabled && !parent.parentTransactionId && !origin && !assignment && !parent.recurrenceId && !('isRecurring' in parent && parent.isRecurring === true) ? { recurrenceLinkAllowed: true as const } : {}),
                ...(origin && revision && String(revision.recurrenceId) === String(origin.recurrenceId)
                    ? {
                          generatedBooking: {
                              title: revision.config.title,
                              ...(verifiedOrigin ? { recurrenceId: String(origin.recurrenceId), ...(recurrenceDetailReadEnabled ? { sourceRevisionId: String(revision._id) } : {}) } : {}),
                              occurrenceKey: origin.occurrenceKey,
                              requiresPositiveAmount: revision.config.expectedAmountMinor === 0,
                              ...(verifiedOrigin && adoptionRoot && template && !template.discardedAt && String(template.recurrenceId) === String(adoptionRoot._id)
                                  ? { amountAdoption: { expectedVersion: adoptionRoot.mutationVersion, transactionVersion: parent.mutationVersion ?? 0, expectedAmountMinor: template.config.expectedAmountMinor } }
                                  : {})
                          }
                      }
                    : {}),
                children: (childMap.get(String(parent._id)) ?? []).map(withoutTransactionProvenance)
            };
        });
    } else {
        // Child-list mode or empty page: no embedding needed
        items = parents.map(withoutTransactionProvenance);
    }

    res.json({ items, total, page, pageSize });
});

// ─── POST /api/transactions ───────────────────────────────────────────────────

r.post('/', validateBody(CreateTx), async (req, res) => {
    const b = (req as any).data;
    const isChild = !!b.parentTransactionId;
    const context = await requireAccountContext(req, res, b.accountId);
    if (!context) return;
    // A split child may echo the parent's stored (possibly legacy, non-carrier) bookDate; the locked parent is re-checked in the transaction.
    const echoParent = isChild && isObjectId(b.parentTransactionId) ? await Transaction.findOne({ _id: b.parentTransactionId, accountId: new Types.ObjectId(b.accountId) }, { bookDate: 1 }).lean() : null;
    const dates = resolveCreateDates(b.bookDate, b.month, echoParent?.bookDate ?? null);
    if (!dates.ok) {
        const { status, body } = monthRuleStatus(dates.error);
        return res.status(status).json(body);
    }
    if (!(await referencesBelongToAccount(res, b.accountId, { categoryId: b.categoryId, paidByMemberId: b.paidByMemberId }))) return;

    const domainId = creationId(req, res, 'transaction', b);
    if (!domainId) return;
    return activityRoute(
        req,
        res,
        async (session, emit) => {
            await validateReferences(b.accountId, session, { categoryId: b.categoryId, memberIds: [b.paidByMemberId] });
            let parentDoc: InstanceType<typeof Transaction> | null = null;

            if (isChild) {
                // The parent is looked up inside the target account, so a parent of another account is never even read.
                parentDoc = await Transaction.findOne({ _id: b.parentTransactionId, accountId: new Types.ObjectId(b.accountId) }).session(session);
                if (!parentDoc) throw new HttpError(422, { error: 'PARENT_NOT_FOUND' });
                if (parentDoc.parentTransactionId) throw new HttpError(422, { error: 'PARENT_IS_CHILD' });
                await validateReferences(parentDoc.accountId, session, { memberIds: [parentDoc.paidByMemberId] });

                // check split constraint
                const assigned = await sumChildren(parentDoc._id as Types.ObjectId, session, domainId);
                if (assigned + b.amountMinor > parentDoc.amountMinor) {
                    throw new HttpError(422, { error: 'SPLIT_CONSTRAINT_EXCEEDED', assigned, parentTotal: parentDoc.amountMinor });
                }
                // Children inherit bookDate and month; explicit values must agree with the parent.
                if (!childDatesAgree(parentDoc, { month: dates.value.month, ...(b.bookDate ? { bookDate: dates.value.bookDate } : {}) })) {
                    throw new HttpError(422, { error: 'CHILD_DATES_MUST_MATCH_PARENT' });
                }
            }

            const doc: Record<string, unknown> = {
                _id: domainId,
                accountId: new Types.ObjectId(b.accountId),
                categoryId: b.categoryId ? new Types.ObjectId(b.categoryId) : null,
                title: b.title,
                notes: b.notes ?? null,
                amountMinor: b.amountMinor,
                month: isChild ? parentDoc!.month : dates.value.month,
                bookDate: isChild ? parentDoc!.bookDate : dates.value.bookDate,
                status: parentDoc?.provenance?.origin === 'generated' ? parentDoc.status : (b.status ?? 'pending'),
                isFromSharedAccount: isChild ? parentDoc!.isFromSharedAccount : b.isFromSharedAccount,
                paidByMemberId: isChild ? parentDoc!.paidByMemberId : b.paidByMemberId ? new Types.ObjectId(b.paidByMemberId) : null,
                parentTransactionId: isChild ? new Types.ObjectId(b.parentTransactionId) : null,
                // Only a future explicit domain command may create an occurrence link.
                recurrenceId: null,
                // type: always from parent for children
                type: isChild ? parentDoc!.type : b.type
            };

            const intents: ActivityIntent[] = [
                {
                    code: isChild ? 'transaction.splitChildCreated' : 'transaction.created',
                    subject: { kind: 'transaction', id: String(domainId) },
                    params: {
                        transactionId: String(domainId),
                        ...(isChild ? { parentTransactionId: b.parentTransactionId } : {}),
                        type: doc.type as 'income' | 'expense',
                        amountMinor: b.amountMinor,
                        title: b.title,
                        ...(b.categoryId ? { categoryId: b.categoryId } : {})
                    }
                } as ActivityIntent
            ];
            await emit(context, `transaction:create:${domainId}`, intents, async () => {
                if (parentDoc) await lockParent(parentDoc._id as Types.ObjectId, session);
                await Transaction.create([doc], { session });
                return true;
            });
            return creationReply(await Transaction.findById(domainId).session(session));
        },
        async (readSession) => creationReply(await Transaction.findById(domainId).session(readSession))
    );
});

// ─── PATCH /api/transactions/:id ─────────────────────────────────────────────

r.patch('/:id', validateBody(PatchTx), async (req, res) => {
    const { id } = req.params;
    const b = (req as Request & { data: ReturnType<typeof PatchTx.parse> }).data;

    const target = await loadAuthorizedTransaction(req, res, id);
    if (!target) return;
    if (!(await referencesBelongToAccount(res, target.accountId, { categoryId: b.categoryId, paidByMemberId: b.paidByMemberId }))) return;

    const context = await requireAccountContext(req, res, target.accountId);
    if (!context) return;
    const adoption = b.adoptTemplateAmount;
    if (adoption && !recurrenceAmountAdoptionEnabled) return res.status(404).json({ error: 'RECURRENCE_NOT_AVAILABLE' });
    const adoptionIdentity = adoption ? `v18:book:${context.account.accountId}:${String(target._id)}:${context.actor.userId}:${adoption.commandId}:${fingerprint(b)}` : undefined;
    return activityRoute(req, res, async (session, emit) => {
        if (!(await User.exists({ _id: context.actor.userId, isActive: true }).session(session))) return { status: 401 };
        if (!(await resolveAccountContext(req, target.accountId, session))) return { status: 404 };
        const prev = await Transaction.findOne({ _id: id, accountId: target.accountId }).session(session);
        if (!prev) return { status: 404 };
        if (adoptionIdentity) {
            // A committed booking event witnesses the entire atomic write, including any revision.
            const receipt = await Event.exists({
                accountId: prev.accountId,
                commandId: activityCommand(adoptionIdentity).commandId,
                code: 'transaction.booked',
                'subject.id': String(prev._id)
            }).session(session);
            if (receipt) {
                requireMutationProof(req, adoptionIdentity);
                return { status: 200, body: prev };
            }
        }
        await validateReferences(prev.accountId, session, {
            categoryId: b.categoryId !== undefined ? b.categoryId : prev.categoryId,
            memberIds: [b.paidByMemberId !== undefined ? b.paidByMemberId : prev.paidByMemberId],
            recurrenceId: prev.recurrenceId
        });

        const isChild = !!prev.parentTransactionId;

        // Children: block changes to inherited fields
        if (isChild) {
            if (b.type !== undefined) throw new HttpError(422, { error: 'CHILD_FIELD_IMMUTABLE', field: 'type' });
            if (b.isFromSharedAccount !== undefined) throw new HttpError(422, { error: 'CHILD_FIELD_IMMUTABLE', field: 'isFromSharedAccount' });
            if (b.paidByMemberId !== undefined) throw new HttpError(422, { error: 'CHILD_FIELD_IMMUTABLE', field: 'paidByMemberId' });
        }

        // Build next state for cross-field validation
        const nextBookDate = 'bookDate' in b ? b.bookDate : prev.bookDate ? prev.bookDate.toISOString() : null;
        const nextStatus = b.status ?? prev.status;
        if (prev.status === 'booked' && nextStatus === 'pending' && prev.provenance?.origin === 'generated') {
            const origin = prev.provenance.generatedFrom;
            const assignment = prev.provenance.currentAssignment;
            if (
                !origin ||
                !assignment ||
                String(origin.recurrenceId) !== String(assignment.recurrenceId) ||
                origin.occurrenceKey !== assignment.occurrenceKey ||
                String(origin.sourceRevisionId) !== String(assignment.sourceRevisionId) ||
                !(await RecurrenceOccurrence.exists({
                    accountId: prev.accountId,
                    recurrenceId: assignment.recurrenceId,
                    occurrenceKey: assignment.occurrenceKey,
                    sourceRevisionId: assignment.sourceRevisionId,
                    parentTransactionId: prev._id,
                    resolution: 'generated'
                }).session(session))
            )
                throw new HttpError(422, { error: 'OCCURRENCE_ACTION_REQUIRED' });
        }
        const nextIsShared = b.isFromSharedAccount ?? prev.isFromSharedAccount;
        const nextPaidBy = 'paidByMemberId' in b ? b.paidByMemberId : String(prev.paidByMemberId ?? '');
        if (adoption) {
            if (isChild || b.status !== 'booked' || prev.provenance?.origin !== 'generated') throw new HttpError(422, { error: 'TEMPLATE_AMOUNT_ADOPTION_REQUIRES_GENERATED_CONFIRM' });
            if (prev.status !== 'pending' || (prev.mutationVersion ?? 0) !== adoption.transactionVersion) throw new HttpError(409, { error: 'VERSION_STALE' });
        }

        if (isChild && prev.status !== nextStatus) {
            const generatedParent = await Transaction.exists({ _id: prev.parentTransactionId, accountId: prev.accountId, 'provenance.origin': 'generated' }).session(session);
            if (generatedParent) throw new HttpError(422, { error: 'CHILD_FIELD_IMMUTABLE', field: 'status' });
        }
        if (prev.status === 'pending' && nextStatus === 'booked' && prev.provenance?.origin === 'generated') {
            const origin = prev.provenance.generatedFrom;
            const revision = origin && (await RecurrenceRevision.findOne({ _id: origin.sourceRevisionId, recurrenceId: origin.recurrenceId, accountId: prev.accountId }).session(session).lean());
            const occurrence =
                origin &&
                (await RecurrenceOccurrence.exists({
                    accountId: prev.accountId,
                    recurrenceId: origin.recurrenceId,
                    occurrenceKey: origin.occurrenceKey,
                    sourceRevisionId: origin.sourceRevisionId,
                    resolution: 'generated',
                    parentTransactionId: prev._id
                }).session(session));
            const assignment = prev.provenance.currentAssignment;
            if (
                !origin ||
                !revision ||
                !occurrence ||
                !assignment ||
                String(assignment.recurrenceId) !== String(origin.recurrenceId) ||
                String(assignment.sourceRevisionId) !== String(origin.sourceRevisionId) ||
                assignment.occurrenceKey !== origin.occurrenceKey
            )
                throw new HttpError(422, { error: 'INVALID_GENERATED_BOOKING_SOURCE' });
            if (revision.config.expectedAmountMinor === 0 && (b.amountMinor ?? prev.amountMinor) <= 0) throw new HttpError(422, { error: 'GENERATED_BOOKING_REQUIRES_AMOUNT' });
        }
        if (nextStatus === 'booked' && !nextBookDate) throw new HttpError(422, { error: 'BOOKED_REQUIRES_BOOKDATE' });
        if (nextIsShared === false && !nextPaidBy) throw new HttpError(422, { error: 'PRIVATE_REQUIRES_PAIDBYMEMBER' });
        if ('bookDate' in b && b.bookDate === null && nextStatus === 'booked') throw new HttpError(422, { error: 'CANNOT_CLEAR_BOOKDATE_WHILE_BOOKED' });

        // bookDate + month: the date decides the month, a conflicting month is rejected before anything is written
        const dates = resolvePatchDates(prev, { ...(b.bookDate !== undefined ? { bookDate: b.bookDate } : {}), ...(b.month !== undefined ? { month: b.month } : {}) });
        if (!dates.ok) failMonthRule(dates.error);
        let parentDoc: InstanceType<typeof Transaction> | null = null;
        if (isChild) {
            parentDoc = await Transaction.findOne({ _id: prev.parentTransactionId, accountId: prev.accountId }).session(session);
            if (!parentDoc) throw new HttpError(422, { error: 'PARENT_NOT_FOUND' });
            if (!childDatesAgree(parentDoc, dates.value)) {
                throw new HttpError(422, { error: 'CHILD_FIELD_IMMUTABLE', field: dates.value.bookDate !== undefined ? 'bookDate' : 'month' });
            }
        }

        // Split constraints
        if (typeof b.amountMinor === 'number') {
            if (isChild) {
                const assignedWithoutThis = await sumChildren(parentDoc!._id as Types.ObjectId, session, prev._id as Types.ObjectId);
                if (assignedWithoutThis + b.amountMinor > parentDoc!.amountMinor) {
                    throw new HttpError(422, { error: 'SPLIT_CONSTRAINT_EXCEEDED', assignedWithoutThis, parentTotal: parentDoc!.amountMinor });
                }
            } else {
                // parent amount shrinking: check children still fit
                const assigned = await sumChildren(prev._id as Types.ObjectId, session);
                if (assigned > b.amountMinor) {
                    throw new HttpError(422, { error: 'SPLIT_CONSTRAINT_EXCEEDED', assigned, newParentTotal: b.amountMinor });
                }
            }
        }

        // Build patch
        let patch: Record<string, unknown> = {};
        if (b.categoryId !== undefined) patch.categoryId = b.categoryId ? new Types.ObjectId(b.categoryId) : null;
        if (b.title !== undefined) patch.title = b.title;
        if (b.notes !== undefined) patch.notes = b.notes ?? null;
        if (b.type !== undefined) patch.type = b.type;
        if (typeof b.amountMinor === 'number') patch.amountMinor = b.amountMinor;
        if (b.status !== undefined) patch.status = b.status;
        if (b.isFromSharedAccount !== undefined) patch.isFromSharedAccount = b.isFromSharedAccount;
        if (b.paidByMemberId !== undefined) patch.paidByMemberId = b.paidByMemberId ? new Types.ObjectId(b.paidByMemberId) : null;
        if (dates.value.bookDate !== undefined) patch.bookDate = dates.value.bookDate;
        if (dates.value.month !== undefined) patch.month = dates.value.month;

        patch = changedPatch(prev.toObject() as unknown as Record<string, unknown>, patch);
        // Nothing to change (e.g. a month equal to the stored one): no write, not even updatedAt.
        if (Object.keys(patch).length === 0) return { status: 200, body: prev };
        if (!isChild && (await Transaction.exists({ parentTransactionId: prev._id, accountId: { $ne: prev.accountId } }).session(session))) throw new HttpError(422, { error: 'SPLIT_ACCOUNT_MISMATCH' });

        const intents: ActivityIntent[] = [];
        const subject = { kind: 'transaction' as const, id: String(prev._id) };
        const fields = Object.keys(patch).filter((key) => key !== 'status');
        if (fields.length)
            intents.push({
                code: 'transaction.updated',
                subject,
                params: {
                    transactionId: String(prev._id),
                    changedFields: fields,
                    ...(patch.amountMinor !== undefined ? { amountMinor: { from: prev.amountMinor, to: patch.amountMinor } } : {}),
                    ...(patch.categoryId !== undefined ? { categoryId: { from: prev.categoryId ? String(prev.categoryId) : null, to: patch.categoryId ? String(patch.categoryId) : null } } : {})
                }
            } as ActivityIntent);
        if (prev.status !== nextStatus)
            intents.push(
                nextStatus === 'booked'
                    ? { code: 'transaction.booked', subject, params: { transactionId: String(prev._id), type: (patch.type ?? prev.type) as 'income' | 'expense', amountMinor: (patch.amountMinor ?? prev.amountMinor) as number } }
                    : { code: 'transaction.statusChanged', subject, params: { transactionId: String(prev._id), from: prev.status, to: nextStatus } }
            );
        const root = adoption && prev.provenance?.generatedFrom ? await RecurrenceRoot.findOne({ _id: prev.provenance.generatedFrom.recurrenceId, accountId: prev.accountId }).session(session).lean<RecurrenceRevisionHead | null>() : null;
        if (adoption && (!root || root.mutationVersion !== adoption.expectedVersion)) throw new HttpError(409, { error: 'VERSION_STALE' });
        const template = root ? await RecurrenceRevision.findOne({ _id: root.currentRevisionId, recurrenceId: root._id, accountId: root.accountId, discardedAt: null }).session(session).lean() : null;
        if (root && !template) throw new HttpError(409, { error: 'INVALID_STATE' });
        const expectedAmountMinor = b.amountMinor ?? prev.amountMinor;
        const revisionId = adoptionIdentity && template && template.config.expectedAmountMinor !== expectedAmountMinor ? new Types.ObjectId(fingerprint(`${adoptionIdentity}:revision`).slice(0, 24)) : null;
        if (revisionId && root && template) {
            const recurrenceId = String(root._id);
            intents.push({
                code: 'recurrence.config.updated',
                subject: { kind: 'recurrence', id: recurrenceId },
                params: { recurrenceId, revisionId: String(revisionId), previousRevisionId: String(template._id), changedFields: ['expectedAmountMinor'] }
            });
        }
        await emit(
            context,
            adoptionIdentity ?? `transaction:patch:${id}:${prev.get('mutationVersion')}:${fingerprint(patch)}`,
            intents,
            async () => {
                if (isChild) await lockParent(parentDoc!._id as Types.ObjectId, session);
                await Transaction.updateOne({ _id: id }, { $set: patch, $inc: { mutationVersion: 1 } }, { session });
                if (!isChild) {
                    const childPatch = Object.fromEntries(Object.entries(patch).filter(([key]) => ['type', 'status', 'bookDate', 'month', 'isFromSharedAccount', 'paidByMemberId'].includes(key)));
                    if (Object.keys(childPatch).length) await Transaction.updateMany({ parentTransactionId: prev._id, accountId: prev.accountId }, { $set: childPatch, $inc: { mutationVersion: 1 } }, { session });
                }
                if (revisionId && root && template) {
                    const config = { ...template.config, expectedAmountMinor };
                    if (!(await writeNextRecurrenceRevision({ root, revisionId, config, actorUserId: context.actor.userId, createdAt: now() }, session))) throw new HttpError(409, { error: 'VERSION_STALE' });
                }
                return true;
            },
            revisionId ? recurrenceUpdateActivityScope() : undefined
        );
        return { status: 200, body: await Transaction.findById(id).session(session) };
    });
});

r.get('/:id/linked-delete-preview', async (req, res) => {
    if (!recurrenceLinkedDeleteEnabled) {
        res.sendStatus(404);
        return;
    }
    const parsed = QueryLinkedDeletePreviewSchema.safeParse(req.query);
    if (!parsed.success || !isObjectId(req.params.id)) {
        res.status(422).json({ error: 'INVALID_LINKED_DELETE' });
        return;
    }
    const id = req.params.id.toLowerCase();
    const { accountId, proof, currentChoice } = parsed.data;
    res.set('Cache-Control', 'no-store');
    return activityRoute(req, res, async (session) => {
        const context = await resolveAccountContext(req, accountId, session);
        if (!context) return { status: 404 };
        const body = proof ? await verifyLinkedDelete(context, id, proof, currentChoice, session) : (await readLinkedDelete(context, id, session)).preview;
        return { status: 200, body };
    });
});

r.delete('/:id', async (req, res) => {
    const target = await loadAuthorizedTransaction(req, res, req.params.id);
    if (!target) return;
    const context = await requireAccountContext(req, res, target.accountId);
    if (!context) return;
    return activityRoute(req, res, async (session, emit) => {
        const current = await Transaction.findOne({ _id: req.params.id, accountId: target.accountId }).session(session);
        if (!current) return { status: 404 };
        const query = QueryTransactionDeleteSchema.safeParse(req.query);
        if (!query.success) throw new HttpError(422, { error: 'INVALID_LINKED_DELETE' });
        const { proof, currentChoice } = query.data;
        if (proof) {
            if (!recurrenceLinkedDeleteEnabled) throw new HttpError(422, { error: 'OCCURRENCE_ACTION_REQUIRED' });
            const id = String(current._id);
            if (current.provenance?.origin !== 'manual' || !current.provenance.currentAssignment) throw new HttpError(409, { error: 'VERSION_STALE' });
            const state = await readLinkedDelete(context, id, session);
            if (proof !== state.preview.proof) throw new HttpError(409, { error: 'VERSION_STALE' });
            if (state.preview.isCurrent && !currentChoice) throw new HttpError(422, { error: 'CURRENT_CHOICE_REQUIRED' });
            const intent: ActivityIntent = {
                code: 'transaction.deleted',
                subject: { kind: 'transaction', id },
                params: {
                    transactionId: id,
                    type: state.parent.type,
                    amountMinor: state.parent.amountMinor,
                    childCount: state.preview.childCount
                }
            };
            await emit(context, linkedDeleteIdentity(context, id, proof, currentChoice), [intent], () => deleteLinkedTransaction(state, currentChoice, session));
            return { status: 204 };
        }
        if (await Transaction.exists({ parentTransactionId: current._id, accountId: { $ne: current.accountId } }).session(session)) throw new HttpError(422, { error: 'SPLIT_ACCOUNT_MISMATCH' });
        if (current.parentTransactionId && !(await Transaction.exists({ _id: current.parentTransactionId, accountId: current.accountId, parentTransactionId: null }).session(session))) throw new DomainRejection(422, { error: 'PARENT_NOT_FOUND' });
        if (
            current.provenance?.currentAssignment ||
            (current.provenance?.origin === 'generated' && current.status === 'pending') ||
            (recurrenceLinkedDeleteEnabled && (await RecurrenceOccurrence.exists({ parentTransactionId: current._id }).session(session)))
        )
            throw new HttpError(422, { error: 'OCCURRENCE_ACTION_REQUIRED' });
        const childCount = await Transaction.countDocuments({ parentTransactionId: current._id, accountId: current.accountId }).session(session);
        const intent: ActivityIntent = current.parentTransactionId
            ? { code: 'transaction.splitChildDeleted', subject: { kind: 'transaction', id: String(current._id) }, params: { transactionId: String(current._id), parentTransactionId: String(current.parentTransactionId) } }
            : { code: 'transaction.deleted', subject: { kind: 'transaction', id: String(current._id) }, params: { transactionId: String(current._id), type: current.type, amountMinor: current.amountMinor, childCount } };
        await emit(context, `transaction:delete:${current._id}:${current.get('mutationVersion')}`, [intent], async () => {
            if (current.parentTransactionId) await lockParent(current.parentTransactionId as Types.ObjectId, session);
            else await Transaction.deleteMany({ parentTransactionId: current._id, accountId: current.accountId }, { session });
            await Transaction.deleteOne({ _id: current._id }, { session });
            return true;
        });
        return { status: 204 };
    });
});

export default r;
