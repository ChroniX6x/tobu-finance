import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import mongoose, { Types, type ClientSession } from 'mongoose';
import { MongoOperationTimeoutError } from 'mongodb';
import { DateTime } from 'luxon';
import { ActivityWriteEventSchema, clipActivityText, ACTIVITY_TITLE_MAX, ACTIVITY_NAME_MAX, isRecurrenceActivityCode, type ActivityCode, type ActivityParams, type ActivitySubjectKind, type ActivityWriteEvent } from '@tobu/contracts/activity';
import { checkRecurrenceActivityScope, isRecurrenceActivityScope, type RecurrenceScopePort } from './recurrence-activity-scope.js';
import { isTrustedAccountContext, isAccountCreateContext, type AuthorizedContext } from '../auth/account-context.js';
import { isTrustedSystemActor, type SystemActor } from '../auth/system-actor.js';
import { User } from '../auth/models.js';
import Account from '../models/Account.js';
import Member from '../models/Member.js';
import Event from '../models/Event.js';

// Collection names are the existing domain collections, never provided by a client.
const collections: Record<Exclude<ActivitySubjectKind, 'member' | 'recurrence' | 'occurrence'>, string> = {
    account: 'accounts',
    transaction: 'transactions',
    category: 'categories',
    memberIncome: 'member_incomes',
    contributionRule: 'contribution_rules',
    categoryBudget: 'category_budgets',
    carryOver: 'carryovers',
    accountBalance: 'account_balances',
    legacyRecurrence: 'recurrences'
};
export type ActivityAuthority = AuthorizedContext | { readonly accountId: string; readonly system: SystemActor };
export type ActivityIntent = { [C in ActivityCode]: { code: C; subject: { kind: ActivitySubjectKind; id: string }; params: ActivityParams<C> } }[ActivityCode];
const trustedCommands = new WeakSet<object>();
const trustedBatches = new WeakSet<object>();
/** Stable server-owned action identity; never adopt a client batch identifier. */
export function activityBatch(domainIdentity: string) {
    if (!domainIdentity.trim()) throw new Error('ACTIVITY_BATCH_IDENTITY_REQUIRED');
    const batch = Object.freeze({ batchId: createHash('sha256').update('activity-batch:').update(domainIdentity).digest('hex') });
    trustedBatches.add(batch);
    return batch;
}

/** Stable *domain* identity (e.g. object id + expected version/action), never an HTTP body/header key.
 * New non-idempotent creates must allocate/recover a stable domain id before entering this layer.
 * A random new key on every HTTP retry does not provide idempotency and is forbidden by the caller contract.
 */
export function activityCommand(domainIdentity: string, batch?: ReturnType<typeof activityBatch>) {
    if (!domainIdentity.trim()) throw new Error('ACTIVITY_DOMAIN_IDENTITY_REQUIRED');
    if (batch && !trustedBatches.has(batch)) throw new ActivityWriteError('ACTIVITY_UNTRUSTED_BATCH');
    const command = Object.freeze({ commandId: createHash('sha256').update(domainIdentity).digest('hex'), correlationId: randomUUID(), date: DateTime.utc().toJSDate(), ...(batch ? { batchId: batch.batchId } : {}) });
    trustedCommands.add(command);
    return command;
}
type Command = ReturnType<typeof activityCommand>;
export type ActivityResult = { outcome: 'applied' | 'replayed' | 'noop'; eventIds: string[] };

export class ActivityWriteError extends Error {}
/** Unknown is deliberately not reported as rollback or success. Caller must retry/read with the SAME domain identity. */
export class ActivityCommitUnknown extends ActivityWriteError {}

