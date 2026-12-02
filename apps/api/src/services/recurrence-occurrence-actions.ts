import { createHash } from 'node:crypto';
import { Types } from 'mongoose';
import { ActivityWriteEventSchema } from '@tobu/contracts/activity';
import { MonthKeySchema } from '@tobu/contracts/calendar';
import { isRecurrenceDue, RecurrenceHistoryQuerySchema, RecurrenceMutationResultSchema, RecurrenceSkipSchema, RecurrenceUnskipSchema } from '@tobu/contracts/recurrence-mvp';
import { isTrustedAccountContext, type AuthorizedContext } from '../auth/account-context.js';
import Account from '../models/Account.js';
import Category from '../models/Category.js';
import Event from '../models/Event.js';
import Member from '../models/Member.js';
import RecurrenceOccurrence from '../models/RecurrenceOccurrence.js';
import RecurrenceRevision from '../models/RecurrenceRevision.js';
import RecurrenceRoot from '../models/RecurrenceRoot.js';
import Transaction from '../models/Transaction.js';
import { now } from '../lib/clock.js';
import { accountCalendar } from './account-time-zone-policy.js';
import { activityBatch, activityCommand } from './activity-writer.js';
import { commitRecurrenceActivity, reconcileRecurrenceActivity, type RecurrenceActivityIntent } from './recurrence-activity.js';
import { getRecurrenceDetail, getRecurrenceHistory } from './recurrence-detail.js';
import { createGeneratedRecurrenceParent } from './recurrence-generated-parent.js';
import { assertRecurrenceMutationAuthority, recurrenceMutationScope, RecurrenceLifecycleError as ActionError } from './recurrence-lifecycle.js';

const stableId = (key: string) => new Types.ObjectId(createHash('sha256').update(key).digest().subarray(0, 12));
const stale = () => new ActionError(409, 'VERSION_STALE');

