import { createHash } from 'node:crypto';
import mongoose, { Types, type ClientSession } from 'mongoose';
import { DateTime } from 'luxon';
import { isRecurrenceDue, RecurrenceConfigSchema, RecurrenceMutationResultSchema, RecurrenceRootSchema, RecurrenceUpdateSchema } from '@tobu/contracts/recurrence-mvp';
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
import { changedRecurrenceActivityTarget, commitRecurrenceActivity, isRecurrenceActivityReferenceError, type RecurrenceActivityIntent } from './recurrence-activity.js';
import { createRecurrenceActivityScope } from './recurrence-activity-scope.js';
import { accountCalendar } from './account-time-zone-policy.js';
import { now } from '../lib/clock.js';
import { getRecurrenceDetail } from './recurrence-detail.js';

type Request = ReturnType<typeof RecurrenceUpdateSchema.parse>;
type Config = ReturnType<typeof RecurrenceConfigSchema.parse>;
type RootRow = {
    _id: Types.ObjectId;
    accountId: Types.ObjectId;
    isActive: boolean;
    mutationVersion: number;
    nextRevisionOrdinal: number;
    currentRevisionId: Types.ObjectId;
    createdAt: Date;
    updatedAt: Date;
};
type RevisionRow = {
    _id: Types.ObjectId;
    accountId: Types.ObjectId;
    recurrenceId: Types.ObjectId;
    ordinal: number;
    config: StoredConfig;
    createdAt: Date;
    actorUserId: Types.ObjectId;
    discardedAt: Date | null;
};
type StoredConfig = Omit<Config, 'categoryId' | 'paidByMemberId'> & { categoryId: unknown; paidByMemberId: unknown | null };
export type RecurrenceRevisionHead = Pick<RootRow, '_id' | 'accountId' | 'mutationVersion' | 'currentRevisionId' | 'nextRevisionOrdinal'>;

export class RecurrenceUpdateError extends Error {
    constructor(
        readonly status: number,
        readonly code: string
    ) {
        super(code);
    }
}

const id = (value: unknown) => String(value).toLowerCase();
const stableId = (identity: string) => new Types.ObjectId(createHash('sha256').update(identity).digest().subarray(0, 12));
const fields = ['title', 'type', 'expectedAmountMinor', 'categoryId', 'source', 'paidByMemberId', 'startMonth', 'intervalMonths', 'dayOfMonth', 'notes'] as const;

function normalize(config: Config) {
    return { ...config, categoryId: config.categoryId.toLowerCase(), paidByMemberId: config.paidByMemberId?.toLowerCase() ?? null };
}

function normalizeStored(config: StoredConfig): Config {
    return { ...config, categoryId: id(config.categoryId), paidByMemberId: config.paidByMemberId ? id(config.paidByMemberId) : null };
}

function changedFields(before: Config, after: Config) {
    const left = normalize(before);
    const right = normalize(after);
    return fields.filter((field) => left[field] !== right[field]);
}

function projectRoot(root: RootRow, revision: RevisionRow) {
    return RecurrenceRootSchema.parse({
        id: id(root._id),
        accountId: id(root.accountId),
        isActive: root.isActive,
        mutationVersion: root.mutationVersion,
        nextRevisionOrdinal: root.nextRevisionOrdinal,
        currentRevision: {
            id: id(revision._id),
            accountId: id(revision.accountId),
            recurrenceId: id(revision.recurrenceId),
            ordinal: revision.ordinal,
            config: normalizeStored(revision.config),
            createdAt: revision.createdAt.toISOString(),
            actorUserId: id(revision.actorUserId),
            discardedAt: revision.discardedAt?.toISOString() ?? null
        },
        createdAt: root.createdAt.toISOString(),
        updatedAt: root.updatedAt.toISOString()
    });
}

async function assertAuthority(context: AuthorizedContext, accountId: Types.ObjectId, session: ClientSession) {
    const user = await User.exists({ _id: context.actor.userId, isActive: true }).session(session);
    const member = await Member.findOne({ _id: context.account.memberId, userId: context.actor.userId }).session(session).lean();
    const account = await Account.findById(accountId, { members: 1 }).session(session).lean();
    if (!user) throw new RecurrenceUpdateError(401, 'UNAUTHENTICATED');
    if (!member || !account?.members.some((entry) => String(entry.memberId) === context.account.memberId && entry.role === context.account.role)) throw new RecurrenceUpdateError(404, 'NOT_FOUND');
}

