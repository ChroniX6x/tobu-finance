import { Types, type ClientSession } from 'mongoose';
import { MonthKeySchema } from '@tobu/contracts/calendar';
import { RecurrenceDeletePreviewSchema } from '@tobu/contracts/recurrence-mvp';
import type { AuthorizedContext } from '../auth/account-context.js';
import Event from '../models/Event.js';
import RecurrenceOccurrence from '../models/RecurrenceOccurrence.js';
import RecurrenceRevision from '../models/RecurrenceRevision.js';
import RecurrenceRoot from '../models/RecurrenceRoot.js';
import Transaction from '../models/Transaction.js';
import { reject } from './activity-route.js';
import { activityCommand } from './activity-writer.js';
import { fingerprint } from './creation-proof.js';
import type { OccurrenceRow, RevisionRow, RootRow } from './recurrence-detail.js';
import { generatedPendingEdits } from './recurrence-link.js';

export function recurrenceDeleteIdentity(context: AuthorizedContext, id: string, proof: string) {
    return `v23:recurrence:delete:${context.account.accountId}:${context.actor.userId}:${id}:${proof}`;
}

export async function verifyRecurrenceDelete(context: AuthorizedContext, id: string, proof: string, session: ClientSession) {
    const { commandId } = activityCommand(recurrenceDeleteIdentity(context, id, proof));
    const event = await Event.exists({
        accountId: new Types.ObjectId(context.account.accountId),
        commandId,
        code: 'recurrence.deleted',
        'subject.kind': 'recurrence',
        'subject.id': id,
        'actor.userId': context.actor.userId
    }).session(session);
    return { state: event ? 'deleted' : 'unconfirmed' } as const;
}

export async function readRecurrenceDelete(context: AuthorizedContext, id: string, session: ClientSession) {
    const accountId = new Types.ObjectId(context.account.accountId);
    const recurrenceId = new Types.ObjectId(id);
    const root = await RecurrenceRoot.findOne({ _id: recurrenceId, accountId }).session(session).lean<RootRow | null>();
    if (!root) return reject(404, 'NOT_FOUND');

    const revisions = await RecurrenceRevision.find({ recurrenceId }).sort({ _id: 1 }).session(session).lean<RevisionRow[]>();
    const ownRevisions = new Map(revisions.filter((row) => row.accountId.equals(accountId)).map((row) => [String(row._id), row]));
    const current = ownRevisions.get(String(root.currentRevisionId));
    if (!current || current.discardedAt) return reject(409, 'INVALID_STATE');
    const finance = await readRecurrenceFinance(context, root, revisions, session);
    const { pending, splits, occurrences, parents, children, editedPending, bookedCount, manualLinkedCount, protectedReferenceCount, skipCount } = finance;
    const preview = RecurrenceDeletePreviewSchema.parse({
        state: 'ready',
        recurrenceId: id,
        title: current.config.title,
        isActive: root.isActive,
        expectedVersion: root.mutationVersion,
        generatedPendingCount: pending.length,
        childCount: splits.length,
        editedPending,
        editedPendingIds: editedPending.map((row) => row.id),
        skipCount,
        bookedCount,
        manualLinkedCount,
        protectedReferenceCount,
        canDelete: bookedCount + manualLinkedCount + protectedReferenceCount === 0,
        proof: fingerprint([
            context.account.accountId,
            context.actor.userId,
            id,
            root.mutationVersion,
            root.isActive,
            String(root.currentRevisionId),
            current.config.title,
            revisions.map((row) => [String(row._id), row.discardedAt?.toISOString() ?? null]),
            occurrences.map((row) => [String(row._id), row.resolution, String(row.parentTransactionId)]),
            parents.map((row) => [String(row._id), row.mutationVersion ?? 0]),
            children.map((row) => [String(row._id), row.mutationVersion ?? 0]),
            bookedCount,
            manualLinkedCount,
            protectedReferenceCount
        ])
    });
    return { root, pending, splits, occurrences, revisions, preview };
}