/** A real write serializes user revocation with domain commands; null/missing historical revisions start at zero. */
export async function lockActivityUser(userId: string, session: ClientSession) {
    const user = await User.findOne({ _id: userId, isActive: true }, { __v: 1 }).session(session);
    if (!user) throw new ActivityWriteError('ACTIVITY_ACTOR_UNAVAILABLE');
    const rawVersion = user.get('__v');
    if (rawVersion !== undefined && rawVersion !== null && typeof rawVersion !== 'number') throw new ActivityWriteError('ACTIVITY_USER_REVISION_INVALID');
    const version = Number(rawVersion ?? 0);
    if (!Number.isSafeInteger(version) || version < 0 || version === Number.MAX_SAFE_INTEGER) throw new ActivityWriteError('ACTIVITY_USER_REVISION_INVALID');
    const updated = await User.updateOne({ _id: userId, isActive: true }, { $set: { __v: version + 1 } }, { session, timestamps: false });
    if (updated.modifiedCount !== 1) throw new ActivityWriteError('ACTIVITY_ACTOR_UNAVAILABLE');
}

function authority(context: ActivityAuthority) {
    if (isTrustedAccountContext(context)) return { accountId: context.account.accountId, actor: context.actor, trigger: { kind: 'user_action' as const } };
    if ('system' in context && isTrustedSystemActor(context.system)) {
        return { accountId: context.accountId, actor: { kind: 'system' as const }, trigger: { kind: context.system.trigger, ...(context.system.initiatedByUserId ? { initiatedByUserId: context.system.initiatedByUserId } : {}) } };
    }
    throw new ActivityWriteError('ACTIVITY_UNTRUSTED_AUTHORITY');
}

async function checkAuthority(context: ActivityAuthority, session?: ClientSession) {
    const auth = authority(context);
    const options = session ? { session } : {};
    const account = await Account.findById(auth.accountId, { members: 1 }, options).lean();
    if (!account) {
        if (isAccountCreateContext(context) && isTrustedAccountContext(context) && (await User.exists({ _id: context.actor.userId, isActive: true }).setOptions(options))) return auth;
        throw new ActivityWriteError('ACTIVITY_ACCOUNT_UNAVAILABLE');
    }
    if (isTrustedAccountContext(context)) {
        const user = await User.exists({ _id: context.actor.userId, isActive: true }).setOptions(options);
        const member = await Member.exists({ _id: context.account.memberId, userId: context.actor.userId }).setOptions(options);
        const entry = account.members.find((item) => String(item.memberId) === context.account.memberId);
        if (!user || !member || !entry || entry.role !== context.account.role) throw new ActivityWriteError('ACTIVITY_AUTHORITY_CHANGED');
        if (isAccountCreateContext(context)) {
            const linked = await Member.find({ userId: context.actor.userId }, { _id: 1 }, options).lean();
            const own = new Set(linked.map((item) => String(item._id)));
            const memberships = account.members.filter((item) => own.has(String(item.memberId)));
            if (memberships.length !== 1 || memberships[0]?.role !== 'owner') throw new ActivityWriteError('ACTIVITY_CREATOR_MAPPING_INVALID');
        }
    }
    return auth;
}

async function inAccount(kind: ActivitySubjectKind, id: string, accountId: string, session: ClientSession) {
    if (kind === 'recurrence' || kind === 'occurrence') throw new ActivityWriteError('ACTIVITY_E07_SCOPE_CAPABILITY_REQUIRED');
    const db = mongoose.connection.db!;
    if (kind === 'member') return !!(await Account.exists({ _id: accountId, 'members.memberId': id }).session(session));
    const filter = kind === 'account' ? { _id: new Types.ObjectId(id) } : { _id: new Types.ObjectId(id), accountId: new Types.ObjectId(accountId) };
    return (kind !== 'account' || id === accountId) && !!(await db.collection(collections[kind]).findOne(filter, { session, projection: { _id: 1 } }));
}
const removed = (code: string) => /\.(deleted|removed)$|Deleted$/.test(code);
const created = (code: string) => /\.(created|added|set)$|Created$/.test(code);

