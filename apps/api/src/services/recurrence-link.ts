import { createHash } from 'node:crypto';
import { Types, type ClientSession, type InferSchemaType } from 'mongoose';
import { monthKeyToAnchor, type MonthKey } from '@tobu/contracts/calendar';
import { RecurrenceLinkPreviewSchema, RecurrenceLinkSchema, RecurrenceMutationResultSchema } from '@tobu/contracts/recurrence-mvp';
import type { AuthorizedContext } from '../auth/account-context.js';
import Category from '../models/Category.js';
import Event from '../models/Event.js';
import Member from '../models/Member.js';
import RecurrenceOccurrence from '../models/RecurrenceOccurrence.js';
import RecurrenceRoot from '../models/RecurrenceRoot.js';
import Transaction from '../models/Transaction.js';
import { activityBatch, activityCommand } from './activity-writer.js';
import { changedRecurrenceActivityTarget, commitRecurrenceActivity, reconcileRecurrenceActivity, type RecurrenceActivityIntent } from './recurrence-activity.js';
import { RecurrenceActivityScopeError } from './recurrence-activity-scope.js';
import { readCandidateTarget, readLinkedOccurrence } from './recurrence-detail.js';
import { assertRecurrenceMutationAuthority, recurrenceMutationScope, RecurrenceLifecycleError as LinkError } from './recurrence-lifecycle.js';

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const stale = () => new LinkError(409, 'VERSION_STALE');
const snapshot = { readConcern: { level: 'snapshot' }, readPreference: 'primary' } as const;

export function generatedPendingEdits(duplicate: InferSchemaType<typeof Transaction.schema>, config: NonNullable<Awaited<ReturnType<typeof readCandidateTarget>>>['revision']['config'], occurrenceKey: MonthKey, childCount: number) {
    return [
        ...(duplicate.title !== config.title ? ['Titel'] : []),
        ...(duplicate.amountMinor !== config.expectedAmountMinor ? ['Betrag'] : []),
        ...(duplicate.type !== config.type ? ['Buchungsart'] : []),
        ...(String(duplicate.categoryId) !== String(config.categoryId) ? ['Kategorie'] : []),
        ...(duplicate.isFromSharedAccount !== (config.source === 'shared') || (duplicate.paidByMemberId ?? null)?.toString() !== (config.paidByMemberId ?? null)?.toString() ? ['Zahlungsquelle'] : []),
        ...(duplicate.notes ? ['Notizen'] : []),
        ...(duplicate.bookDate ? ['Buchungstag'] : []),
        ...(duplicate.month.getTime() !== monthKeyToAnchor(occurrenceKey).getTime() ? ['Finanzmonat'] : []),
        ...(childCount ? ['Teilbuchungen'] : [])
    ];
}

export async function readReplaceablePending(rows: NonNullable<Awaited<ReturnType<typeof readCandidateTarget>>>, session: ClientSession) {
    const { accountId, revision, target } = rows;
    const { recurrenceId, occurrenceKey } = target;
    let pending = null;
    let childVersions: [string, number][] = [];
    if (target.pending) {
        const duplicate = await Transaction.findOne({ _id: target.pending.id, accountId, parentTransactionId: null, status: 'pending' }).session(session).lean();
        const related = duplicate?.provenance;
        const matches = (assignment: NonNullable<typeof related>['generatedFrom']) =>
            assignment && String(assignment.recurrenceId) === recurrenceId && assignment.occurrenceKey === occurrenceKey && String(assignment.sourceRevisionId) === String(revision._id);
        if (!duplicate || related?.origin !== 'generated' || !matches(related.generatedFrom) || !matches(related.currentAssignment)) throw new LinkError(422, 'INVALID_STATE');
        const children = await Transaction.find({ parentTransactionId: duplicate._id }).sort({ _id: 1 }).session(session).lean();
        if (children.some((child) => String(child.accountId) !== String(accountId) || child.status !== 'pending' || child.provenance || child.recurrenceId)) throw new LinkError(422, 'INVALID_STATE');
        const editedFields = generatedPendingEdits(duplicate, revision.config, occurrenceKey, children.length);
        pending = { id: String(duplicate._id), title: duplicate.title, amountMinor: duplicate.amountMinor, childCount: children.length, editedFields };
        childVersions = children.map((child) => [String(child._id), child.mutationVersion ?? 0]);
    }

    return { pending, childVersions };
}