async function withSnapshot<T>(context: AuthorizedContext, accountId: Types.ObjectId, read: (session: ClientSession) => Promise<T>) {
    return mongoose.connection.transaction(
        async (session) => {
            await assertAuthority(context, accountId, session);
            return read(session);
        },
        { readConcern: { level: 'snapshot' }, readPreference: 'primary', writeConcern: { w: 'majority' }, maxCommitTimeMS: 5000 }
    );
}

async function validateReferences(config: Config, accountId: Types.ObjectId, session: ClientSession) {
    if (!(await Category.exists({ _id: new Types.ObjectId(config.categoryId), accountId }).session(session))) throw new RecurrenceUpdateError(422, 'INVALID_REFERENCE');
    if (config.source === 'private') {
        const payerId = new Types.ObjectId(config.paidByMemberId!);
        if (!(await Member.exists({ _id: payerId }).session(session)) || !(await Account.exists({ _id: accountId, 'members.memberId': payerId }).session(session))) throw new RecurrenceUpdateError(422, 'INVALID_REFERENCE');
    }
}

export function recurrenceUpdateActivityScope() {
    return createRecurrenceActivityScope(async ({ session, kind, id: recordId, accountId, attest }) => {
        const aid = new Types.ObjectId(accountId);
        if (kind === 'recurrence') {
            const row = await RecurrenceRoot.findOne({ _id: recordId, accountId: aid }).session(session).lean<RootRow>();
            return row ? attest({ kind, id: recordId, accountId: id(row.accountId) }) : null;
        }
        if (kind === 'revision') {
            const row = await RecurrenceRevision.findOne({ _id: recordId, accountId: aid }).session(session).lean<RevisionRow>();
            return row ? attest({ kind, id: recordId, accountId: id(row.accountId), recurrenceId: id(row.recurrenceId) }) : null;
        }
        const row = await RecurrenceOccurrence.findOne({ _id: recordId, accountId: aid })
            .session(session)
            .lean<{ _id: Types.ObjectId; accountId: Types.ObjectId; recurrenceId: Types.ObjectId; occurrenceKey: string; parentTransactionId: Types.ObjectId | null }>();
        return row ? attest({ kind, id: recordId, accountId: id(row.accountId), recurrenceId: id(row.recurrenceId), occurrenceKey: row.occurrenceKey, transactionId: row.parentTransactionId ? id(row.parentTransactionId) : null }) : null;
    });
}

export async function writeNextRecurrenceRevision(
    { root, revisionId, config, actorUserId, createdAt }: { root: RecurrenceRevisionHead; revisionId: Types.ObjectId; config: StoredConfig; actorUserId: string; createdAt: Date },
    session: ClientSession
) {
    await RecurrenceRevision.create([{ _id: revisionId, accountId: root.accountId, recurrenceId: root._id, ordinal: root.nextRevisionOrdinal, config, actorUserId: new Types.ObjectId(actorUserId), createdAt, discardedAt: null }], { session });
    const claimed = await RecurrenceRoot.updateOne(
        { _id: root._id, accountId: root.accountId, mutationVersion: root.mutationVersion, currentRevisionId: root.currentRevisionId, nextRevisionOrdinal: root.nextRevisionOrdinal },
        { $set: { currentRevisionId: revisionId }, $inc: { mutationVersion: 1, nextRevisionOrdinal: 1 } },
        { session }
    );
    return claimed.modifiedCount === 1;
}

async function pendingConflictCount(accountId: Types.ObjectId, recurrenceId: Types.ObjectId, currentMonth: string, session: ClientSession) {
    const occurrences = await RecurrenceOccurrence.find({ accountId, recurrenceId, occurrenceKey: { $gte: currentMonth }, resolution: { $in: ['generated', 'manualLinked'] }, parentTransactionId: { $ne: null } }, { parentTransactionId: 1 })
        .session(session)
        .lean<{ parentTransactionId: Types.ObjectId }[]>();
    if (!occurrences.length) return 0;
    return Transaction.countDocuments({ accountId, _id: { $in: occurrences.map((row) => row.parentTransactionId) }, parentTransactionId: null, status: 'pending' }).session(session);
}