async function checkScope(events: ActivityWriteEvent[], session: ClientSession, phase: 'before' | 'after', scope?: RecurrenceScopePort) {
    for (const event of events) {
        if (isRecurrenceActivityCode(event.code)) {
            await checkRecurrenceActivityScope(scope!, event, session, phase, events);
            continue;
        }
        if ((phase === 'before' && !created(event.code)) || (phase === 'after' && !removed(event.code))) {
            if (!(await inAccount(event.subject.kind, event.subject.id, event.accountId, session))) throw new ActivityWriteError('ACTIVITY_SUBJECT_NOT_IN_ACCOUNT');
        }
        // Check all allowed referenced ids, including both sides of a category delta.
        if ((phase === 'before' && !removed(event.code)) || (phase === 'after' && removed(event.code))) continue;
        for (const [key, value] of Object.entries(event.params)) {
            const kind = key === 'categoryId' ? 'category' : key === 'memberId' ? 'member' : key === 'parentTransactionId' ? 'transaction' : null;
            if (!kind) continue;
            const ids = typeof value === 'object' && value !== null ? Object.values(value) : [value];
            for (const id of ids) {
                if (id && !(await inAccount(kind, String(id), event.accountId, session))) throw new ActivityWriteError('ACTIVITY_REFERENCE_NOT_IN_ACCOUNT');
            }
        }
    }
}

function prepare(context: ActivityAuthority, command: Command, intents: readonly ActivityIntent[], scope?: RecurrenceScopePort) {
    const auth = authority(context);
    const recurrenceIntents = intents.filter((intent) => isRecurrenceActivityCode(intent.code));
    if (intents.some((intent) => intent.code === 'account.timezone.changed') && (!isTrustedAccountContext(context) || context.account.role !== 'owner')) throw new ActivityWriteError('ACTIVITY_ACCOUNT_ZONE_OWNER_REQUIRED');
    if (recurrenceIntents.length) {
        if (!isRecurrenceActivityScope(scope)) throw new ActivityWriteError('ACTIVITY_E07_SCOPE_CAPABILITY_REQUIRED');
        if (auth.actor.kind === 'system' && recurrenceIntents.some((intent) => intent.code !== 'occurrence.generated')) throw new ActivityWriteError('ACTIVITY_E07_USER_REQUIRED');
        if (recurrenceIntents.some((intent) => ['recurrence.deleted', 'recurrence.revision.discarded'].includes(intent.code)) && (!isTrustedAccountContext(context) || context.account.role !== 'owner'))
            throw new ActivityWriteError('ACTIVITY_E07_OWNER_REQUIRED');
        for (const intent of recurrenceIntents)
            if ('choice' in intent.params && intent.params.choice === 'release' && recurrenceIntents.some((other) => other.code === 'occurrence.generated' && other.subject.id.toLowerCase() === intent.subject.id.toLowerCase()))
                throw new ActivityWriteError('ACTIVITY_E07_RELEASE_CANNOT_GENERATE');
    }
    if (!trustedCommands.has(command)) throw new ActivityWriteError('ACTIVITY_UNTRUSTED_COMMAND');
    if (intents.length === 0) throw new ActivityWriteError('ACTIVITY_INTENT_REQUIRED');
    if (isAccountCreateContext(context) && (intents.length !== 1 || intents[0]?.code !== 'account.created')) throw new ActivityWriteError('ACTIVITY_CREATE_CONTEXT_RESTRICTED');
    const events = intents.map((intent) => {
        const params: Record<string, unknown> = { ...intent.params };
        // Optional E07 references must have the same identity before and after BSON omits undefined values.
        if (isRecurrenceActivityCode(intent.code)) for (const key of Object.keys(params)) if (params[key] === undefined) delete params[key];
        // HTTP ObjectIds are case-insensitive; the frozen BSON validator stores canonical lower-case ids.
        for (const key of ['transactionId', 'parentTransactionId', 'categoryId', 'memberId', 'ruleId', 'recurrenceId', 'revisionId', 'previousRevisionId', 'restoredRevisionId', 'previousRecurrenceId', 'previousOccurrenceId']) {
            const value = params[key];
            const normalize = (id: unknown) => (typeof id === 'string' && /^[a-f\d]{24}$/i.test(id) ? id.toLowerCase() : id);
            if (value && typeof value === 'object' && !Array.isArray(value)) params[key] = Object.fromEntries(Object.entries(value).map(([side, id]) => [side, normalize(id)]));
            else if (value !== undefined) params[key] = normalize(value);
        }
        if ('title' in params) {
            const title = compatibleText(params.title, ACTIVITY_TITLE_MAX);
            delete params.title;
            if (title) params.title = title;
        }
        if ('name' in params) params.name = compatibleText(params.name, ACTIVITY_NAME_MAX) ?? null;
        return ActivityWriteEventSchema.parse({
            ...auth,
            accountId: auth.accountId.toLowerCase(),
            commandId: command.commandId,
            correlationId: command.correlationId,
            ...(command.batchId ? { batchId: command.batchId } : {}),
            date: command.date,
            schemaVersion: 1,
            code: intent.code,
            subject: { ...intent.subject, id: intent.subject.id.toLowerCase() },
            params
        });
    });
    const identities = events.map((event) => `${event.code}:${event.subject.kind}:${event.subject.id}`);
    if (new Set(identities).size !== identities.length) throw new ActivityWriteError('ACTIVITY_DUPLICATE_INTENT');
    const ids = events.map((event, index) => new Types.ObjectId(createHash('sha256').update(`${event.accountId}:${command.commandId}:${index}`).digest('hex').slice(0, 24)));
    return { events, ids };
}

