import { Types, type ClientSession } from 'mongoose';
import { LinkedDeletePreviewSchema } from '@tobu/contracts/transactions';
import type { AuthorizedContext } from '../auth/account-context.js';
import Event from '../models/Event.js';
import RecurrenceOccurrence from '../models/RecurrenceOccurrence.js';
import RecurrenceRoot from '../models/RecurrenceRoot.js';
import Transaction from '../models/Transaction.js';
import { reject } from './activity-route.js';
import { activityCommand } from './activity-writer.js';
import { fingerprint } from './creation-proof.js';
import { InvalidRecurrenceDetailData, readCandidateTarget } from './recurrence-detail.js';

type Choice = 'release' | 'skip';

export function linkedDeleteIdentity(context: AuthorizedContext, id: string, proof: string, choice?: Choice): string {
    return `v22:transaction:delete:${context.account.accountId}:${context.actor.userId}:${id}:${proof}:${choice ?? ''}`;
}

export async function verifyLinkedDelete(context: AuthorizedContext, id: string, proof: string, choice: Choice | undefined, session: ClientSession) {
    const accountId = new Types.ObjectId(context.account.accountId);
    const { commandId } = activityCommand(linkedDeleteIdentity(context, id, proof, choice));
    const event = await Event.exists({
        accountId,
        commandId,
        code: 'transaction.deleted',
        'subject.kind': 'transaction',
        'subject.id': id,
        'actor.userId': context.actor.userId
    }).session(session);
    return LinkedDeletePreviewSchema.parse({ state: event ? 'deleted' : 'unconfirmed' });
}

export async function readLinkedDelete(context: AuthorizedContext, id: string, session: ClientSession) {
    const accountId = new Types.ObjectId(context.account.accountId);
    const parent = await Transaction.findOne({ _id: id, accountId }).session(session).lean();
    if (!parent) return reject(404, 'NOT_FOUND');
    const assignment = parent.provenance?.currentAssignment;
    if (parent.parentTransactionId || parent.provenance?.origin !== 'manual' || !assignment) return reject(422, 'OCCURRENCE_ACTION_REQUIRED');
    const rows = await readCandidateTarget(context, String(assignment.recurrenceId), assignment.occurrenceKey, session).catch((error: unknown) => {
        if (error instanceof InvalidRecurrenceDetailData) return reject(409, 'VERSION_STALE');
        throw error;
    });
    if (!rows || rows.occurrence?.resolution !== 'manualLinked' || rows.linkedParent?.id !== id) return reject(409, 'VERSION_STALE');
    const children = await Transaction.find({ parentTransactionId: parent._id }).select({ _id: 1, accountId: 1, mutationVersion: 1 }).sort({ _id: 1 }).session(session).lean();
    if (children.some((child) => String(child.accountId) !== String(accountId))) return reject(422, 'SPLIT_ACCOUNT_MISMATCH');
    const preview = LinkedDeletePreviewSchema.parse({
        state: 'ready',
        transactionId: id,
        title: parent.title,
        amountMinor: parent.amountMinor,
        bookDate: parent.bookDate?.toISOString() ?? null,
        childCount: children.length,
        occurrence: { recurrenceId: rows.target.recurrenceId, occurrenceKey: rows.target.occurrenceKey, title: rows.target.title },
        currency: rows.target.currency,
        isCurrent: rows.target.occurrenceKey === rows.currentMonth,
        proof: fingerprint([
            id,
            String(accountId),
            parent.mutationVersion ?? 0,
            String(rows.occurrence._id),
            rows.root.mutationVersion,
            String(rows.revision._id),
            rows.currentMonth,
            children.map((child) => [String(child._id), child.mutationVersion ?? 0])
        ])
    });
    if (preview.state !== 'ready') throw new Error('Invalid delete preview projection');
    return { parent, rows, occurrenceId: rows.occurrence._id, preview };
}

export async function deleteLinkedTransaction({ parent, rows, occurrenceId, preview }: Awaited<ReturnType<typeof readLinkedDelete>>, choice: Choice | undefined, session: ClientSession) {
    if (preview.isCurrent && !choice) return reject(422, 'CURRENT_CHOICE_REQUIRED');
    if (!preview.isCurrent && choice) return reject(409, 'VERSION_STALE');
    const accountId = rows.accountId;
    const root = await RecurrenceRoot.updateOne({ _id: rows.root._id, accountId, mutationVersion: rows.root.mutationVersion }, { $inc: { mutationVersion: 1 } }, { session });
    if (root.modifiedCount !== 1) return reject(409, 'VERSION_STALE');
    const slot = { _id: occurrenceId, accountId, resolution: 'manualLinked', parentTransactionId: parent._id };
    if (choice) {
        const updated = await RecurrenceOccurrence.updateOne(slot, { $set: { resolution: choice === 'release' ? 'intentionallyReleased' : 'skipped', parentTransactionId: null } }, { session });
        if (updated.modifiedCount !== 1) return reject(409, 'VERSION_STALE');
    } else if ((await RecurrenceOccurrence.deleteOne(slot, { session })).deletedCount !== 1) {
        return reject(409, 'VERSION_STALE');
    }
    if (
        (await Transaction.deleteMany({ parentTransactionId: parent._id, accountId }, { session })).deletedCount !== preview.childCount ||
        (await Transaction.deleteOne({ _id: parent._id, accountId, 'provenance.origin': 'manual' }, { session })).deletedCount !== 1
    )
        return reject(409, 'VERSION_STALE');
    return true;
}