export async function readRecurrenceFinance(context: AuthorizedContext, root: RootRow, revisions: RevisionRow[], session: ClientSession, revisionId?: Types.ObjectId) {
    const { accountId, _id: recurrenceId } = root;
    const id = String(recurrenceId);
    const ownRevisions = new Map(revisions.filter((row) => row.accountId.equals(accountId)).map((row) => [String(row._id), row]));
    let protectedReferenceCount = revisions.length - ownRevisions.size;
    const occurrences = await RecurrenceOccurrence.find({ recurrenceId, ...(revisionId ? { sourceRevisionId: revisionId } : {}) })
        .sort({ _id: 1 })
        .session(session)
        .lean<OccurrenceRow[]>();
    const byParent = new Map(occurrences.filter((row) => row.parentTransactionId).map((row) => [String(row.parentTransactionId), row]));
    const parents = await Transaction.find({
        $or: [
            revisionId ? { 'provenance.generatedFrom.sourceRevisionId': revisionId } : { 'provenance.generatedFrom.recurrenceId': recurrenceId },
            revisionId ? { 'provenance.currentAssignment.sourceRevisionId': revisionId } : { 'provenance.currentAssignment.recurrenceId': recurrenceId },
            ...(revisionId ? [] : [{ recurrenceId }]),
            { _id: { $in: [...byParent.keys()] } }
        ]
    })
        .sort({ _id: 1 })
        .session(session)
        .lean();
    const children = await Transaction.find({ parentTransactionId: { $in: parents.map((row) => row._id) } })
        .sort({ _id: 1 })
        .session(session)
        .lean();
    const revisionIds = revisions.map((row) => row._id);
    // Unknown or inconsistent inverse links are blockers even when the foreign row has no matching recurrenceId.
    protectedReferenceCount += await RecurrenceRoot.countDocuments({ _id: { $ne: recurrenceId }, currentRevisionId: { $in: revisionIds } }).session(session);
    protectedReferenceCount += await RecurrenceOccurrence.countDocuments({
        $or: [
            { recurrenceId: { $ne: recurrenceId }, sourceRevisionId: { $in: revisionIds } },
            { parentTransactionId: { $in: children.map((row) => row._id) }, ...(revisionId ? {} : { recurrenceId: { $ne: recurrenceId } }) }
        ]
    }).session(session);
    protectedReferenceCount += await Transaction.countDocuments({
        $or: [
            { 'provenance.generatedFrom.sourceRevisionId': { $in: revisionIds }, 'provenance.generatedFrom.recurrenceId': { $ne: recurrenceId } },
            { 'provenance.currentAssignment.sourceRevisionId': { $in: revisionIds }, 'provenance.currentAssignment.recurrenceId': { $ne: recurrenceId } }
        ]
    }).session(session);
    const nested = await Transaction.find({ parentTransactionId: { $in: children.map((row) => row._id) } }, { parentTransactionId: 1 })
        .session(session)
        .lean();
    const nestedParents = new Set(nested.map((row) => String(row.parentTransactionId)));
    const childrenByParent = new Map<string, typeof children>();
    for (const child of children) {
        const key = String(child.parentTransactionId);
        const group = childrenByParent.get(key);
        if (group) group.push(child);
        else childrenByParent.set(key, [child]);
    }
    const parentIds = new Set(parents.map((row) => String(row._id)));
    protectedReferenceCount += occurrences.filter(
        (row) =>
            !row.accountId.equals(accountId) ||
            !ownRevisions.has(String(row.sourceRevisionId)) ||
            (row.parentTransactionId ? !parentIds.has(String(row.parentTransactionId)) || !['generated', 'manualLinked'].includes(row.resolution) : !['skipped', 'intentionallyReleased'].includes(row.resolution))
    ).length;

    let bookedCount = 0;
    let manualLinkedCount = 0;
    const pending: typeof parents = [];
    const splits: typeof children = [];
    const editedPending: { id: string; title: string }[] = [];
    for (const parent of parents) {
        const parentId = String(parent._id);
        const occurrence = byParent.get(parentId);
        const revision = ownRevisions.get(String(occurrence?.sourceRevisionId));
        const related = parent.provenance;
        const relatedChildren = childrenByParent.get(parentId) ?? [];
        if (String(parent.accountId) !== context.account.accountId || parent.parentTransactionId || parent.recurrenceId) {
            protectedReferenceCount++;
        } else if (parent.status === 'booked') {
            bookedCount++;
        } else if (occurrence?.resolution === 'manualLinked' || related?.origin === 'manual') {
            manualLinkedCount++;
        } else if (
            parent.status === 'pending' &&
            occurrence?.accountId.equals(accountId) &&
            occurrence.resolution === 'generated' &&
            revision &&
            related?.origin === 'generated' &&
            [related.generatedFrom, related.currentAssignment].every((ref) => ref?.occurrenceKey === occurrence.occurrenceKey && String(ref.recurrenceId) === id && String(ref.sourceRevisionId) === String(revision._id)) &&
            relatedChildren.every((child) => String(child.accountId) === context.account.accountId && child.status === 'pending' && !child.provenance && !child.recurrenceId && !nestedParents.has(String(child._id)))
        ) {
            pending.push(parent);
            splits.push(...relatedChildren);
            if (generatedPendingEdits(parent, revision.config, MonthKeySchema.parse(occurrence.occurrenceKey), relatedChildren.length).length) {
                editedPending.push({ id: parentId, title: parent.title });
            }
        } else {
            protectedReferenceCount++;
        }
    }

    const skipCount = occurrences.filter((row) => row.accountId.equals(accountId) && row.resolution === 'skipped').length;
    return { pending, splits, parents, children, occurrences, editedPending, bookedCount, manualLinkedCount, protectedReferenceCount, skipCount };
}

export async function deleteRecurrence(state: Awaited<ReturnType<typeof readRecurrenceDelete>>, session: ClientSession) {
    const { root, pending, splits, occurrences, revisions, preview } = state;
    const accountId = root.accountId;
    // The snapshot includes every deleted document. MongoDB aborts if another writer changed one since this read.
    // The Activity writer also updates the account document shared by Ensure and the other account writers.
    if (
        (await RecurrenceRoot.deleteOne({ _id: root._id, accountId, mutationVersion: preview.expectedVersion }, { session })).deletedCount !== 1 ||
        (await Transaction.deleteMany({ _id: { $in: [...pending, ...splits].map((row) => row._id) }, accountId, status: 'pending' }, { session })).deletedCount !== pending.length + splits.length ||
        (await RecurrenceOccurrence.deleteMany({ _id: { $in: occurrences.map((row) => row._id) }, accountId, recurrenceId: root._id }, { session })).deletedCount !== occurrences.length ||
        (await RecurrenceRevision.deleteMany({ _id: { $in: revisions.map((row) => row._id) }, accountId, recurrenceId: root._id }, { session })).deletedCount !== revisions.length
    )
        return reject(409, 'VERSION_STALE');
    return true;
}