async function currentMonth(accountId: Types.ObjectId, session: ClientSession, at: Date) {
    const account = await Account.findById(accountId).session(session).lean();
    if (!account) throw new RecurrenceUpdateError(404, 'NOT_FOUND');
    try {
        return accountCalendar(account, at).currentMonth;
    } catch {
        throw new RecurrenceUpdateError(409, 'VERSION_STALE');
    }
}

async function readResult(context: AuthorizedContext, accountId: Types.ObjectId, recurrenceId: Types.ObjectId, identity: string, request: Request) {
    return withSnapshot(context, accountId, async (session) => {
        const commandId = activityCommand(identity, activityBatch(identity)).commandId;
        const events = await Event.find({ accountId, commandId }).session(session).lean();
        if (!events.length) return null;
        const event = events.find((row) => row.code === 'recurrence.config.updated' && row.subject?.id === id(recurrenceId));
        if (!event || !event.params?.revisionId || !event.params?.previousRevisionId) throw new RecurrenceUpdateError(409, 'INVALID_STATE');
        const revisionId = new Types.ObjectId(String(event.params.revisionId));
        const previousId = new Types.ObjectId(String(event.params.previousRevisionId));
        const [root, revision, previous] = await Promise.all([
            RecurrenceRoot.findOne({ _id: recurrenceId, accountId }).session(session).lean<RootRow>(),
            RecurrenceRevision.findOne({ _id: revisionId, accountId, recurrenceId }).session(session).lean<RevisionRow>(),
            RecurrenceRevision.findOne({ _id: previousId, accountId, recurrenceId }).session(session).lean<RevisionRow>()
        ]);
        if (!root || !revision || !previous || id(revision.actorUserId) !== context.actor.userId) throw new RecurrenceUpdateError(409, 'INVALID_STATE');
        const config = RecurrenceConfigSchema.safeParse({ ...normalizeStored(previous.config), ...request.config });
        if (!config.success || JSON.stringify(normalize(normalizeStored(revision.config))) !== JSON.stringify(normalize(config.data))) throw new RecurrenceUpdateError(409, 'INVALID_STATE');
        const changeList = changedFields(normalizeStored(previous.config), normalizeStored(revision.config));
        if (JSON.stringify(event.params.changedFields) !== JSON.stringify(changeList)) throw new RecurrenceUpdateError(409, 'INVALID_STATE');
        return RecurrenceMutationResultSchema.parse({
            recurrence: projectRoot(root, (await RecurrenceRevision.findOne({ _id: root.currentRevisionId, accountId, recurrenceId }).session(session).lean<RevisionRow>()) ?? revision),
            occurrence: null,
            changed: false
        });
    });
}

