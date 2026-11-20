import { createHash, randomUUID } from 'node:crypto';
import mongoose, { Types, type ClientSession } from 'mongoose';
import { monthKeyToAnchorIso } from '@tobu/contracts/calendar';
import { RecurrenceEnsureSchema, RecurrenceEnsureResultSchema, RecurrenceParentSchema } from '@tobu/contracts/recurrence-mvp';
import { DateTime } from 'luxon';
import { User } from '../auth/models.js';
import type { AuthorizedContext } from '../auth/account-context.js';
import { isTrustedAccountContext } from '../auth/account-context.js';
import { createSystemActor } from '../auth/system-actor.js';
import { ActivityCommitUnknown, activityBatch, activityCommand, lockActivityUser } from './activity-writer.js';
import { commitRecurrenceActivity } from './recurrence-activity.js';
import { createRecurrenceActivityScope } from './recurrence-activity-scope.js';
import { accountCalendar } from './account-time-zone-policy.js';
import { now } from '../lib/clock.js';
import Account from '../models/Account.js';
import Category from '../models/Category.js';
import Member from '../models/Member.js';
import RecurrenceRoot from '../models/RecurrenceRoot.js';
import RecurrenceRevision from '../models/RecurrenceRevision.js';
import RecurrenceOccurrence from '../models/RecurrenceOccurrence.js';
import Transaction from '../models/Transaction.js';
import { isDue } from './recurrence-schedule.js';

export class RecurrenceEnsureError extends Error {
    constructor(
        readonly status: number,
        readonly code: string
    ) {
        super(code);
    }
}

const stableId = (identity: string) => new Types.ObjectId(createHash('sha256').update(`d07:${identity}`).digest().subarray(0, 12));
const idString = (value: unknown) => String(value).toLowerCase();
const blocked = (recurrenceId: Types.ObjectId, currentMonth: string, code: 'INVALID_REFERENCE' | 'INVALID_STATE' | 'VERSION_STALE') => ({
    recurrenceId: idString(recurrenceId),
    occurrenceKey: currentMonth,
    result: 'blocked' as const,
    transactionId: null,
    code
});
const failed = (recurrenceId: Types.ObjectId, currentMonth: string, code: 'COMMIT_UNKNOWN' | 'MAINTENANCE' | 'ROOT_FAILED') => ({
    recurrenceId: idString(recurrenceId),
    occurrenceKey: currentMonth,
    result: 'error' as const,
    transactionId: null,
    code
});

async function assertCallerAuthority(context: AuthorizedContext, accountId: Types.ObjectId, session: ClientSession) {
    const user = await User.exists({ _id: context.actor.userId, isActive: true }).session(session);
    const member = await Member.findOne({ _id: context.account.memberId, userId: context.actor.userId }).session(session).lean();
    const account = await Account.findById(accountId, { members: 1 }).session(session).lean();
    if (!user) throw new RecurrenceEnsureError(401, 'UNAUTHENTICATED');
    if (!member || !account?.members.some((entry) => String(entry.memberId) === context.account.memberId)) throw new RecurrenceEnsureError(404, 'NOT_FOUND');
}

/** Read-only snapshot used for existing/no-op/reconciliation responses; it never writes a lock or event. */
function withAuthorizedSnapshot<T>(context: AuthorizedContext, accountId: Types.ObjectId, read: (session: ClientSession) => Promise<T>) {
    return mongoose.connection.transaction(
        async (session) => {
            await assertCallerAuthority(context, accountId, session);
            return read(session);
        },
        { readConcern: { level: 'snapshot' }, readPreference: 'primary', writeConcern: { w: 'majority' }, maxCommitTimeMS: 5000 }
    );
}