export async function changeRecurrenceOccurrence(context: AuthorizedContext, recurrenceIdText: string, monthText: string, action: 'skip' | 'unskip', body: unknown) {
    if (!isTrustedAccountContext(context)) throw new ActionError(403, 'FORBIDDEN');
    const parsed = (action === 'skip' ? RecurrenceSkipSchema : RecurrenceUnskipSchema).safeParse(body);
    const key = MonthKeySchema.safeParse(monthText);
    if (!parsed.success || !key.success || !/^[a-f\d]{24}$/i.test(recurrenceIdText)) throw new ActionError(422, 'INVALID_STATE');
    const request = parsed.data;
    const occurrenceKey = key.data;
    const choice = 'currentChoice' in request ? request.currentChoice : undefined;
    const confirmation = 'pending' in request && request.confirmPendingRemoval ? request.pending : undefined;
    const recurrenceId = new Types.ObjectId(recurrenceIdText);
    const accountId = new Types.ObjectId(context.account.accountId);
    const filter = { accountId, recurrenceId, occurrenceKey };
    const rootFilter = { accountId, _id: recurrenceId };
    const recurrenceIdString = recurrenceId.toHexString();
    const identity = `v15:${accountId}:${recurrenceId}:${context.actor.userId}:${request.commandId}`;
    const command = activityCommand(identity, activityBatch(`${identity}:${action}:${occurrenceKey}:${JSON.stringify(request)}`));
    const scope = recurrenceMutationScope();
    const readback = async (changed: boolean) => {
        const detail = await getRecurrenceDetail(context, recurrenceIdString);
        const history = await getRecurrenceHistory(context, recurrenceIdString, RecurrenceHistoryQuerySchema.parse({ fromMonth: occurrenceKey, toMonth: occurrenceKey }));
        if (!detail || !history) throw new ActionError(503, 'COMMIT_UNKNOWN');
        return RecurrenceMutationResultSchema.parse({ recurrence: detail.recurrence, occurrence: history.items[0] ?? null, changed });
    };
    const replay = async () => {
        const prior = await Event.find({ accountId, commandId: command.commandId }).readConcern('majority').lean();
        if (!prior.length) return null;
        const intents = prior
            .map((row) =>
                ActivityWriteEventSchema.parse({
                    ...Object.fromEntries(Object.entries(row).filter(([field]) => !['_id', 'createdAt', 'updatedAt', '__v'].includes(field))),
                    accountId: accountId.toHexString()
                })
            )
            .sort((left, right) => Number(left.code === 'occurrence.generated') - Number(right.code === 'occurrence.generated'))
            .map(({ code, subject, params }) => ({ code, subject, params }) as RecurrenceActivityIntent);
        if (intents[0]?.code !== (action === 'skip' ? 'occurrence.skipped' : 'occurrence.unskipped')) throw stale();
        if (!(await reconcileRecurrenceActivity(context, command, intents, scope))) throw stale();
        return readback(false);
    };
    const prior = await replay();
    if (prior) return prior;
    const rootBefore = await RecurrenceRoot.findOne(rootFilter).lean();
    if (!rootBefore) throw new ActionError(404, 'NOT_FOUND');
    if (rootBefore.mutationVersion !== request.expectedVersion) {
        const committed = await replay();
        if (committed) return committed;
        throw stale();
    }
    const before = await RecurrenceOccurrence.findOne(filter).lean();
    if (action === 'unskip' && before?.resolution !== 'skipped') {
        const committed = await replay();
        if (committed) return committed;
        throw new ActionError(422, 'INVALID_STATE');
    }
    const occurrenceId = before?._id ?? stableId(`${identity}:slot`);
    const replaceDiscardedSlot = choice === 'generate' && before && Boolean(await RecurrenceRevision.exists({ _id: before.sourceRevisionId, accountId, recurrenceId, discardedAt: { $ne: null } }));
    const sourceRevisionId = new Types.ObjectId(String(replaceDiscardedSlot ? rootBefore.currentRevisionId : (before?.sourceRevisionId ?? rootBefore.currentRevisionId)));
    const generatedOccurrenceId = replaceDiscardedSlot ? stableId(`${identity}:generated-slot`) : occurrenceId;
    const transactionId = stableId(`${identity}:parent`);
    const subject = { kind: 'occurrence' as const, id: occurrenceId.toHexString() };
    const params = { recurrenceId: recurrenceIdString, occurrenceKey };
    const intents: RecurrenceActivityIntent[] = action === 'skip' ? [{ code: 'occurrence.skipped', subject, params }] : [{ code: 'occurrence.unskipped', subject, params: { ...params, ...(choice ? { choice } : {}) } }];
    if (choice === 'generate')
        intents.push({ code: 'occurrence.generated', subject: { kind: 'occurrence', id: generatedOccurrenceId.toHexString() }, params: { ...params, revisionId: sourceRevisionId.toHexString(), transactionId: transactionId.toHexString() } });

    const at = now();
    try {
        const outcome = await commitRecurrenceActivity(context, command, intents, scope, async (session) => {
            await assertRecurrenceMutationAuthority(context, accountId, session);
            const root = await RecurrenceRoot.findOne(rootFilter).session(session).lean();
            const account = await Account.findById(accountId).session(session).lean();
            const slot = await RecurrenceOccurrence.findOne(filter).session(session).lean();
            if (!root || !account) throw new ActionError(404, 'NOT_FOUND');
            if (root.mutationVersion !== request.expectedVersion || String(slot?._id) !== String(before?._id) || slot?.resolution !== before?.resolution) throw stale();
            const current = accountCalendar(account, at).currentMonth;
            if (!root.isActive && occurrenceKey > current) throw new ActionError(422, 'INVALID_STATE');
            if (confirmation && slot?.resolution !== 'generated') throw stale();
            if (action === 'skip' && slot?.resolution === 'skipped') return false;
            const revision = await RecurrenceRevision.findOne({ _id: root.currentRevisionId, accountId, recurrenceId, discardedAt: null }).session(session).lean();
            if (!revision) throw stale();
            const due = isRecurrenceDue(occurrenceKey, revision.config.startMonth, revision.config.intervalMonths);
            if (action === 'skip' && !slot && (!root.isActive || !due || occurrenceKey < current)) throw new ActionError(422, 'INVALID_STATE');
            if (action === 'unskip' && occurrenceKey === current && !choice) throw new ActionError(422, 'CURRENT_CHOICE_REQUIRED');
            if (choice && occurrenceKey !== current) throw stale();
            if (choice === 'generate' && (!root.isActive || !due)) throw new ActionError(422, 'INVALID_STATE');

            const changed = await RecurrenceRoot.updateOne({ ...rootFilter, mutationVersion: request.expectedVersion }, { $inc: { mutationVersion: 1 }, $set: { updatedAt: at } }, { session, timestamps: false });
            if (changed.modifiedCount !== 1) throw stale();
            if (action === 'skip') {
                if (!slot) {
                    await RecurrenceOccurrence.create([{ _id: occurrenceId, ...filter, sourceRevisionId, resolution: 'skipped', parentTransactionId: null }], { session });
                    return true;
                }
                if (slot.resolution !== 'generated' || !slot.parentTransactionId) throw new ActionError(422, 'INVALID_STATE');
                const parent = await Transaction.findOne({ _id: slot.parentTransactionId, accountId, parentTransactionId: null }).session(session).lean();
                if (parent?.status !== 'pending') throw new ActionError(422, 'INVALID_STATE');
                const provenance = parent.provenance;
                const matches = (assignment: NonNullable<typeof provenance>['generatedFrom']) =>
                    !!assignment && String(assignment.recurrenceId) === recurrenceIdString && String(assignment.sourceRevisionId) === String(slot.sourceRevisionId) && assignment.occurrenceKey === occurrenceKey;
                if (provenance?.origin !== 'generated' || !matches(provenance.generatedFrom) || !matches(provenance.currentAssignment)) throw new ActionError(422, 'INVALID_STATE');
                if (!confirmation || confirmation.id !== String(parent._id) || confirmation.version !== (parent.mutationVersion ?? 0)) throw stale();
                if (await Transaction.exists({ parentTransactionId: parent._id, $or: [{ accountId: { $ne: accountId } }, { status: { $ne: 'pending' } }, { provenance: { $exists: true } }] }).session(session))
                    throw new ActionError(422, 'INVALID_STATE');
                const removed = await Transaction.deleteOne({ _id: parent._id, accountId, status: 'pending' }, { session });
                if (removed.deletedCount !== 1) throw stale();
                await Transaction.deleteMany({ parentTransactionId: parent._id, accountId }, { session });
                await RecurrenceOccurrence.updateOne({ _id: occurrenceId, ...filter }, { $set: { resolution: 'skipped', parentTransactionId: null } }, { session });
                return true;
            }
            if (choice === 'release') {
                await RecurrenceOccurrence.updateOne({ _id: occurrenceId, ...filter }, { $set: { resolution: 'intentionallyReleased' } }, { session });
            } else if (choice === 'generate') {
                const source = await RecurrenceRevision.findOne({ _id: sourceRevisionId, accountId, recurrenceId, discardedAt: null }).session(session).lean();
                if (!source) throw stale();
                const payerId = source.config.source === 'private' && source.config.paidByMemberId ? new Types.ObjectId(String(source.config.paidByMemberId)) : null;
                if (
                    !(await Category.exists({ _id: source.config.categoryId, accountId }).session(session)) ||
                    (source.config.source === 'private' && (!payerId || !account.members.some((member) => String(member.memberId) === String(payerId)) || !(await Member.exists({ _id: payerId }).session(session))))
                )
                    throw new ActionError(422, 'INVALID_REFERENCE');
                await createGeneratedRecurrenceParent(session, {
                    transactionId,
                    accountId,
                    recurrenceId,
                    sourceRevisionId,
                    occurrenceKey,
                    config: { ...source.config, categoryId: String(source.config.categoryId) },
                    payerId
                });
                if (replaceDiscardedSlot) {
                    if ((await RecurrenceOccurrence.deleteOne({ _id: occurrenceId, ...filter, resolution: 'skipped' }, { session })).deletedCount !== 1) throw stale();
                    await RecurrenceOccurrence.create([{ _id: generatedOccurrenceId, ...filter, sourceRevisionId, resolution: 'generated', parentTransactionId: transactionId }], { session });
                } else {
                    await RecurrenceOccurrence.updateOne({ _id: occurrenceId, ...filter }, { $set: { resolution: 'generated', parentTransactionId: transactionId } }, { session });
                }
            } else {
                await RecurrenceOccurrence.deleteOne({ _id: occurrenceId, ...filter }, { session });
            }
            return true;
        });
        return readback(outcome.outcome === 'applied');
    } catch (error) {
        if ((error instanceof ActionError && error.status === 409) || (error instanceof Error && 'code' in error && error.code === 11000)) {
            const committed = await replay();
            if (committed) return committed;
            throw stale();
        }
        throw error;
    }
}
