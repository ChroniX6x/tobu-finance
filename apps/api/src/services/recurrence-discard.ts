import { createHash } from 'node:crypto';
import { Types, type ClientSession } from 'mongoose';
import type { MonthKey } from '@tobu/contracts/calendar';
import { isRecurrenceDue, RecurrenceDiscardPreviewSchema, RecurrenceDiscardSchema, RecurrenceMutationResultSchema } from '@tobu/contracts/recurrence-mvp';
import type { AuthorizedContext } from '../auth/account-context.js';
import { now } from '../lib/clock.js';
import Account from '../models/Account.js';
import Category from '../models/Category.js';
import Event from '../models/Event.js';
import Member from '../models/Member.js';
import RecurrenceOccurrence from '../models/RecurrenceOccurrence.js';
import RecurrenceRevision from '../models/RecurrenceRevision.js';
import RecurrenceRoot from '../models/RecurrenceRoot.js';
import Transaction from '../models/Transaction.js';
import { accountCalendar } from './account-time-zone-policy.js';
import { reject } from './activity-route.js';
import { activityBatch, activityCommand } from './activity-writer.js';
import { fingerprint } from './creation-proof.js';
import { commitRecurrenceActivity, type RecurrenceActivityIntent } from './recurrence-activity.js';
import { RecurrenceActivityScopeError } from './recurrence-activity-scope.js';
import { readRecurrenceFinance } from './recurrence-delete.js';
import { readOccurrenceResult, type OccurrenceRow, type RevisionRow, type RootRow } from './recurrence-detail.js';
import { createGeneratedRecurrenceParent } from './recurrence-generated-parent.js';
import { assertRecurrenceMutationAuthority, recurrenceMutationScope } from './recurrence-lifecycle.js';

const stableId = (value: string) => new Types.ObjectId(createHash('sha256').update(value).digest().subarray(0, 12));
const snapshot = { readConcern: { level: 'snapshot' }, readPreference: 'primary' } as const;

export async function readRecurrenceDiscard(context: AuthorizedContext, id: string, session: ClientSession, at = now()) {
    const accountId = new Types.ObjectId(context.account.accountId);
    const recurrenceId = new Types.ObjectId(id);
    const scope = { accountId, recurrenceId };
    const root = await RecurrenceRoot.findOne({ _id: recurrenceId, accountId }).session(session).lean<RootRow | null>();
    const account = await Account.findById(accountId).session(session).lean();
    if (!root || !account) return reject(404, 'NOT_FOUND');
    const [current, previous] = await RecurrenceRevision.find({ ...scope, discardedAt: null })
        .sort({ ordinal: -1 })
        .limit(2)
        .session(session)
        .lean<RevisionRow[]>();
    if (!current || !current._id.equals(root.currentRevisionId)) return reject(409, 'INVALID_STATE');
    const finance = await readRecurrenceFinance(context, root, [current], session, current._id);
    const { pending, splits, parents, children, editedPending, bookedCount, manualLinkedCount } = finance;
    const calendar = accountCalendar(account, at);
    const month = calendar.currentMonth;
    const currentSlot = await RecurrenceOccurrence.findOne({ ...scope, occurrenceKey: month })
        .session(session)
        .lean<OccurrenceRow | null>();
    const skipCount = await RecurrenceOccurrence.countDocuments({ ...scope, resolution: 'skipped' }).session(session);
    const payerId = previous?.config.source === 'private' ? previous.config.paidByMemberId : null;
    const previousReferencesValid =
        !previous ||
        (Boolean(await Category.exists({ _id: previous.config.categoryId, accountId }).session(session)) &&
            (previous.config.source === 'shared' || (payerId && account.members.some((entry) => String(entry.memberId) === String(payerId)) && Boolean(await Member.exists({ _id: payerId }).session(session)))));
    const protectedReferenceCount = finance.protectedReferenceCount + Number(!previousReferencesValid);
    const canDiscard = Boolean(previous) && bookedCount + manualLinkedCount + protectedReferenceCount === 0;
    const discardSlots = finance.occurrences.filter((slot) => slot.resolution === 'generated');
    const currentWillBeEmpty = !currentSlot || discardSlots.some((slot) => slot._id.equals(currentSlot._id));
    const requiresCurrentChoice = canDiscard && root.isActive && currentWillBeEmpty && !!previous && isRecurrenceDue(month, previous.config.startMonth, previous.config.intervalMonths);
    const preview = RecurrenceDiscardPreviewSchema.parse({
        recurrenceId: id,
        expectedVersion: root.mutationVersion,
        discardedRevisionId: String(current._id),
        previousRevisionId: previous ? String(previous._id) : null,
        previousRevision: previous ? { ordinal: previous.ordinal, title: previous.config.title } : null,
        currentMonth: month,
        generatedPendingCount: pending.length,
        childCount: splits.length,
        editedPending,
        editedPendingIds: editedPending.map((row) => row.id),
        skipCount,
        bookedCount,
        manualLinkedCount,
        protectedReferenceCount,
        canDiscard,
        requiresCurrentChoice,
        proof: fingerprint([
            id,
            context.account.accountId,
            context.actor.userId,
            root.mutationVersion,
            root.isActive,
            String(current._id),
            String(previous?._id),
            month,
            [calendar.zone.effectiveZone, calendar.zone.pendingZone, calendar.zone.effectiveAtUTC],
            String(currentSlot?._id),
            currentSlot?.resolution ?? null,
            skipCount,
            finance.occurrences.map((slot) => [String(slot._id), slot.resolution, String(slot.parentTransactionId)]),
            parents.map((row) => [String(row._id), row.mutationVersion ?? 0]),
            children.map((row) => [String(row._id), row.mutationVersion ?? 0]),
            bookedCount,
            manualLinkedCount,
            protectedReferenceCount
        ])
    });
    return { root, current, previous, preview, discardSlots, pending, splits, payerId };
}

