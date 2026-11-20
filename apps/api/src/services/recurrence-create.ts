import { createHash } from 'node:crypto';
import mongoose, { Types, type ClientSession } from 'mongoose';
import { RecurrenceCreateSchema, RecurrenceConfigSchema, RecurrenceMutationResultSchema, RecurrenceOccurrenceSchema, RecurrenceParentSchema, RecurrenceRootSchema } from '@tobu/contracts/recurrence-mvp';
import { monthKeyToAnchorIso } from '@tobu/contracts/calendar';
import { DateTime } from 'luxon';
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
import { commitRecurrenceActivity, type RecurrenceActivityIntent } from './recurrence-activity.js';
import { createRecurrenceActivityScope } from './recurrence-activity-scope.js';
import { accountCalendar } from './account-time-zone-policy.js';
import { now } from '../lib/clock.js';
import { isDue } from './recurrence-schedule.js';

type CreateRequest = ReturnType<typeof RecurrenceCreateSchema.parse>;
type Config = CreateRequest['config'];
type RootRecord = {
    _id: unknown;
    accountId: unknown;
    isActive: boolean;
    mutationVersion: number;
    nextRevisionOrdinal: number;
    createdAt: Date;
    updatedAt: Date;
    currentRevisionId: unknown;
};
type StoredConfig = {
    title: string;
    type: 'expense' | 'income';
    expectedAmountMinor: number;
    categoryId: unknown;
    source: 'shared' | 'private';
    paidByMemberId: unknown;
    startMonth: string;
    intervalMonths: number;
    dayOfMonth: number | null;
    notes: string | null;
};
type RevisionRecord = {
    _id: unknown;
    accountId: unknown;
    recurrenceId: unknown;
    ordinal: number;
    config: StoredConfig;
    createdAt: Date;
    actorUserId: unknown;
    discardedAt: Date | null;
};
type OccurrenceRecord = {
    _id: unknown;
    accountId: unknown;
    recurrenceId: unknown;
    occurrenceKey: string;
    sourceRevisionId: unknown;
    resolution: 'generated' | 'manualLinked' | 'skipped' | 'intentionallyReleased';
    parentTransactionId: unknown;
};
type TransactionRecord = {
    _id: unknown;
    accountId: unknown;
    title: string;
    categoryId: unknown;
    type: 'expense' | 'income';
    amountMinor: number;
    status: 'pending' | 'booked';
    bookDate: Date | null;
    month: Date;
    isFromSharedAccount: boolean;
    paidByMemberId: unknown;
    provenance: {
        origin: 'manual' | 'generated';
        generatedFrom: { recurrenceId: unknown; occurrenceKey: string; sourceRevisionId: unknown } | null;
        currentAssignment: { recurrenceId: unknown; occurrenceKey: string; sourceRevisionId: unknown } | null;
    } | null;
};

export class RecurrenceCreateError extends Error {
    constructor(
        readonly status: number,
        readonly code: string
    ) {
        super(code);
    }
}

const stableId = (identity: string) => new Types.ObjectId(createHash('sha256').update(identity).digest().subarray(0, 12));
const idString = (value: unknown) => String(value).toLowerCase();
const iso = (value: Date) => value.toISOString();

async function assertCallerAuthority(context: AuthorizedContext, accountId: Types.ObjectId, session: ClientSession) {
    const user = await User.exists({ _id: context.actor.userId, isActive: true }).session(session);
    const member = await Member.findOne({ _id: context.account.memberId, userId: context.actor.userId }).session(session).lean();
    const account = await Account.findById(accountId, { members: 1 }).session(session).lean();
    if (!user) throw new RecurrenceCreateError(401, 'UNAUTHENTICATED');
    if (!member || !account?.members.some((entry) => String(entry.memberId) === context.account.memberId)) throw new RecurrenceCreateError(404, 'NOT_FOUND');
}