export async function updateRecurrence(context: AuthorizedContext, recurrenceIdText: string, rawBody: unknown) {
    if (!isTrustedAccountContext(context)) throw new RecurrenceUpdateError(403, 'FORBIDDEN');
    const parsed = RecurrenceUpdateSchema.safeParse(rawBody);
    if (!parsed.success || !/^[a-f\d]{24}$/i.test(recurrenceIdText)) throw new RecurrenceUpdateError(422, 'INVALID_STATE');
    const request = parsed.data;
    const accountId = new Types.ObjectId(context.account.accountId);
    const recurrenceId = new Types.ObjectId(recurrenceIdText);
    const identity = `v12:update:${id(accountId)}:${id(recurrenceId)}:${context.actor.userId}:${request.commandId}`;
    const replay = await readResult(context, accountId, recurrenceId, identity, request);
    if (replay) return replay;
    const at = now();
    const snapshot = await withSnapshot(context, accountId, async (session) => {
        const root = await RecurrenceRoot.findOne({ _id: recurrenceId, accountId }).session(session).lean<RootRow>();
        if (!root) throw new RecurrenceUpdateError(404, 'NOT_FOUND');
        if (root.mutationVersion !== request.expectedVersion) throw new RecurrenceUpdateError(409, 'VERSION_STALE');
        const revision = await RecurrenceRevision.findOne({ _id: root.currentRevisionId, accountId, recurrenceId, discardedAt: null }).session(session).lean<RevisionRow>();
        if (!revision) throw new RecurrenceUpdateError(409, 'INVALID_STATE');
        const config = RecurrenceConfigSchema.safeParse({ ...normalizeStored(revision.config), ...request.config });
        if (!config.success) throw new RecurrenceUpdateError(422, 'INVALID_STATE');
        const previousConfig = normalizeStored(revision.config);
        return { root, revision, config: config.data, changed: changedFields(previousConfig, config.data), currentMonth: await currentMonth(accountId, session, at) };
    });
    if (!snapshot.changed.length) {
        if (request.currentChoice) throw new RecurrenceUpdateError(422, 'INVALID_STATE');
        return RecurrenceMutationResultSchema.parse({ recurrence: projectRoot(snapshot.root, snapshot.revision), occurrence: null, changed: false });
    }
    await withSnapshot(context, accountId, (session) => validateReferences(snapshot.config, accountId, session));
    const initialCurrent = await withSnapshot(context, accountId, async (session) => RecurrenceOccurrence.findOne({ accountId, recurrenceId, occurrenceKey: snapshot.currentMonth }).session(session).lean());
    const due = isRecurrenceDue(snapshot.currentMonth, snapshot.config.startMonth, snapshot.config.intervalMonths);
    if (due && !initialCurrent && !request.currentChoice) throw new RecurrenceUpdateError(422, 'CURRENT_CHOICE_REQUIRED');
    if (due && initialCurrent && request.currentChoice) throw new RecurrenceUpdateError(409, 'VERSION_STALE');
    if (!due && request.currentChoice) throw new RecurrenceUpdateError(422, 'INVALID_STATE');
    const pendingCount = await withSnapshot(context, accountId, (session) => pendingConflictCount(accountId, recurrenceId, snapshot.currentMonth, session));
    if (pendingCount > 0 && !request.confirmPendingConflicts) throw new RecurrenceUpdateError(409, 'PENDING_CONFLICTS');

    const revisionId = stableId(`${identity}:revision`);
    const occurrenceId = due && !initialCurrent ? stableId(`${identity}:${snapshot.currentMonth}:occurrence`) : null;
    const transactionId = occurrenceId && request.currentChoice === 'create' ? stableId(`${identity}:${snapshot.currentMonth}:transaction`) : null;
    const intents: RecurrenceActivityIntent[] = [
        {
            code: 'recurrence.config.updated',
            subject: { kind: 'recurrence', id: id(recurrenceId) },
            params: { recurrenceId: id(recurrenceId), revisionId: id(revisionId), previousRevisionId: id(snapshot.revision._id), changedFields: snapshot.changed }
        }
    ];
    if (occurrenceId && request.currentChoice === 'create' && transactionId)
        intents.push({
            code: 'occurrence.generated',
            subject: { kind: 'occurrence', id: id(occurrenceId) },
            params: { recurrenceId: id(recurrenceId), revisionId: id(revisionId), occurrenceKey: snapshot.currentMonth, transactionId: id(transactionId) }
        });
    if (occurrenceId && request.currentChoice === 'skip')
        intents.push({
            code: 'occurrence.skipped',
            subject: { kind: 'occurrence', id: id(occurrenceId) },
            params: { recurrenceId: id(recurrenceId), occurrenceKey: snapshot.currentMonth }
        });
    const batch = activityBatch(identity);
    const command = activityCommand(identity, batch);
    const committed = await commitRecurrenceActivity(context, command, intents, recurrenceUpdateActivityScope(), async (session) => {
        await assertAuthority(context, accountId, session);
        const root = await RecurrenceRoot.findOne({ _id: recurrenceId, accountId }).session(session).lean<RootRow>();
        if (!root || root.mutationVersion !== request.expectedVersion || id(root.currentRevisionId) !== id(snapshot.revision._id)) throw new RecurrenceUpdateError(409, 'VERSION_STALE');
        const month = await currentMonth(accountId, session, now());
        if (month !== snapshot.currentMonth) throw new RecurrenceUpdateError(409, 'VERSION_STALE');
        const conflicts = await pendingConflictCount(accountId, recurrenceId, month, session);
        if (conflicts > 0 && !request.confirmPendingConflicts) throw new RecurrenceUpdateError(409, 'PENDING_CONFLICTS');
        const slot = await RecurrenceOccurrence.findOne({ accountId, recurrenceId, occurrenceKey: month }).session(session).lean();
        if (!!slot !== !!initialCurrent) throw new RecurrenceUpdateError(409, 'VERSION_STALE');
        if (due && !slot && !request.currentChoice) throw new RecurrenceUpdateError(422, 'CURRENT_CHOICE_REQUIRED');
        await validateReferences(snapshot.config, accountId, session);
        const storedConfig = { ...snapshot.config, categoryId: new Types.ObjectId(snapshot.config.categoryId), paidByMemberId: snapshot.config.paidByMemberId ? new Types.ObjectId(snapshot.config.paidByMemberId) : null };
        if (!(await writeNextRecurrenceRevision({ root, revisionId, config: storedConfig, actorUserId: context.actor.userId, createdAt: at }, session))) throw new RecurrenceUpdateError(409, 'VERSION_STALE');
        if (due && !slot && occurrenceId && request.currentChoice === 'skip')
            await RecurrenceOccurrence.create([{ _id: occurrenceId, accountId, recurrenceId, occurrenceKey: month, sourceRevisionId: revisionId, resolution: 'skipped', parentTransactionId: null }], { session });
        if (due && !slot && occurrenceId && transactionId && request.currentChoice === 'create') {
            const anchor = DateTime.fromISO(monthKeyToAnchorIso(month), { zone: 'utc' }).toJSDate();
            await Transaction.create(
                [
                    {
                        _id: transactionId,
                        accountId,
                        title: snapshot.config.title,
                        categoryId: new Types.ObjectId(snapshot.config.categoryId),
                        type: snapshot.config.type,
                        amountMinor: snapshot.config.expectedAmountMinor,
                        month: anchor,
                        bookDate: null,
                        status: 'pending',
                        isFromSharedAccount: snapshot.config.source === 'shared',
                        paidByMemberId: snapshot.config.paidByMemberId ? new Types.ObjectId(snapshot.config.paidByMemberId) : null,
                        parentTransactionId: null,
                        provenance: { origin: 'generated', generatedFrom: { recurrenceId, occurrenceKey: month, sourceRevisionId: revisionId }, currentAssignment: { recurrenceId, occurrenceKey: month, sourceRevisionId: revisionId } }
                    }
                ],
                { session }
            );
            await RecurrenceOccurrence.create([{ _id: occurrenceId, accountId, recurrenceId, occurrenceKey: month, sourceRevisionId: revisionId, resolution: 'generated', parentTransactionId: transactionId }], { session });
        }
        return true;
    }).catch(async (error: unknown) => {
        const status = await changedRecurrenceActivityTarget(error, accountId, [{ recurrenceId, expectedVersion: request.expectedVersion }]);
        const duplicate = error instanceof Error && 'code' in error && error.code === 11000;
        const claimedSlot =
            occurrenceId &&
            (duplicate || isRecurrenceActivityReferenceError(error)) &&
            (await withSnapshot(context, accountId, (session) =>
                RecurrenceOccurrence.exists({ accountId, recurrenceId, occurrenceKey: snapshot.currentMonth, _id: { $ne: occurrenceId } })
                    .session(session)
                    .exec()
            ));
        if (!status && !claimedSlot) throw error;
        const recovered = await readResult(context, accountId, recurrenceId, identity, request);
        if (recovered) return { recovered };
        throw new RecurrenceUpdateError(status ?? 409, status === 404 ? 'NOT_FOUND' : 'VERSION_STALE');
    });
    if ('recovered' in committed) return committed.recovered;
    const detail = await getRecurrenceDetail(context, id(recurrenceId));
    if (!detail) throw new RecurrenceUpdateError(503, 'COMMIT_UNKNOWN');
    return RecurrenceMutationResultSchema.parse({ recurrence: detail.recurrence, occurrence: detail.recent.find((item) => item.occurrenceKey === snapshot.currentMonth) ?? null, changed: committed.outcome === 'applied' });
}