/** E01's Zod max uses UTF-16 units, Mongo maxLength uses codepoints. Meet both without splitting a surrogate pair. */
function compatibleText(value: unknown, max: number) {
    const text = clipActivityText(value, max);
    if (!text) return undefined;
    let result = '';
    for (const point of text) {
        if (result.length + point.length > max) break;
        result += point;
    }
    return result;
}

function comparable(event: ActivityWriteEvent) {
    return Object.fromEntries(Object.entries(event).filter(([key]) => !['date', 'correlationId'].includes(key)));
}

async function readback(events: ActivityWriteEvent[], ids: Types.ObjectId[], session?: ClientSession): Promise<ActivityResult | null> {
    const query = Event.find({ _id: { $in: ids } });
    if (session) query.session(session);
    else query.read('primary').readConcern('majority');
    const rows = await query.lean();
    if (rows.length === 0) return null;
    if (rows.length !== events.length) throw new ActivityWriteError('ACTIVITY_INCOMPLETE_READBACK');
    for (let index = 0; index < ids.length; index++) {
        const row = rows.find((item) => String(item._id) === String(ids[index]))!;
        const raw = Object.fromEntries(Object.entries(row).filter(([key]) => !['_id', 'createdAt', 'updatedAt', '__v'].includes(key)));
        const stored = ActivityWriteEventSchema.parse({ ...raw, accountId: String(raw.accountId) });
        // Legacy compatibility column defaults to null on the model; it is not command identity.
        delete stored.createdByMemberId;
        if (!isDeepStrictEqual(comparable(stored), comparable(events[index]!))) throw new ActivityWriteError('ACTIVITY_COMMAND_CONFLICT');
    }
    // Detect changed fanout as well as changed payloads on an existing identity.
    const countQuery = Event.countDocuments({ accountId: events[0]!.accountId, commandId: events[0]!.commandId });
    if (session) countQuery.session(session);
    else countQuery.read('primary').readConcern('majority');
    if ((await countQuery) !== events.length) throw new ActivityWriteError('ACTIVITY_COMMAND_CONFLICT');
    return { outcome: 'replayed', eventIds: ids.map(String) };
}

/** Reuses an existing H02 transaction/session. Never commits, catches errors or starts an event session.
 * mutate must await sequential domain writes with this session and return true only for a real mutation;
 * false means NO writes at all. No network/filesystem side effects in retryable callbacks.
 */
