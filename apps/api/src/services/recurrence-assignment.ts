import { createHash } from 'node:crypto';
import { Types, type ClientSession } from 'mongoose';
import { ActivityWriteEventSchema } from '@tobu/contracts/activity';
import type { MonthKey } from '@tobu/contracts/calendar';
import { isRecurrenceDue, RecurrenceAssignmentPreviewSchema, RecurrenceMutationResultSchema, RecurrenceReassignSchema, RecurrenceUnlinkSchema } from '@tobu/contracts/recurrence-mvp';
import type { AuthorizedContext } from '../auth/account-context.js';
import { now } from '../lib/clock.js';
import Category from '../models/Category.js';
import Event from '../models/Event.js';
import Member from '../models/Member.js';
import RecurrenceOccurrence from '../models/RecurrenceOccurrence.js';
import RecurrenceRevision from '../models/RecurrenceRevision.js';
import RecurrenceRoot from '../models/RecurrenceRoot.js';
import Transaction from '../models/Transaction.js';
import { activityBatch, activityCommand } from './activity-writer.js';
import { changedRecurrenceActivityTarget, commitRecurrenceActivity, reconcileRecurrenceActivity, type RecurrenceActivityIntent } from './recurrence-activity.js';
import { readCandidateTarget, readOccurrenceResult } from './recurrence-detail.js';
import { createGeneratedRecurrenceParent } from './recurrence-generated-parent.js';
import { assertRecurrenceMutationAuthority, recurrenceMutationScope, RecurrenceLifecycleError as AssignmentError } from './recurrence-lifecycle.js';
import { readReplaceablePending } from './recurrence-link.js';

type Slot = { recurrenceId: string; occurrenceKey: MonthKey };
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const stableId = (...value: unknown[]) => new Types.ObjectId(digest(value).slice(0, 24));
const stale = () => new AssignmentError(409, 'VERSION_STALE');
const snapshot = { readConcern: { level: 'snapshot' }, readPreference: 'primary' } as const;

async function loadAssignment(context: AuthorizedContext, source: Slot, destination: Slot | null, session: ClientSession) {
    const at = now();
    const from = await readCandidateTarget(context, source.recurrenceId, source.occurrenceKey, session, at);
    if (!from) throw new AssignmentError(404, 'NOT_FOUND');
    const parent = from.linkedParent;
    if (!from.occurrence || !parent || (parent.provenance.origin === 'generated' && parent.status !== 'booked')) throw stale();
    const current = source.occurrenceKey === from.currentMonth;
    const configured = current && from.root.isActive ? await RecurrenceRevision.findOne({ _id: from.root.currentRevisionId, accountId: from.accountId, recurrenceId: from.root._id, discardedAt: null }).session(session).lean() : null;
    const payerId = from.revision.config.paidByMemberId ?? null;
    const canGenerate = Boolean(
        configured &&
            isRecurrenceDue(source.occurrenceKey, configured.config.startMonth as MonthKey, configured.config.intervalMonths) &&
            (await Category.exists({ _id: from.revision.config.categoryId, accountId: from.accountId }).session(session)) &&
            (from.revision.config.source === 'shared' || (payerId && from.memberIds.some((memberId) => String(memberId) === String(payerId)) && (await Member.exists({ _id: payerId }).session(session))))
    );

    if (destination?.recurrenceId === source.recurrenceId && destination.occurrenceKey === source.occurrenceKey) throw stale();
    const to = destination ? await readCandidateTarget(context, destination.recurrenceId, destination.occurrenceKey, session, at) : null;
    if (destination && !to) throw new AssignmentError(404, 'NOT_FOUND');
    if (to && to.target.state !== 'open' && to.target.state !== 'generatedPending') throw stale();
    const { pending, childVersions } = to ? await readReplaceablePending(to, session) : { pending: null, childVersions: [] };
    const describe = (rows: typeof from) => ({
        recurrenceId: rows.target.recurrenceId,
        occurrenceKey: rows.target.occurrenceKey,
        title: rows.target.title,
        expectedVersion: rows.root.mutationVersion
    });
    const preview = RecurrenceAssignmentPreviewSchema.parse({
        source: describe(from),
        target: to ? describe(to) : null,
        parent,
        currency: from.target.currency,
        current,
        canGenerate,
        pending,
        proof: digest([
            String(from.accountId),
            source,
            from.currentMonth,
            from.root.mutationVersion,
            from.occurrence._id,
            from.revision._id,
            parent.id,
            parent.mutationVersion,
            destination && [destination.recurrenceId, destination.occurrenceKey],
            to?.occurrence?._id,
            to?.root.mutationVersion,
            to?.revision._id,
            to?.target.pending?.id,
            to?.target.pending?.mutationVersion,
            childVersions,
            canGenerate
        ])
    });
    return { from, to, parent, preview };
}