async function withAuthorizedSnapshot<T>(context: AuthorizedContext, accountId: Types.ObjectId, read: (session: ClientSession) => Promise<T>) {
    return mongoose.connection.transaction(
        async (session) => {
            await assertCallerAuthority(context, accountId, session);
            return read(session);
        },
        { readConcern: { level: 'snapshot' }, readPreference: 'primary', writeConcern: { w: 'majority' }, maxCommitTimeMS: 5000 }
    );
}

async function validateReferences(config: Config, accountId: Types.ObjectId, session: ClientSession) {
    const categoryId = new Types.ObjectId(config.categoryId);
    const category = await Category.exists({ _id: categoryId, accountId }).session(session);
    if (!category) throw new RecurrenceCreateError(422, 'INVALID_REFERENCE');
    if (config.source === 'private') {
        const payerId = new Types.ObjectId(config.paidByMemberId!);
        const payer = await Member.exists({ _id: payerId }).session(session);
        const payerInAccount = await Account.exists({ _id: accountId, 'members.memberId': payerId }).session(session);
        if (!payer || !payerInAccount) throw new RecurrenceCreateError(422, 'INVALID_REFERENCE');
    }
}

function normalizeConfig(config: Config) {
    return {
        title: config.title,
        type: config.type,
        expectedAmountMinor: config.expectedAmountMinor,
        categoryId: config.categoryId.toLowerCase(),
        source: config.source,
        paidByMemberId: config.paidByMemberId?.toLowerCase() ?? null,
        startMonth: config.startMonth,
        intervalMonths: config.intervalMonths,
        dayOfMonth: config.dayOfMonth,
        notes: config.notes
    };
}

function normalizeStoredConfig(config: StoredConfig) {
    return {
        title: config.title,
        type: config.type,
        expectedAmountMinor: config.expectedAmountMinor,
        categoryId: idString(config.categoryId),
        source: config.source,
        paidByMemberId: config.paidByMemberId ? idString(config.paidByMemberId) : null,
        startMonth: config.startMonth,
        intervalMonths: config.intervalMonths,
        dayOfMonth: config.dayOfMonth,
        notes: config.notes
    };
}

function recurrenceScope() {
    return createRecurrenceActivityScope(async ({ session, kind, id, accountId, attest }) => {
        const aid = new Types.ObjectId(accountId);
        if (kind === 'recurrence') {
            const row = await RecurrenceRoot.findOne({ _id: id, accountId: aid }).session(session).lean<RootRecord>();
            return row ? attest({ kind, id, accountId: idString(row.accountId) }) : null;
        }
        if (kind === 'revision') {
            const row = await RecurrenceRevision.findOne({ _id: id, accountId: aid }).session(session).lean<RevisionRecord>();
            return row ? attest({ kind, id, accountId: idString(row.accountId), recurrenceId: idString(row.recurrenceId) }) : null;
        }
        const row = await RecurrenceOccurrence.findOne({ _id: id, accountId: aid }).session(session).lean<OccurrenceRecord>();
        return row ? attest({ kind, id, accountId: idString(row.accountId), recurrenceId: idString(row.recurrenceId), occurrenceKey: row.occurrenceKey, transactionId: row.parentTransactionId ? idString(row.parentTransactionId) : null }) : null;
    });
}

function toRoot(root: RootRecord, revision: RevisionRecord) {
    return RecurrenceRootSchema.parse({
        id: idString(root._id),
        accountId: idString(root.accountId),
        isActive: root.isActive,
        mutationVersion: root.mutationVersion,
        nextRevisionOrdinal: root.nextRevisionOrdinal,
        currentRevision: {
            id: idString(revision._id),
            accountId: idString(revision.accountId),
            recurrenceId: idString(revision.recurrenceId),
            ordinal: revision.ordinal,
            config: normalizeStoredConfig(revision.config),
            createdAt: iso(revision.createdAt),
            actorUserId: idString(revision.actorUserId),
            discardedAt: revision.discardedAt ? iso(revision.discardedAt) : null
        },
        createdAt: iso(root.createdAt),
        updatedAt: iso(root.updatedAt)
    });
}