async function loadLink(context: AuthorizedContext, recurrenceId: string, occurrenceKey: MonthKey, transactionId: string, session: ClientSession, includeLabels = false) {
    const rows = await readCandidateTarget(context, recurrenceId, occurrenceKey, session);
    if (!rows) throw new LinkError(404, 'NOT_FOUND');
    const { accountId, occurrence, root, revision, target } = rows;
    const parent = await Transaction.findOne({ _id: transactionId, accountId }).session(session).lean();
    if (!parent) throw new LinkError(404, 'NOT_FOUND');
    if (parent.parentTransactionId || parent.provenance?.origin === 'generated' || parent.provenance?.generatedFrom || parent.recurrenceId || ('isRecurring' in parent && parent.isRecurring === true)) throw new LinkError(422, 'INVALID_REFERENCE');
    if (parent.provenance?.currentAssignment || (await RecurrenceOccurrence.exists({ parentTransactionId: parent._id }).session(session)) || target.state === 'filled') throw stale();
    if (target.state === 'unavailable') throw new LinkError(422, 'INVALID_STATE');

    const { pending, childVersions } = await readReplaceablePending(rows, session);
    const category = includeLabels && parent.categoryId ? await Category.findOne({ _id: parent.categoryId, accountId }, { name: 1 }).session(session).lean() : null;
    const payer = includeLabels && parent.paidByMemberId && rows.memberIds.some((memberId) => String(memberId) === String(parent.paidByMemberId)) ? await Member.findById(parent.paidByMemberId, { name: 1 }).session(session).lean() : null;
    const preview = RecurrenceLinkPreviewSchema.parse({
        transaction: {
            id: String(parent._id),
            title: parent.title,
            type: parent.type,
            status: parent.status,
            amountMinor: parent.amountMinor,
            month: parent.month.toISOString(),
            bookDate: parent.bookDate?.toISOString() ?? null,
            isFromSharedAccount: parent.isFromSharedAccount,
            categoryName: category?.name ?? null,
            paidByName: payer?.name ?? null,
            availability: 'available'
        },
        expectedVersion: root.mutationVersion,
        proof: digest([String(accountId), recurrenceId, occurrenceKey, root.mutationVersion, String(revision._id), occurrence?._id, target.pending?.id, target.pending?.mutationVersion, childVersions, transactionId, parent.mutationVersion ?? 0]),
        pending
    });
    return { ...rows, parent, preview };
}

export async function previewRecurrenceLink(context: AuthorizedContext, recurrenceId: string, occurrenceKey: MonthKey, transactionId: string) {
    return Transaction.db.transaction(async (session) => (await loadLink(context, recurrenceId, occurrenceKey, transactionId, session, true)).preview, snapshot);
}

