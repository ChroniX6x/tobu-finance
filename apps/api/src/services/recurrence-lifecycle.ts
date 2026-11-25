import { createHash } from 'node:crypto';
import { Types, type ClientSession } from 'mongoose';
import { DateTime } from 'luxon';
import { ActivityWriteEventSchema } from '@tobu/contracts/activity';
import { isRecurrenceDue, RecurrenceDeactivateSchema, RecurrenceLifecycleSchema, RecurrenceMutationResultSchema } from '@tobu/contracts/recurrence-mvp';
import { monthKeyToAnchorIso } from '@tobu/contracts/calendar';
import { User } from '../auth/models.js';
import type { AuthorizedContext } from '../auth/account-context.js';
import { isTrustedAccountContext } from '../auth/account-context.js';
import Account from '../models/Account.js';
import Category from '../models/Category.js';
import Event from '../models/Event.js';
import Member from '../models/Member.js';
import RecurrenceOccurrence from '../models/RecurrenceOccurrence.js';
import RecurrenceRevision from '../models/RecurrenceRevision.js';
import RecurrenceRoot from '../models/RecurrenceRoot.js';
import Transaction from '../models/Transaction.js';
import { activityBatch, activityCommand } from './activity-writer.js';
import { commitRecurrenceActivity, reconcileRecurrenceActivity, type RecurrenceActivityIntent } from './recurrence-activity.js';
import { createRecurrenceActivityScope } from './recurrence-activity-scope.js';
import { accountCalendar } from './account-time-zone-policy.js';
import { now } from '../lib/clock.js';
import { getRecurrenceDetail } from './recurrence-detail.js';

type Root = { _id: Types.ObjectId; accountId: Types.ObjectId; isActive: boolean; mutationVersion: number; nextRevisionOrdinal: number; currentRevisionId: Types.ObjectId; createdAt: Date; updatedAt: Date };
type Revision = {
    _id: Types.ObjectId;
    accountId: Types.ObjectId;
    recurrenceId: Types.ObjectId;
    ordinal: number;
    config: {
        title: string;
        type: 'expense' | 'income';
        expectedAmountMinor: number;
        categoryId: Types.ObjectId;
        source: 'shared' | 'private';
        paidByMemberId: Types.ObjectId | null;
        startMonth: string;
        intervalMonths: number;
        dayOfMonth: number | null;
        notes: string | null;
    };
    createdAt: Date;
    actorUserId: Types.ObjectId;
    discardedAt: Date | null;
};

export class RecurrenceLifecycleError extends Error {
    constructor(
        readonly status: number,
        readonly code: string
    ) {
        super(code);
    }
}

const id = (value: unknown) => String(value).toLowerCase();
const stableId = (value: string) => new Types.ObjectId(createHash('sha256').update(value).digest().subarray(0, 12));

export async function assertRecurrenceMutationAuthority(context: AuthorizedContext, accountId: Types.ObjectId, session: ClientSession) {
    const user = await User.exists({ _id: context.actor.userId, isActive: true }).session(session);
    const member = await Member.findOne({ _id: context.account.memberId, userId: context.actor.userId }).session(session).lean();
    const account = await Account.findById(accountId, { members: 1 }).session(session).lean();
    if (!user) throw new RecurrenceLifecycleError(401, 'UNAUTHENTICATED');
    if (!member || !account?.members.some((entry) => String(entry.memberId) === context.account.memberId && entry.role === context.account.role)) throw new RecurrenceLifecycleError(404, 'NOT_FOUND');
}