async function existingOutcome(accountId: Types.ObjectId, recurrenceId: Types.ObjectId, currentMonth: string, session: ClientSession) {
    const occurrence = await RecurrenceOccurrence.findOne({ accountId, recurrenceId, occurrenceKey: currentMonth }).session(session).lean();
    if (occurrence) {
        const sourceRevision = await RecurrenceRevision.findOne({ _id: occurrence.sourceRevisionId, accountId, recurrenceId }).session(session).lean();
        if (!sourceRevision) return blocked(recurrenceId, currentMonth, 'INVALID_REFERENCE');
        if (occurrence.resolution === 'skipped' || occurrence.resolution === 'intentionallyReleased') {
            if (occurrence.parentTransactionId !== null) return blocked(recurrenceId, currentMonth, 'INVALID_STATE');
            return { recurrenceId: idString(recurrenceId), occurrenceKey: currentMonth, result: occurrence.resolution === 'skipped' ? ('skipped' as const) : ('released' as const), transactionId: null };
        }
        if (!occurrence.parentTransactionId) return blocked(recurrenceId, currentMonth, 'INVALID_STATE');

        const parent = await Transaction.findOne({ _id: occurrence.parentTransactionId, accountId, parentTransactionId: null }).session(session).lean();
        if (!parent) return blocked(recurrenceId, currentMonth, 'INVALID_REFERENCE');
        const assignmentInput = (value: { recurrenceId: unknown; occurrenceKey: string; sourceRevisionId: unknown } | null | undefined) =>
            value ? { recurrenceId: idString(value.recurrenceId), occurrenceKey: value.occurrenceKey, sourceRevisionId: idString(value.sourceRevisionId) } : null;
        const parentContract = RecurrenceParentSchema.safeParse({
            id: idString(parent._id),
            accountId: idString(parent.accountId),
            title: parent.title,
            categoryId: parent.categoryId ? idString(parent.categoryId) : null,
            isFromSharedAccount: parent.isFromSharedAccount,
            paidByMemberId: parent.paidByMemberId ? idString(parent.paidByMemberId) : null,
            status: parent.status,
            type: parent.type,
            amountMinor: parent.amountMinor,
            bookDate: parent.bookDate instanceof Date && Number.isFinite(parent.bookDate.getTime()) ? parent.bookDate.toISOString() : (parent.bookDate ?? null),
            month: parent.month instanceof Date && Number.isFinite(parent.month.getTime()) ? parent.month.toISOString() : parent.month,
            provenance: {
                origin: parent.provenance?.origin,
                generatedFrom: assignmentInput(parent.provenance?.generatedFrom),
                currentAssignment: assignmentInput(parent.provenance?.currentAssignment)
            }
        });
        if (!parentContract.success) return blocked(recurrenceId, currentMonth, 'INVALID_STATE');
        const provenance = parent.provenance;
        const assignment = provenance?.currentAssignment;
        const assignmentMatches = !!assignment && String(assignment.recurrenceId) === String(recurrenceId) && assignment.occurrenceKey === currentMonth && String(assignment.sourceRevisionId) === String(occurrence.sourceRevisionId);
        if (!assignmentMatches) return blocked(recurrenceId, currentMonth, 'INVALID_STATE');
        if (occurrence.resolution === 'generated') {
            const origin = provenance?.generatedFrom;
            if (provenance?.origin !== 'generated' || !origin || String(origin.recurrenceId) !== String(recurrenceId) || origin.occurrenceKey !== currentMonth || String(origin.sourceRevisionId) !== String(occurrence.sourceRevisionId))
                return blocked(recurrenceId, currentMonth, 'INVALID_STATE');
        }
        if (provenance?.origin === 'generated' && provenance.generatedFrom) {
            const origin = provenance.generatedFrom;
            const originRoot = await RecurrenceRoot.findOne({ _id: origin.recurrenceId, accountId }).session(session).lean();
            const originRevision = await RecurrenceRevision.findOne({ _id: origin.sourceRevisionId, accountId, recurrenceId: origin.recurrenceId }).session(session).lean();
            if (!originRoot || !originRevision) return blocked(recurrenceId, currentMonth, 'INVALID_REFERENCE');
        }
        if (parent.categoryId && !(await Category.exists({ _id: parent.categoryId, accountId }).session(session))) return blocked(recurrenceId, currentMonth, 'INVALID_REFERENCE');
        if (parent.paidByMemberId) {
            const payer = await Member.exists({ _id: parent.paidByMemberId }).session(session);
            const payerInAccount = await Account.exists({ _id: accountId, 'members.memberId': parent.paidByMemberId }).session(session);
            if (!payer || !payerInAccount) return blocked(recurrenceId, currentMonth, 'INVALID_REFERENCE');
        }
        return { recurrenceId: idString(recurrenceId), occurrenceKey: currentMonth, result: 'existing' as const, transactionId: idString(parent._id) };
    }

    const assignedWithoutSlot = await Transaction.exists({
        accountId,
        parentTransactionId: null,
        'provenance.currentAssignment.recurrenceId': recurrenceId,
        'provenance.currentAssignment.occurrenceKey': currentMonth
    }).session(session);
    return assignedWithoutSlot ? blocked(recurrenceId, currentMonth, 'INVALID_STATE') : null;
}