export async function linkRecurrence(context: AuthorizedContext, recurrenceId: string, occurrenceKey: MonthKey, raw: unknown) {
    const input = RecurrenceLinkSchema.safeParse(raw);
    if (!input.success) throw new LinkError(422, 'INVALID_STATE');
    const request = input.data;
    const accountId = new Types.ObjectId(context.account.accountId);
    const rootId = new Types.ObjectId(recurrenceId);
    const filter = { accountId, recurrenceId: rootId, occurrenceKey };
    const identity = `v20:${accountId}:${context.actor.userId}:${request.commandId}`;
    const command = activityCommand(identity, activityBatch(`${identity}:${digest([recurrenceId, occurrenceKey, request])}`));
    const scope = recurrenceMutationScope();
    const intent = (id: string): RecurrenceActivityIntent => ({
        code: 'occurrence.linked',
        subject: { kind: 'occurrence', id },
        params: { recurrenceId, occurrenceKey, transactionId: request.transactionId }
    });
    const readback = async (session: ClientSession, changed: boolean) => {
        const result = await readLinkedOccurrence(context, recurrenceId, occurrenceKey, request.transactionId, session);
        if (!result) throw new LinkError(503, 'COMMIT_UNKNOWN');
        return RecurrenceMutationResultSchema.parse({ ...result, changed });
    };
    const readCommitted = () =>
        Transaction.db.transaction(async (session) => {
            await assertRecurrenceMutationAuthority(context, accountId, session);
            return readback(session, false);
        }, snapshot);
    const replay = async () => {
        const event = await Event.findOne({ accountId, commandId: command.commandId }).readConcern('majority').lean();
        if (!event) return null;
        if (event.code !== 'occurrence.linked' || event.subject.kind !== 'occurrence' || !(await reconcileRecurrenceActivity(context, command, [intent(String(event.subject.id))], scope))) throw stale();
        return readCommitted();
    };

    const prior = await replay();
    if (prior) return prior;
    const existing = await RecurrenceOccurrence.findOne(filter, { _id: 1 }).lean();
    const occurrenceId = existing?._id ?? new Types.ObjectId(digest([identity, recurrenceId, occurrenceKey]).slice(0, 24));
    let response: Awaited<ReturnType<typeof readback>> | undefined;
    try {
        const outcome = await commitRecurrenceActivity(context, command, [intent(String(occurrenceId))], scope, async (session) => {
            await assertRecurrenceMutationAuthority(context, accountId, session);
            const { parent, occurrence, revision, preview } = await loadLink(context, recurrenceId, occurrenceKey, request.transactionId, session);
            if (request.expectedVersion !== preview.expectedVersion || request.proof !== preview.proof || (occurrence && String(occurrence._id) !== String(occurrenceId))) throw stale();
            if (Boolean(preview.pending) !== request.confirmPendingRemoval) throw new LinkError(422, 'INVALID_STATE');
            const root = await RecurrenceRoot.updateOne({ _id: rootId, accountId, mutationVersion: request.expectedVersion }, { $inc: { mutationVersion: 1 } }, { session });
            if (root.modifiedCount !== 1) throw stale();
            if (preview.pending) {
                const removed = await Transaction.deleteOne({ _id: preview.pending.id, accountId, parentTransactionId: null, status: 'pending' }, { session });
                if (removed.deletedCount !== 1) throw stale();
                await Transaction.deleteMany({ parentTransactionId: preview.pending.id, accountId }, { session });
            }
            const assignment = { recurrenceId: rootId, occurrenceKey, sourceRevisionId: revision._id };
            const parentFilter = { _id: parent._id, accountId, parentTransactionId: null };
            const update = parent.provenance
                ? await Transaction.updateOne({ ...parentFilter, 'provenance.currentAssignment': null }, { $set: { 'provenance.currentAssignment': assignment }, $inc: { mutationVersion: 1 } }, { session, timestamps: false })
                : await Transaction.updateOne(
                      { ...parentFilter, provenance: { $exists: false } },
                      { $set: { provenance: { origin: 'manual', generatedFrom: null, currentAssignment: assignment } }, $inc: { mutationVersion: 1 } },
                      { session, timestamps: false }
                  );
            if (update.modifiedCount !== 1) throw stale();
            const slot = { resolution: 'manualLinked' as const, parentTransactionId: parent._id };
            if (occurrence) {
                await RecurrenceOccurrence.updateOne({ ...filter, _id: occurrenceId }, { $set: slot }, { session });
            } else {
                await RecurrenceOccurrence.create([{ ...filter, _id: occurrenceId, sourceRevisionId: revision._id, ...slot }], { session });
            }
            response = await readback(session, true);
            return true;
        });
        return outcome.outcome === 'applied' && response ? response : readCommitted();
    } catch (error) {
        const status = await changedRecurrenceActivityTarget(error, accountId, [{ recurrenceId: rootId, expectedVersion: request.expectedVersion }]);
        const missingCandidate = error instanceof RecurrenceActivityScopeError && error.message === 'ACTIVITY_E07_PARENT_UNAVAILABLE' && !(await Transaction.exists({ accountId, _id: request.transactionId }).read('primary'));
        if (status || missingCandidate) {
            const committed = await replay();
            if (committed) return committed;
            throw status === 404 || missingCandidate ? new LinkError(404, 'NOT_FOUND') : stale();
        }
        if ((error instanceof LinkError && [404, 409].includes(error.status)) || (error instanceof Error && 'code' in error && error.code === 11000)) {
            const committed = await replay();
            if (committed) return committed;
            if (!(error instanceof LinkError)) throw stale();
        }
        throw error;
    }
}