export function recurrenceMutationScope() {
    return createRecurrenceActivityScope(async ({ session, kind, id: recordId, accountId, attest }) => {
        const aid = new Types.ObjectId(accountId);
        if (kind === 'recurrence') {
            const row = await RecurrenceRoot.findOne({ _id: recordId, accountId: aid }).session(session).lean<Root>();
            return row ? attest({ kind, id: id(row._id), accountId: id(row.accountId) }) : null;
        }
        if (kind === 'revision') {
            const row = await RecurrenceRevision.findOne({ _id: recordId, accountId: aid }).session(session).lean<Revision>();
            return row ? attest({ kind, id: id(row._id), accountId: id(row.accountId), recurrenceId: id(row.recurrenceId) }) : null;
        }
        const row = await RecurrenceOccurrence.findOne({ _id: recordId, accountId: aid })
            .session(session)
            .lean<{ _id: Types.ObjectId; accountId: Types.ObjectId; recurrenceId: Types.ObjectId; occurrenceKey: string; parentTransactionId: Types.ObjectId | null }>();
        return row ? attest({ kind, id: id(row._id), accountId: id(row.accountId), recurrenceId: id(row.recurrenceId), occurrenceKey: row.occurrenceKey, transactionId: row.parentTransactionId ? id(row.parentTransactionId) : null }) : null;
    });
}