export async function writeActivityInSession(
    session: ClientSession,
    context: ActivityAuthority,
    command: Command,
    intents: readonly ActivityIntent[],
    mutate: (session: ClientSession) => Promise<boolean>,
    scope?: RecurrenceScopePort
): Promise<ActivityResult> {
    if (!session.inTransaction()) throw new ActivityWriteError('ACTIVITY_TRANSACTION_REQUIRED');
    const { events, ids } = prepare(context, command, intents, scope);
    await checkAuthority(context, session);
    const prior = await readback(events, ids, session);
    if (prior) return prior;
    await checkScope(events, session, 'before', scope);
    if (!(await mutate(session))) return { outcome: 'noop', eventIds: [] };
    if (isTrustedAccountContext(context)) {
        await lockActivityUser(context.actor.userId, session);
    }
    // Every account writer shares the account document with membership/role mutations.
    // A concurrent revocation forces a retry and a fresh authority check, rather than write skew.
    const account = await Account.findById(events[0]!.accountId, { __v: 1 }).session(session);
    if (!account) throw new ActivityWriteError('ACTIVITY_ACCOUNT_UNAVAILABLE');
    const rawVersion = account.get('__v');
    if (rawVersion !== undefined && rawVersion !== null && typeof rawVersion !== 'number') throw new ActivityWriteError('ACTIVITY_ACCOUNT_REVISION_INVALID');
    const version = Number(rawVersion ?? 0);
    if (!Number.isSafeInteger(version) || version < 0 || version === Number.MAX_SAFE_INTEGER) throw new ActivityWriteError('ACTIVITY_ACCOUNT_REVISION_INVALID');
    await Account.updateOne({ _id: account._id }, { $set: { updatedAt: command.date, __v: version + 1 } }, { session, timestamps: false });
    if (isAccountCreateContext(context)) await checkAuthority(context, session);
    await checkScope(events, session, 'after', scope);
    for (let index = 0; index < events.length; index++) await Event.create([{ ...events[index], _id: ids[index] }], { session });
    return { outcome: 'applied', eventIds: ids.map(String) };
}

/** Read-only reconciliation for a caller that owns the outer H02 transaction. */
export async function reconcileActivity(context: ActivityAuthority, command: Command, intents: readonly ActivityIntent[], session?: ClientSession, scope?: RecurrenceScopePort) {
    const { events, ids } = prepare(context, command, intents, scope);
    await checkAuthority(context, session);
    return readback(events, ids, session);
}

/** Same transaction pattern as H02; commit errors are reconciled using durable existing Event _id keys.
 * Duplicate-key after concurrent commands is success ONLY after exact majority readback. No blind replay.
 */
export async function commitActivity(context: ActivityAuthority, command: Command, intents: readonly ActivityIntent[], mutate: (session: ClientSession) => Promise<boolean>, scope?: RecurrenceScopePort): Promise<ActivityResult> {
    const { events, ids } = prepare(context, command, intents, scope);
    try {
        // Driver 6 supports timeoutMS here; Mongoose's narrower TransactionOptions omits that field.
        const options = { readConcern: { level: 'snapshot' as const }, writeConcern: { w: 'majority' as const }, maxCommitTimeMS: 5000, timeoutMS: 15000 };
        return await mongoose.connection.transaction((session) => writeActivityInSession(session, context, command, intents, mutate, scope), options);
    } catch (error) {
        // CSOT expiry can replace the last labelled commit error. Treat it conservatively as unknown,
        // including an expiry before commit: absence of a receipt never authorizes a success response.
        const unknown = error instanceof MongoOperationTimeoutError || (error instanceof Error && 'hasErrorLabel' in error && typeof error.hasErrorLabel === 'function' && error.hasErrorLabel('UnknownTransactionCommitResult'));
        const duplicate = error instanceof Error && 'code' in error && error.code === 11000;
        if (!unknown && !duplicate) throw error;
        await checkAuthority(context);
        const prior = await readback(events, ids);
        if (prior) return prior;
        if (unknown) throw new ActivityCommitUnknown('ACTIVITY_COMMIT_UNKNOWN_READBACK_REQUIRED', { cause: error });
        throw error;
    }
}