function makeScope() {
    return createRecurrenceActivityScope(async ({ session, kind, id, accountId, attest }) => {
        const aid = new Types.ObjectId(accountId);
        if (kind === 'recurrence') {
            const row = await RecurrenceRoot.findOne({ _id: id, accountId: aid }).session(session).lean();
            return row ? attest({ kind, id, accountId: idString(row.accountId) }) : null;
        }
        if (kind === 'revision') {
            const row = await RecurrenceRevision.findOne({ _id: id, accountId: aid }).session(session).lean();
            return row ? attest({ kind, id, accountId: idString(row.accountId), recurrenceId: idString(row.recurrenceId) }) : null;
        }
        const row = await RecurrenceOccurrence.findOne({ _id: id, accountId: aid }).session(session).lean();
        return row ? attest({ kind, id, accountId: idString(row.accountId), recurrenceId: idString(row.recurrenceId), occurrenceKey: row.occurrenceKey, transactionId: row.parentTransactionId ? idString(row.parentTransactionId) : null }) : null;
    });
}

/** One stable CURRENT snapshot; each due template is its own atomic domain/event command. */
export async function ensureCurrentRecurrences(context: AuthorizedContext, rawBody: unknown = {}) {
    if (!isTrustedAccountContext(context)) throw new RecurrenceEnsureError(403, 'FORBIDDEN');
    if (!RecurrenceEnsureSchema.safeParse(rawBody).success) throw new RecurrenceEnsureError(422, 'INVALID_STATE');

    const accountId = new Types.ObjectId(context.account.accountId);
    const at = now();
    const calendar = await withAuthorizedSnapshot(context, accountId, async (session) => {
        const account = await Account.findById(accountId).session(session).lean();
        if (!account) throw new RecurrenceEnsureError(404, 'NOT_FOUND');
        try {
            return accountCalendar(account, at);
        } catch {
            throw new RecurrenceEnsureError(409, 'VERSION_STALE');
        }
    });
    const currentMonth = calendar.currentMonth;
    const roots = await RecurrenceRoot.find({ accountId, isActive: true }).sort({ _id: 1 }).lean();
    const outcomes = [];
    const scope = makeScope();
    const system = { accountId: context.account.accountId, system: createSystemActor('account_open', context.actor.userId) };
    // One identity per invocation, reused by every root and Mongo retry in this invocation.
    const batch = activityBatch(`d07:account-open:${accountId}:${currentMonth}:${randomUUID()}`);

    for (const root of roots) {
        const recurrenceId = root._id;
        try {
            const revision = await RecurrenceRevision.findOne({ _id: root.currentRevisionId, accountId, recurrenceId, discardedAt: null }).lean();
            if (!revision) {
                outcomes.push(blocked(recurrenceId, currentMonth, 'INVALID_REFERENCE'));
                continue;
            }
            if (!isDue(currentMonth, revision.config.startMonth, revision.config.intervalMonths)) continue;

            const existing = await withAuthorizedSnapshot(context, accountId, (session) => existingOutcome(accountId, recurrenceId, currentMonth, session));
            if (existing) {
                outcomes.push(existing);
                continue;
            }
            const config = revision.config;
            const category = await Category.findOne({ _id: config.categoryId, accountId }).lean();
            const payerId = config.source === 'private' && config.paidByMemberId ? new Types.ObjectId(String(config.paidByMemberId)) : null;
            const accountHasPayer = payerId && (await Account.exists({ _id: accountId, 'members.memberId': payerId }));
            const payer = payerId ? await Member.findOne({ _id: payerId }).lean() : null;
            if (!category || (config.source === 'private' && (!payerId || !accountHasPayer || !payer))) {
                outcomes.push(blocked(recurrenceId, currentMonth, 'INVALID_REFERENCE'));
                continue;
            }

            const occurrenceId = stableId(`${accountId}:${recurrenceId}:${currentMonth}:occurrence`);
            const transactionId = stableId(`${accountId}:${recurrenceId}:${currentMonth}:transaction`);
            const month = DateTime.fromISO(monthKeyToAnchorIso(currentMonth), { zone: 'utc' }).toJSDate();
            const intent = {
                code: 'occurrence.generated' as const,
                subject: { kind: 'occurrence' as const, id: occurrenceId.toHexString() },
                params: { recurrenceId: recurrenceId.toHexString(), revisionId: revision._id.toHexString(), occurrenceKey: currentMonth, transactionId: transactionId.toHexString() }
            };
            const command = activityCommand(`d07:ensure:${accountId}:${recurrenceId}:${currentMonth}:v1`, batch);
            let outcome: 'created' | 'existing' | 'skipped' | 'released' | null = null;
            let existingResult: Awaited<ReturnType<typeof existingOutcome>> = null;

            const activity = await commitRecurrenceActivity(system, command, [intent], scope, async (session) => {
                await assertCallerAuthority(context, accountId, session);
                const current = await existingOutcome(accountId, recurrenceId, currentMonth, session);
                if (current) {
                    existingResult = current;
                    outcome = current.result === 'blocked' ? null : current.result;
                    return false;
                }

                const accountInSession = await Account.findById(accountId).session(session).lean();
                if (!accountInSession) throw new RecurrenceEnsureError(404, 'NOT_FOUND');
                let sessionMonth: string;
                try {
                    sessionMonth = accountCalendar(accountInSession, at).currentMonth;
                } catch {
                    outcome = null;
                    return false;
                }
                const currentRoot = await RecurrenceRoot.findOne({ _id: recurrenceId, accountId, isActive: true, mutationVersion: root.mutationVersion, currentRevisionId: revision._id }).session(session).lean();
                const currentRevision = await RecurrenceRevision.findOne({ _id: revision._id, accountId, recurrenceId, discardedAt: null }).session(session).lean();
                const currentCategory = await Category.findOne({ _id: config.categoryId, accountId }).session(session).lean();
                const currentPayer = payerId ? await Member.findOne({ _id: payerId }).session(session).lean() : null;
                const payerStillInAccount = payerId && accountInSession.members.some((entry) => String(entry.memberId) === String(payerId));
                if (sessionMonth !== currentMonth || !currentRoot || !currentRevision) {
                    outcome = null;
                    return false;
                }
                if (!currentCategory || (config.source === 'private' && (!currentPayer || !payerStillInAccount))) {
                    outcome = null;
                    return false;
                }

                await lockActivityUser(context.actor.userId, session);
                await Transaction.create(
                    [
                        {
                            _id: transactionId,
                            accountId,
                            title: config.title,
                            categoryId: config.categoryId,
                            type: config.type,
                            amountMinor: config.expectedAmountMinor,
                            month,
                            bookDate: null,
                            status: 'pending',
                            isFromSharedAccount: config.source === 'shared',
                            paidByMemberId: payerId,
                            parentTransactionId: null,
                            provenance: {
                                origin: 'generated',
                                generatedFrom: { recurrenceId, occurrenceKey: currentMonth, sourceRevisionId: revision._id },
                                currentAssignment: { recurrenceId, occurrenceKey: currentMonth, sourceRevisionId: revision._id }
                            }
                        }
                    ],
                    { session }
                );
                await RecurrenceOccurrence.create(
                    [
                        {
                            _id: occurrenceId,
                            accountId,
                            recurrenceId,
                            occurrenceKey: currentMonth,
                            sourceRevisionId: revision._id,
                            resolution: 'generated',
                            parentTransactionId: transactionId
                        }
                    ],
                    { session }
                );

                const testFailure = process.env.NODE_ENV === 'test' ? process.env.TOBU_TEST_D07_FAILURE_MODE : undefined;
                if (testFailure === 'process-crash') process.exit(86);
                if (testFailure === 'throw') throw new Error('TEST_D07_ABORT_AFTER_DOMAIN_WRITE');
                outcome = 'created';
                return true;
            });

            if (activity.outcome === 'replayed') {
                const reconciled = await withAuthorizedSnapshot(context, accountId, (session) => existingOutcome(accountId, recurrenceId, currentMonth, session));
                outcomes.push(reconciled ?? blocked(recurrenceId, currentMonth, 'INVALID_STATE'));
            } else if (!outcome) {
                const reconciled = await withAuthorizedSnapshot(context, accountId, (session) => existingOutcome(accountId, recurrenceId, currentMonth, session));
                outcomes.push(reconciled ?? blocked(recurrenceId, currentMonth, 'VERSION_STALE'));
            } else if (outcome === 'created') {
                outcomes.push({ recurrenceId: idString(recurrenceId), occurrenceKey: currentMonth, result: 'created' as const, transactionId: transactionId.toHexString() });
            } else {
                outcomes.push(existingResult ?? blocked(recurrenceId, currentMonth, 'INVALID_STATE'));
            }
        } catch (error) {
            if (error instanceof RecurrenceEnsureError && (error.status === 401 || error.status === 404)) throw error;
            if (error instanceof RecurrenceEnsureError && error.status === 409) {
                outcomes.push(blocked(recurrenceId, currentMonth, 'VERSION_STALE'));
                continue;
            }
            if (error instanceof RecurrenceEnsureError && error.status === 503) {
                outcomes.push(failed(recurrenceId, currentMonth, 'MAINTENANCE'));
                continue;
            }
            if (error instanceof ActivityCommitUnknown) {
                await withAuthorizedSnapshot(context, accountId, async () => undefined);
                outcomes.push(failed(recurrenceId, currentMonth, 'COMMIT_UNKNOWN'));
                continue;
            }
            const reconciliation = await withAuthorizedSnapshot(context, accountId, async (session) => {
                const existing = await existingOutcome(accountId, recurrenceId, currentMonth, session);
                if (existing) return { existing, rootChanged: false };
                const currentRoot = await RecurrenceRoot.findOne({ _id: recurrenceId, accountId }).session(session).lean();
                const rootChanged = !currentRoot || !currentRoot.isActive || currentRoot.mutationVersion !== root.mutationVersion || idString(currentRoot.currentRevisionId) !== idString(root.currentRevisionId);
                return { existing: null, rootChanged };
            });
            if (reconciliation.existing) {
                outcomes.push(reconciliation.existing);
                continue;
            }
            if (reconciliation.rootChanged) {
                outcomes.push(blocked(recurrenceId, currentMonth, 'VERSION_STALE'));
                continue;
            }
            outcomes.push(failed(recurrenceId, currentMonth, 'ROOT_FAILED'));
        }
    }

    await withAuthorizedSnapshot(context, accountId, async () => undefined);
    return RecurrenceEnsureResultSchema.parse({ accountId: accountId.toHexString(), currentMonth, outcomes });
}