function toOccurrence(occurrence: OccurrenceRecord, parent: TransactionRecord | null) {
    const parentResult = parent
        ? RecurrenceParentSchema.parse({
              id: idString(parent._id),
              accountId: idString(parent.accountId),
              title: parent.title,
              categoryId: parent.categoryId ? idString(parent.categoryId) : null,
              type: parent.type,
              amountMinor: parent.amountMinor,
              status: parent.status,
              bookDate: parent.bookDate ? iso(parent.bookDate) : null,
              month: iso(parent.month),
              isFromSharedAccount: parent.isFromSharedAccount,
              paidByMemberId: parent.paidByMemberId ? idString(parent.paidByMemberId) : null,
              provenance: {
                  origin: parent.provenance?.origin ?? 'manual',
                  generatedFrom: parent.provenance?.generatedFrom
                      ? {
                            recurrenceId: idString(parent.provenance.generatedFrom.recurrenceId),
                            occurrenceKey: parent.provenance.generatedFrom.occurrenceKey,
                            sourceRevisionId: idString(parent.provenance.generatedFrom.sourceRevisionId)
                        }
                      : null,
                  currentAssignment: parent.provenance?.currentAssignment
                      ? {
                            recurrenceId: idString(parent.provenance.currentAssignment.recurrenceId),
                            occurrenceKey: parent.provenance.currentAssignment.occurrenceKey,
                            sourceRevisionId: idString(parent.provenance.currentAssignment.sourceRevisionId)
                        }
                      : null
              }
          })
        : null;
    return RecurrenceOccurrenceSchema.parse({
        id: idString(occurrence._id),
        accountId: idString(occurrence.accountId),
        recurrenceId: idString(occurrence.recurrenceId),
        occurrenceKey: occurrence.occurrenceKey,
        sourceRevisionId: idString(occurrence.sourceRevisionId),
        resolution: occurrence.resolution,
        parent: parentResult
    });
}

async function readCommandResult(context: AuthorizedContext, accountId: Types.ObjectId, rootId: Types.ObjectId, identity: string, config: Config, currentChoice?: 'create' | 'skip') {
    return withAuthorizedSnapshot(context, accountId, async (session) => {
        const root = await RecurrenceRoot.findOne({ _id: rootId, accountId }).session(session).lean<RootRecord>();
        const events = await Event.find({ accountId, commandId: activityCommand(identity, activityBatch(identity)).commandId })
            .session(session)
            .lean();
        if (!root) {
            if (events.length) throw new RecurrenceCreateError(409, 'INVALID_STATE');
            return null;
        }
        const revision = await RecurrenceRevision.findOne({ _id: root.currentRevisionId, accountId, recurrenceId: rootId, ordinal: 1, discardedAt: null }).session(session).lean<RevisionRecord>();
        if (!revision || idString(revision.actorUserId) !== context.actor.userId || JSON.stringify(normalizeStoredConfig(revision.config)) !== JSON.stringify(normalizeConfig(config))) throw new RecurrenceCreateError(409, 'INVALID_STATE');
        const created = events.find((event) => event.code === 'recurrence.created' && event.subject?.kind === 'recurrence' && event.subject?.id === rootId.toHexString() && event.params?.revisionId === idString(revision._id));
        const initialOccurrenceEvent = events.find((event) => event.code === 'occurrence.generated' || event.code === 'occurrence.skipped');
        if (!created || events.length !== (initialOccurrenceEvent ? 2 : 1)) throw new RecurrenceCreateError(409, 'INVALID_STATE');
        const savedChoice = initialOccurrenceEvent?.code === 'occurrence.generated' ? 'create' : initialOccurrenceEvent?.code === 'occurrence.skipped' ? 'skip' : undefined;
        if (savedChoice !== currentChoice) throw new RecurrenceCreateError(409, 'INVALID_STATE');
        let occurrenceResult = null;
        if (initialOccurrenceEvent) {
            const occurrenceId = new Types.ObjectId(initialOccurrenceEvent.subject.id);
            const occurrence = await RecurrenceOccurrence.findOne({ _id: occurrenceId, accountId, recurrenceId: rootId }).session(session).lean<OccurrenceRecord>();
            if (!occurrence) throw new RecurrenceCreateError(409, 'INVALID_STATE');
            const parent = occurrence.parentTransactionId ? await Transaction.findOne({ _id: occurrence.parentTransactionId, accountId, parentTransactionId: null }).session(session).lean<TransactionRecord>() : null;
            occurrenceResult = toOccurrence(occurrence, parent);
        }
        return RecurrenceMutationResultSchema.parse({ recurrence: toRoot(root, revision), occurrence: occurrenceResult, changed: false });
    });
}