export async function previewAssignment(context: AuthorizedContext, source: Slot, destination: Slot | null) {
    return Transaction.db.transaction(async (session) => (await loadAssignment(context, source, destination, session)).preview, snapshot);
}

export async function correctAssignment(context: AuthorizedContext, source: Slot, action: 'unlink' | 'reassign', raw: unknown) {
    const input = action === 'unlink' ? RecurrenceUnlinkSchema.transform((request) => ({ ...request, target: null, confirmPendingRemoval: false })).safeParse(raw) : RecurrenceReassignSchema.safeParse(raw);
    if (!input.success) throw new AssignmentError(422, 'INVALID_STATE');
    const request = input.data;
    const destination = request.target;
    const accountId = new Types.ObjectId(context.account.accountId);
    const sourceFilter = { accountId, recurrenceId: new Types.ObjectId(source.recurrenceId), occurrenceKey: source.occurrenceKey };
    const targetFilter = destination ? { accountId, recurrenceId: new Types.ObjectId(destination.recurrenceId), occurrenceKey: destination.occurrenceKey } : null;
    const identity = `v21:${accountId}:${context.actor.userId}:${request.commandId}`;
    const command = activityCommand(identity, activityBatch(`${identity}:${digest([source, action, request])}`));
    const scope = recurrenceMutationScope();
    const resultingSlot = destination ?? source;
    const readback = async (session: ClientSession, changed: boolean) => {
        const result = await readOccurrenceResult(context, resultingSlot.recurrenceId, resultingSlot.occurrenceKey, session);
        if (!result) throw new AssignmentError(503, 'COMMIT_UNKNOWN');
        return RecurrenceMutationResultSchema.parse({ recurrence: result.recurrence, occurrence: changed ? result.occurrence : null, changed });
    };
    const readCommitted = () =>
        Transaction.db.transaction(async (session) => {
            await assertRecurrenceMutationAuthority(context, accountId, session);
            return readback(session, false);
        }, snapshot);
    const replay = async () => {
        const rows = await Event.find({ accountId, commandId: command.commandId }).readConcern('majority').lean();
        if (!rows.length) return null;
        const intents: RecurrenceActivityIntent[] = [];
        for (const row of rows) {
            const event = ActivityWriteEventSchema.parse(
                Object.fromEntries(
                    Object.entries(row)
                        .filter(([key]) => !['_id', 'createdAt', 'updatedAt', '__v'].includes(key))
                        .map(([key, value]) => [key, key === 'accountId' ? String(accountId) : value])
                )
            );
            if (event.code !== 'occurrence.unlinked' && event.code !== 'occurrence.reassigned' && event.code !== 'occurrence.generated') throw stale();
            const { code, subject, params } = event;
            intents.push({ code, subject, params } as RecurrenceActivityIntent);
        }
        intents.sort((a, b) => Number(a.code === 'occurrence.generated') - Number(b.code === 'occurrence.generated'));
        if (intents[0]?.code !== (destination ? 'occurrence.reassigned' : 'occurrence.unlinked') || !(await reconcileRecurrenceActivity(context, command, intents, scope))) throw stale();
        return readCommitted();
    };

    const prior = await replay();
    if (prior) return prior;
    const old = await RecurrenceOccurrence.findOne(sourceFilter).lean();
    if (!old?.parentTransactionId) {
        const committed = await replay();
        if (committed) return committed;
        throw stale();
    }
    const oldId = String(old._id);
    const transactionId = String(old.parentTransactionId);
    const targetId = targetFilter ? ((await RecurrenceOccurrence.findOne(targetFilter, { _id: 1 }).lean())?._id ?? stableId(identity, 'destination')) : null;
    const generatedId = stableId(identity, 'replacement');
    const intents: RecurrenceActivityIntent[] =
        destination && targetId
            ? [
                  {
                      code: 'occurrence.reassigned',
                      subject: { kind: 'occurrence', id: String(targetId) },
                      params: {
                          recurrenceId: destination.recurrenceId,
                          occurrenceKey: destination.occurrenceKey,
                          transactionId,
                          previousRecurrenceId: source.recurrenceId,
                          previousOccurrenceKey: source.occurrenceKey,
                          previousOccurrenceId: oldId
                      }
                  }
              ]
            : [{ code: 'occurrence.unlinked', subject: { kind: 'occurrence', id: oldId }, params: { ...source, transactionId, ...(request.currentChoice ? { choice: request.currentChoice } : {}) } }];
    if (request.currentChoice === 'generate') {
        intents.push({ code: 'occurrence.generated', subject: { kind: 'occurrence', id: oldId }, params: { ...source, revisionId: String(old.sourceRevisionId), transactionId: String(generatedId) } });
    }

    let response: Awaited<ReturnType<typeof readback>> | undefined;
    try {
        const outcome = await commitRecurrenceActivity(context, command, intents, scope, async (session) => {
            await assertRecurrenceMutationAuthority(context, accountId, session);
            const { from, to, parent, preview } = await loadAssignment(context, source, destination, session);
            if (
                request.proof !== preview.proof ||
                request.expectedVersion !== preview.source.expectedVersion ||
                destination?.expectedVersion !== preview.target?.expectedVersion ||
                String(from.occurrence?._id) !== oldId ||
                parent.id !== transactionId ||
                (to?.occurrence && String(to.occurrence._id) !== String(targetId))
            )
                throw stale();
            const choice = request.currentChoice;
            if (preview.current && !choice) throw new AssignmentError(422, 'CURRENT_CHOICE_REQUIRED');
            if (!preview.current && choice) throw stale();
            if (choice === 'generate' && !preview.canGenerate) throw new AssignmentError(422, 'INVALID_STATE');
            if (Boolean(preview.pending) !== request.confirmPendingRemoval) throw new AssignmentError(422, 'INVALID_STATE');

            const versions = new Map([[source.recurrenceId, request.expectedVersion]]);
            if (destination) versions.set(destination.recurrenceId, destination.expectedVersion);
            for (const [id, mutationVersion] of [...versions].sort(([a], [b]) => a.localeCompare(b))) {
                if ((await RecurrenceRoot.updateOne({ _id: id, accountId, mutationVersion }, { $inc: { mutationVersion: 1 } }, { session })).modifiedCount !== 1) throw stale();
            }
            if (preview.pending) {
                if ((await Transaction.deleteOne({ _id: preview.pending.id, accountId, parentTransactionId: null, status: 'pending' }, { session })).deletedCount !== 1) throw stale();
                await Transaction.deleteMany({ parentTransactionId: preview.pending.id, accountId }, { session });
            }
            const assignment = to && destination ? { recurrenceId: to.root._id, occurrenceKey: destination.occurrenceKey, sourceRevisionId: to.revision._id } : null;
            if (
                (
                    await Transaction.updateOne(
                        { _id: parent.id, accountId, parentTransactionId: null, 'provenance.currentAssignment.recurrenceId': sourceFilter.recurrenceId, 'provenance.currentAssignment.occurrenceKey': source.occurrenceKey },
                        { $set: { 'provenance.currentAssignment': assignment }, $inc: { mutationVersion: 1 } },
                        { session, timestamps: false }
                    )
                ).modifiedCount !== 1
            )
                throw stale();
            if (choice) {
                if (choice === 'generate') {
                    await createGeneratedRecurrenceParent(session, {
                        transactionId: generatedId,
                        accountId,
                        recurrenceId: from.root._id,
                        occurrenceKey: source.occurrenceKey,
                        sourceRevisionId: from.revision._id,
                        config: { ...from.revision.config, categoryId: String(from.revision.config.categoryId) },
                        payerId: from.revision.config.source === 'private' ? (from.revision.config.paidByMemberId ?? null) : null
                    });
                }
                await RecurrenceOccurrence.updateOne(
                    { ...sourceFilter, _id: old._id },
                    {
                        $set: {
                            resolution: choice === 'generate' ? 'generated' : 'intentionallyReleased',
                            parentTransactionId: choice === 'generate' ? generatedId : null
                        }
                    },
                    { session }
                );
            } else {
                await RecurrenceOccurrence.deleteOne({ ...sourceFilter, _id: old._id }, { session });
            }
            if (assignment && targetFilter && targetId && to) {
                const next = { resolution: 'manualLinked' as const, parentTransactionId: old.parentTransactionId };
                if (to.occurrence) await RecurrenceOccurrence.updateOne({ ...targetFilter, _id: targetId }, { $set: next }, { session });
                else await RecurrenceOccurrence.create([{ ...targetFilter, _id: targetId, sourceRevisionId: assignment.sourceRevisionId, ...next }], { session });
            }
            response = await readback(session, true);
            return true;
        });
        return outcome.outcome === 'applied' && response ? response : readCommitted();
    } catch (error) {
        const status = await changedRecurrenceActivityTarget(error, accountId, [{ recurrenceId: source.recurrenceId, expectedVersion: request.expectedVersion }, ...(destination ? [destination] : [])]);
        if (status) {
            const committed = await replay();
            if (committed) return committed;
            throw status === 404 ? new AssignmentError(404, 'NOT_FOUND') : stale();
        }
        if ((error instanceof AssignmentError && [404, 409].includes(error.status)) || (error instanceof Error && 'code' in error && error.code === 11000)) {
            const committed = await replay();
            if (committed) return committed;
            if (!(error instanceof AssignmentError)) throw stale();
        }
        throw error;
    }
}