export async function discardRecurrenceRevision(context: AuthorizedContext, id: string, raw: unknown) {
    const parsed = RecurrenceDiscardSchema.safeParse(raw);
    if (!parsed.success) return reject(422, 'INVALID_DISCARD_CONFIRMATION');
    const request = parsed.data;
    const accountId = new Types.ObjectId(context.account.accountId);
    const recurrenceId = new Types.ObjectId(id);
    const identity = `v24:discard:${context.account.accountId}:${context.actor.userId}:${id}:${request.commandId}`;
    const batch = activityBatch(`${identity}:${fingerprint(request)}`);
    const command = activityCommand(identity, batch);
    const at = now();
    const readback = async (session: ClientSession, changed: boolean, month: MonthKey | null) => {
        const result = await readOccurrenceResult(context, id, month, session);
        if (!result) return reject(404, 'NOT_FOUND');
        return RecurrenceMutationResultSchema.parse({ ...result, changed });
    };
    const replay = async () => {
        const rows = await Event.find({ accountId, commandId: command.commandId, 'actor.userId': context.actor.userId }).read('primary').readConcern('majority').lean();
        if (!rows.length) return null;
        const receipt = rows.find((event) => event.code === 'recurrence.revision.discarded' && event.subject?.id === id);
        if (!receipt || receipt.batchId !== command.batchId) return reject(409, 'COMMAND_CONFLICT');
        return RecurrenceRoot.db.transaction(async (session) => {
            await assertRecurrenceMutationAuthority(context, accountId, session);
            return readback(session, false, null);
        }, snapshot);
    };
    const prior = await replay();
    if (prior) return prior;

    try {
        const initial = await RecurrenceRoot.db.transaction((session) => readRecurrenceDiscard(context, id, session, at), snapshot);
        const { preview, current, previous } = initial;
        if (request.expectedVersion !== preview.expectedVersion || request.proof !== preview.proof) return reject(409, 'VERSION_STALE');
        if (!previous || !preview.canDiscard) return reject(409, 'RECURRENCE_DISCARD_BLOCKED');
        if (preview.generatedPendingCount && !request.confirmPendingRemoval) return reject(422, 'PENDING_CONFIRMATION_REQUIRED');
        if (preview.requiresCurrentChoice !== Boolean(request.currentChoice)) return reject(422, 'CURRENT_CHOICE_REQUIRED');

        const month = preview.currentMonth;
        const occurrenceId = stableId(`${identity}:${month}:occurrence`);
        const transactionId = stableId(`${identity}:${month}:transaction`);
        const intents: RecurrenceActivityIntent[] = [
            {
                code: 'recurrence.revision.discarded',
                subject: { kind: 'recurrence', id },
                params: { recurrenceId: id, revisionId: String(current._id), restoredRevisionId: String(previous._id) }
            }
        ];
        const occurrenceSubject = { kind: 'occurrence' as const, id: String(occurrenceId) };
        const occurrenceParams = { recurrenceId: id, occurrenceKey: month };
        if (request.currentChoice === 'skip') intents.push({ code: 'occurrence.skipped', subject: occurrenceSubject, params: occurrenceParams });
        if (request.currentChoice === 'create') {
            intents.push({ code: 'occurrence.generated', subject: occurrenceSubject, params: { ...occurrenceParams, revisionId: String(previous._id), transactionId: String(transactionId) } });
        }

        let response: Awaited<ReturnType<typeof readback>> | undefined;
        const committed = await commitRecurrenceActivity(context, command, intents, recurrenceMutationScope(), async (session) => {
            await assertRecurrenceMutationAuthority(context, accountId, session);
            const state = await readRecurrenceDiscard(context, id, session, now());
            if (state.preview.proof !== request.proof) return reject(409, 'VERSION_STALE');
            const cas = await RecurrenceRoot.updateOne(
                { _id: recurrenceId, accountId, currentRevisionId: current._id, mutationVersion: request.expectedVersion },
                { $set: { currentRevisionId: previous._id, updatedAt: at }, $inc: { mutationVersion: 1 } },
                { session, timestamps: false }
            );
            const ids = [...state.pending, ...state.splits].map((row) => row._id);
            if (
                cas.modifiedCount !== 1 ||
                (await Transaction.deleteMany({ _id: { $in: ids }, accountId, status: 'pending' }, { session })).deletedCount !== ids.length ||
                (await RecurrenceOccurrence.deleteMany({ _id: { $in: state.discardSlots.map((row) => row._id) }, accountId, recurrenceId, sourceRevisionId: current._id }, { session })).deletedCount !== state.discardSlots.length ||
                (await RecurrenceRevision.updateOne({ _id: current._id, accountId, recurrenceId, discardedAt: null }, { $set: { discardedAt: at } }, { session })).modifiedCount !== 1
            )
                return reject(409, 'VERSION_STALE');
            if (request.currentChoice) {
                if (request.currentChoice === 'create') {
                    await createGeneratedRecurrenceParent(session, {
                        transactionId,
                        accountId,
                        recurrenceId,
                        sourceRevisionId: previous._id,
                        occurrenceKey: month,
                        config: { ...previous.config, categoryId: String(previous.config.categoryId) },
                        payerId: state.payerId
                    });
                }
                await RecurrenceOccurrence.create(
                    [
                        {
                            _id: occurrenceId,
                            accountId,
                            recurrenceId,
                            occurrenceKey: month,
                            sourceRevisionId: previous._id,
                            resolution: request.currentChoice === 'create' ? 'generated' : 'skipped',
                            parentTransactionId: request.currentChoice === 'create' ? transactionId : null
                        }
                    ],
                    { session }
                );
            }
            response = await readback(session, true, request.currentChoice ? month : null);
            return true;
        });
        if (committed.outcome === 'applied' && response) return response;
        return (await replay()) ?? reject(503, 'COMMIT_UNKNOWN');
    } catch (error) {
        const committed = await replay();
        if (committed) return committed;
        if (error instanceof RecurrenceActivityScopeError && ['ACTIVITY_E07_SUBJECT_PHASE_INVALID', 'ACTIVITY_E07_REVISION_UNAVAILABLE'].includes(error.message)) {
            // A retry can reach the Activity precheck after Full Delete has
            // removed the root and revisions. Recheck only the scoped root.
            const root = await RecurrenceRoot.findOne({ _id: recurrenceId, accountId }, { mutationVersion: 1 }).read('primary').lean<Pick<RootRow, 'mutationVersion'> | null>();
            if (!root) return reject(404, 'NOT_FOUND');
            if (root.mutationVersion !== request.expectedVersion) return reject(409, 'VERSION_STALE');
        }
        throw error;
    }
}