export async function changeRecurrenceLifecycle(context: AuthorizedContext, recurrenceIdText: string, activating: boolean, rawBody: unknown) {
    if (!isTrustedAccountContext(context)) throw new RecurrenceLifecycleError(403, 'FORBIDDEN');
    const schema = activating ? RecurrenceLifecycleSchema : RecurrenceDeactivateSchema;
    const parsed = schema.safeParse(rawBody);
    if (!parsed.success || !/^[a-f\d]{24}$/i.test(recurrenceIdText)) throw new RecurrenceLifecycleError(422, 'INVALID_STATE');
    const request = parsed.data;
    const accountId = new Types.ObjectId(context.account.accountId);
    const recurrenceId = new Types.ObjectId(recurrenceIdText);
    const identity = `v13:${activating ? 'activate' : 'deactivate'}:${id(accountId)}:${id(recurrenceId)}:${context.actor.userId}:${request.commandId}`;
    const choice = activating && 'currentChoice' in request ? (request.currentChoice ?? 'none') : 'none';
    const command = activityCommand(identity, activityBatch(`${identity}:intent:${request.expectedVersion}:${choice}`));
    const code = activating ? 'recurrence.activated' : 'recurrence.deactivated';
    const intent = (eventCode: 'recurrence.activated' | 'recurrence.deactivated'): RecurrenceActivityIntent => ({ code: eventCode, subject: { kind: 'recurrence', id: id(recurrenceId) }, params: { recurrenceId: id(recurrenceId) } });
    const at = now();
    const priorEvents = await Event.find({ accountId, commandId: command.commandId }).lean();
    if (priorEvents.length) {
        let priorIntents: RecurrenceActivityIntent[];
        try {
            priorIntents = priorEvents
                .map((row) => {
                    const raw = Object.fromEntries(Object.entries(row).filter(([key]) => !['_id', 'createdAt', 'updatedAt', '__v'].includes(key)));
                    return ActivityWriteEventSchema.parse({ ...raw, accountId: id(row.accountId) });
                })
                .sort((left, right) => Number(left.code.startsWith('occurrence.')) - Number(right.code.startsWith('occurrence.')))
                .map((event) => ({ code: event.code, subject: event.subject, params: event.params }) as RecurrenceActivityIntent);
            if (priorIntents[0]?.code !== code || priorIntents[0].subject.kind !== 'recurrence' || priorIntents[0].subject.id !== id(recurrenceId)) throw new Error('LIFECYCLE_REPLAY_MISMATCH');
        } catch {
            throw new RecurrenceLifecycleError(409, 'INVALID_STATE');
        }
        const replay = await reconcileRecurrenceActivity(context, command, priorIntents, recurrenceMutationScope());
        if (!replay) throw new RecurrenceLifecycleError(409, 'INVALID_STATE');
        const detail = await getRecurrenceDetail(context, id(recurrenceId));
        if (!detail) throw new RecurrenceLifecycleError(503, 'COMMIT_UNKNOWN');
        const occurrenceIntent = priorIntents.find((item) => item.code === 'occurrence.generated' || item.code === 'occurrence.skipped');
        const occurrenceKey = occurrenceIntent?.code === 'occurrence.generated' || occurrenceIntent?.code === 'occurrence.skipped' ? occurrenceIntent.params.occurrenceKey : null;
        const occurrence = occurrenceKey ? (detail.recent.find((item) => item.occurrenceKey === occurrenceKey) ?? null) : null;
        return RecurrenceMutationResultSchema.parse({ recurrence: detail.recurrence, occurrence, changed: false });
    }
    let currentMonth: string | null = null;
    let currentOccurrenceId: Types.ObjectId | null = null;
    let currentRevisionId: Types.ObjectId | null = null;
    if (activating && 'currentChoice' in request && request.currentChoice) {
        const account = await Account.findById(accountId).lean();
        if (!account) throw new RecurrenceLifecycleError(404, 'NOT_FOUND');
        try {
            currentMonth = accountCalendar(account, at).currentMonth;
        } catch {
            throw new RecurrenceLifecycleError(409, 'VERSION_STALE');
        }
        const currentRoot = await RecurrenceRoot.findOne({ _id: recurrenceId, accountId }).lean<Root>();
        const currentRevision = currentRoot && (await RecurrenceRevision.findOne({ _id: currentRoot.currentRevisionId, accountId, recurrenceId, discardedAt: null }).lean<Revision>());
        if (!currentRoot || !currentRevision || !isRecurrenceDue(currentMonth, currentRevision.config.startMonth, currentRevision.config.intervalMonths) || (await RecurrenceOccurrence.exists({ accountId, recurrenceId, occurrenceKey: currentMonth })))
            throw new RecurrenceLifecycleError(409, 'VERSION_STALE');
        currentRevisionId = currentRevision._id;
        currentOccurrenceId = stableId(`${identity}:${currentMonth}:occurrence`);
    }
    const intents: RecurrenceActivityIntent[] = [intent(code)];
    if (currentMonth && currentOccurrenceId && activating && 'currentChoice' in request && request.currentChoice === 'skip')
        intents.push({ code: 'occurrence.skipped', subject: { kind: 'occurrence', id: id(currentOccurrenceId) }, params: { recurrenceId: id(recurrenceId), occurrenceKey: currentMonth } });
    if (currentMonth && currentOccurrenceId && currentRevisionId && activating && 'currentChoice' in request && request.currentChoice === 'create')
        intents.push({
            code: 'occurrence.generated',
            subject: { kind: 'occurrence', id: id(currentOccurrenceId) },
            params: {
                recurrenceId: id(recurrenceId),
                revisionId: id(currentRevisionId),
                occurrenceKey: currentMonth,
                transactionId: id(stableId(`${identity}:${currentMonth}:transaction`))
            }
        });
    const committed = await commitRecurrenceActivity(context, command, intents, recurrenceMutationScope(), async (session) => {
        await assertRecurrenceMutationAuthority(context, accountId, session);
        const root = await RecurrenceRoot.findOne({ _id: recurrenceId, accountId }).session(session).lean<Root>();
        if (!root) throw new RecurrenceLifecycleError(404, 'NOT_FOUND');
        if (root.mutationVersion !== request.expectedVersion) throw new RecurrenceLifecycleError(409, 'VERSION_STALE');
        if (root.isActive === activating) return false;
        const revision = await RecurrenceRevision.findOne({ _id: root.currentRevisionId, accountId, recurrenceId, discardedAt: null }).session(session).lean<Revision>();
        if (!revision) throw new RecurrenceLifecycleError(409, 'INVALID_STATE');
        if (activating && 'currentChoice' in request && request.currentChoice === 'create') {
            if (!(await Category.exists({ _id: revision.config.categoryId, accountId }).session(session))) throw new RecurrenceLifecycleError(422, 'INVALID_REFERENCE');
            if (revision.config.source === 'private') {
                const payerId = revision.config.paidByMemberId;
                if (!payerId || !(await Member.exists({ _id: payerId }).session(session)) || !(await Account.exists({ _id: accountId, 'members.memberId': payerId }).session(session))) throw new RecurrenceLifecycleError(422, 'INVALID_REFERENCE');
            }
        }
        let month: string | null = null;
        let due = false;
        if (activating) {
            const account = await Account.findById(accountId).session(session).lean();
            if (!account) throw new RecurrenceLifecycleError(404, 'NOT_FOUND');
            try {
                month = accountCalendar(account, at).currentMonth;
            } catch {
                throw new RecurrenceLifecycleError(409, 'VERSION_STALE');
            }
            if (currentMonth !== null && month !== currentMonth) throw new RecurrenceLifecycleError(409, 'VERSION_STALE');
            due = isRecurrenceDue(month, revision.config.startMonth, revision.config.intervalMonths);
            const slot = await RecurrenceOccurrence.findOne({ accountId, recurrenceId, occurrenceKey: month }).session(session).lean();
            if (due && !slot && !('currentChoice' in request && request.currentChoice)) throw new RecurrenceLifecycleError(422, 'CURRENT_CHOICE_REQUIRED');
            if ((!due || slot) && 'currentChoice' in request && request.currentChoice) throw new RecurrenceLifecycleError(409, 'VERSION_STALE');
        }
        const updated = await RecurrenceRoot.updateOne(
            { _id: recurrenceId, accountId, mutationVersion: request.expectedVersion, isActive: !activating },
            { $set: { isActive: activating, updatedAt: at }, $inc: { mutationVersion: 1 } },
            { session, timestamps: false }
        );
        if (updated.modifiedCount !== 1) throw new RecurrenceLifecycleError(409, 'VERSION_STALE');
        if (activating && due && month && 'currentChoice' in request && request.currentChoice) {
            const occurrenceId = stableId(`${identity}:${month}:occurrence`);
            if (request.currentChoice === 'skip') {
                await RecurrenceOccurrence.create([{ _id: occurrenceId, accountId, recurrenceId, occurrenceKey: month, sourceRevisionId: revision._id, resolution: 'skipped', parentTransactionId: null }], { session });
            } else {
                const transactionId = stableId(`${identity}:${month}:transaction`);
                const anchor = DateTime.fromISO(monthKeyToAnchorIso(month), { zone: 'utc' }).toJSDate();
                await Transaction.create(
                    [
                        {
                            _id: transactionId,
                            accountId,
                            title: revision.config.title,
                            categoryId: revision.config.categoryId,
                            type: revision.config.type,
                            amountMinor: revision.config.expectedAmountMinor,
                            month: anchor,
                            bookDate: null,
                            status: 'pending',
                            isFromSharedAccount: revision.config.source === 'shared',
                            paidByMemberId: revision.config.paidByMemberId,
                            parentTransactionId: null,
                            provenance: { origin: 'generated', generatedFrom: { recurrenceId, occurrenceKey: month, sourceRevisionId: revision._id }, currentAssignment: { recurrenceId, occurrenceKey: month, sourceRevisionId: revision._id } }
                        }
                    ],
                    { session }
                );
                await RecurrenceOccurrence.create([{ _id: occurrenceId, accountId, recurrenceId, occurrenceKey: month, sourceRevisionId: revision._id, resolution: 'generated', parentTransactionId: transactionId }], { session });
            }
        }
        return true;
    });
    const detail = await getRecurrenceDetail(context, id(recurrenceId));
    if (!detail) throw new RecurrenceLifecycleError(503, 'COMMIT_UNKNOWN');
    const occurrence = currentMonth ? (detail.recent.find((item) => item.occurrenceKey === currentMonth) ?? null) : null;
    return RecurrenceMutationResultSchema.parse({ recurrence: detail.recurrence, occurrence, changed: committed.outcome === 'applied' });
}