export async function createRecurrence(context: AuthorizedContext, rawBody: unknown) {
    if (!isTrustedAccountContext(context)) throw new RecurrenceCreateError(403, 'FORBIDDEN');
    const parsed = RecurrenceCreateSchema.safeParse(rawBody);
    if (!parsed.success) throw new RecurrenceCreateError(422, 'INVALID_STATE');
    const request = parsed.data;
    const config = RecurrenceConfigSchema.parse(request.config);
    const accountId = new Types.ObjectId(context.account.accountId);
    const identity = `v08:create:${accountId.toHexString()}:${context.actor.userId}:${request.commandId}`;
    const rootId = stableId(`${identity}:root`);
    const revisionId = stableId(`${identity}:revision`);

    const replay = await readCommandResult(context, accountId, rootId, identity, config, request.currentChoice);
    if (replay) return replay;

    const at = now();
    const current = await withAuthorizedSnapshot(context, accountId, async (session) => {
        const account = await Account.findById(accountId).session(session).lean();
        if (!account) throw new RecurrenceCreateError(404, 'NOT_FOUND');
        let calendar;
        try {
            calendar = accountCalendar(account, at);
        } catch {
            throw new RecurrenceCreateError(409, 'VERSION_STALE');
        }
        const due = isDue(calendar.currentMonth, config.startMonth, config.intervalMonths);
        if (due && !request.currentChoice) throw new RecurrenceCreateError(422, 'CURRENT_CHOICE_REQUIRED');
        if (!due && request.currentChoice) throw new RecurrenceCreateError(422, 'INVALID_STATE');
        await validateReferences(config, accountId, session);
        return { currentMonth: calendar.currentMonth, due };
    });
    const occurrenceId = current.due ? stableId(`${identity}:${current.currentMonth}:occurrence`) : null;
    const transactionId = current.due && request.currentChoice === 'create' ? stableId(`${identity}:${current.currentMonth}:transaction`) : null;
    const intents: RecurrenceActivityIntent[] = [
        {
            code: 'recurrence.created',
            subject: { kind: 'recurrence', id: rootId.toHexString() },
            params: { recurrenceId: rootId.toHexString(), revisionId: revisionId.toHexString(), title: config.title }
        }
    ];
    if (current.due && request.currentChoice === 'create' && occurrenceId && transactionId) {
        intents.push({
            code: 'occurrence.generated',
            subject: { kind: 'occurrence', id: occurrenceId.toHexString() },
            params: { recurrenceId: rootId.toHexString(), revisionId: revisionId.toHexString(), occurrenceKey: current.currentMonth, transactionId: transactionId.toHexString() }
        });
    } else if (current.due && request.currentChoice === 'skip' && occurrenceId) {
        intents.push({ code: 'occurrence.skipped', subject: { kind: 'occurrence', id: occurrenceId.toHexString() }, params: { recurrenceId: rootId.toHexString(), occurrenceKey: current.currentMonth } });
    }

    const batch = activityBatch(identity);
    const command = activityCommand(identity, batch);
    const scope = recurrenceScope();
    const activity = await commitRecurrenceActivity(context, command, intents, scope, async (session) => {
        await assertCallerAuthority(context, accountId, session);
        const account = await Account.findById(accountId).session(session).lean();
        if (!account) throw new RecurrenceCreateError(404, 'NOT_FOUND');
        let sessionMonth: string;
        try {
            sessionMonth = accountCalendar(account, at).currentMonth;
        } catch {
            throw new RecurrenceCreateError(409, 'VERSION_STALE');
        }
        if (sessionMonth !== current.currentMonth || isDue(sessionMonth, config.startMonth, config.intervalMonths) !== current.due) throw new RecurrenceCreateError(409, 'VERSION_STALE');
        await validateReferences(config, accountId, session);
        if (await RecurrenceRoot.exists({ _id: rootId, accountId }).session(session)) throw new RecurrenceCreateError(409, 'INVALID_STATE');

        const createdAt = at;
        const revisionConfig = { ...normalizeConfig(config), categoryId: new Types.ObjectId(config.categoryId), paidByMemberId: config.paidByMemberId ? new Types.ObjectId(config.paidByMemberId) : null };
        await RecurrenceRevision.create(
            [
                {
                    _id: revisionId,
                    accountId,
                    recurrenceId: rootId,
                    ordinal: 1,
                    config: revisionConfig,
                    actorUserId: new Types.ObjectId(context.actor.userId),
                    createdAt,
                    discardedAt: null
                }
            ],
            { session }
        );
        await RecurrenceRoot.create([{ _id: rootId, accountId, isActive: true, mutationVersion: 1, nextRevisionOrdinal: 2, currentRevisionId: revisionId, createdAt, updatedAt: createdAt }], { session });
        if (current.due && occurrenceId && request.currentChoice === 'skip') {
            await RecurrenceOccurrence.create([{ _id: occurrenceId, accountId, recurrenceId: rootId, occurrenceKey: current.currentMonth, sourceRevisionId: revisionId, resolution: 'skipped', parentTransactionId: null }], { session });
        }
        if (current.due && occurrenceId && transactionId && request.currentChoice === 'create') {
            const month = DateTime.fromISO(monthKeyToAnchorIso(current.currentMonth), { zone: 'utc' }).toJSDate();
            await Transaction.create(
                [
                    {
                        _id: transactionId,
                        accountId,
                        title: config.title,
                        categoryId: new Types.ObjectId(config.categoryId),
                        type: config.type,
                        amountMinor: config.expectedAmountMinor,
                        month,
                        bookDate: null,
                        status: 'pending',
                        isFromSharedAccount: config.source === 'shared',
                        paidByMemberId: config.source === 'private' ? new Types.ObjectId(config.paidByMemberId!) : null,
                        parentTransactionId: null,
                        provenance: {
                            origin: 'generated',
                            generatedFrom: { recurrenceId: rootId, occurrenceKey: current.currentMonth, sourceRevisionId: revisionId },
                            currentAssignment: { recurrenceId: rootId, occurrenceKey: current.currentMonth, sourceRevisionId: revisionId }
                        }
                    }
                ],
                { session }
            );
            await RecurrenceOccurrence.create([{ _id: occurrenceId, accountId, recurrenceId: rootId, occurrenceKey: current.currentMonth, sourceRevisionId: revisionId, resolution: 'generated', parentTransactionId: transactionId }], { session });
        }
        return true;
    });
    if (activity.outcome === 'noop') throw new RecurrenceCreateError(409, 'INVALID_STATE');

    const result = await readCommandResult(context, accountId, rootId, identity, config, request.currentChoice);
    if (!result) throw new RecurrenceCreateError(503, 'COMMIT_UNKNOWN');
    return RecurrenceMutationResultSchema.parse({ ...result, changed: activity.outcome === 'applied' });
}
