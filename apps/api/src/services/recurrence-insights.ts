import type { Request } from 'express';
import { monthKeyOfUtcDate, monthKeyToAnchor, type MonthKey } from '@tobu/contracts/calendar';
import { RecurrenceBookingLinkSchema, type RecurrenceBookingLink, type RecurrenceAttention } from '@tobu/contracts/views';
import { Types, type ClientSession } from 'mongoose';
import { ZodError } from 'zod';
import { resolveAccountContext } from '../auth/account-context.js';
import Category from '../models/Category.js';
import RecurrenceOccurrence from '../models/RecurrenceOccurrence.js';
import RecurrenceRevision from '../models/RecurrenceRevision.js';
import RecurrenceRoot from '../models/RecurrenceRoot.js';
import Transaction from '../models/Transaction.js';
import { InvalidRecurrenceDetailData, parentFor, type OccurrenceRow, type ParentRow, type RevisionRow, type RootRow } from './recurrence-detail.js';

export async function readRecurrenceDestinations(accountId: Types.ObjectId, rootIds: Array<Types.ObjectId | string>, session: ClientSession) {
    const roots = await RecurrenceRoot.find({ accountId, _id: { $in: rootIds } })
        .session(session)
        .lean<RootRow[]>();
    const revisions = await RecurrenceRevision.find({ accountId, _id: { $in: roots.map((root) => root.currentRevisionId) }, discardedAt: null })
        .session(session)
        .lean<RevisionRow[]>();
    const categories = await Category.find({ accountId, _id: { $in: revisions.map((revision) => revision.config.categoryId) } }, { _id: 1 })
        .session(session)
        .lean();
    const byRevision = new Map(revisions.map((revision) => [String(revision._id), revision]));
    const categoryIds = new Set(categories.map((category) => String(category._id)));
    const titles = new Map<string, string>();
    for (const root of roots) {
        const key = String(root._id);
        const current = byRevision.get(String(root.currentRevisionId));
        if (current && String(current.recurrenceId) === key && categoryIds.has(String(current.config.categoryId))) titles.set(key, current.config.title);
    }
    return { live: new Set(roots.map((root) => String(root._id))), titles };
}

export function isValidOccurrenceLink(slot: OccurrenceRow, parent: ParentRow | undefined) {
    try {
        parentFor(slot, parent);
        return true;
    } catch (error) {
        if (error instanceof InvalidRecurrenceDetailData || error instanceof ZodError) return false;
        throw error;
    }
}

/** Match real financial parents and both sides of the occurrence assignment in one authorized snapshot. */
export function readRecurrenceBookings(req: Request, id: string, selection: { month?: MonthKey; parentIds?: Types.ObjectId[]; historicalRootIds?: string[] } = {}) {
    return Transaction.db.transaction(
        async (session) => {
            if (!(await resolveAccountContext(req, id, session))) return null;
            const accountId = new Types.ObjectId(id);
            const transactions = await Transaction.find({
                accountId,
                parentTransactionId: null,
                'provenance.currentAssignment.recurrenceId': { $type: 'objectId' },
                ...(selection.month ? { month: monthKeyToAnchor(selection.month) } : {}),
                ...(selection.parentIds ? { _id: { $in: selection.parentIds } } : {}),
                status: selection.month || selection.parentIds ? { $in: ['booked', 'pending'] } : 'pending'
            })
                .sort({ month: 1, _id: 1 })
                .session(session)
                .lean<ParentRow[]>();
            const historicalRootIds = selection.historicalRootIds ?? [];
            if (!transactions.length && !historicalRootIds.length) return { links: [], titles: new Map<string, string>(), live: new Set<string>() };
            const slots = transactions.length
                ? await RecurrenceOccurrence.find({ accountId, parentTransactionId: { $in: transactions.map((row) => row._id) } })
                      .session(session)
                      .lean<OccurrenceRow[]>()
                : [];
            const { titles, live } = await readRecurrenceDestinations(accountId, [...new Set([...slots.map((row) => String(row.recurrenceId)), ...historicalRootIds])], session);
            const revisions = await RecurrenceRevision.find({ accountId, _id: { $in: slots.map((row) => row.sourceRevisionId) } })
                .session(session)
                .lean<RevisionRow[]>();
            const byParent = new Map(slots.map((slot) => [String(slot.parentTransactionId), slot]));
            const byRevision = new Map(revisions.map((revision) => [String(revision._id), revision]));
            const links: RecurrenceBookingLink[] = [];
            for (const transaction of transactions) {
                const slot = byParent.get(String(transaction._id));
                if (!slot || !['generated', 'manualLinked'].includes(slot.resolution) || !isValidOccurrenceLink(slot, transaction)) continue;
                const recurrenceId = String(slot.recurrenceId);
                const source = byRevision.get(String(slot.sourceRevisionId));
                if (!source || !titles.has(recurrenceId) || String(source.recurrenceId) !== recurrenceId) continue;
                const parsed = RecurrenceBookingLinkSchema.safeParse({
                    recurrenceId,
                    transactionId: String(transaction._id),
                    title: transaction.title,
                    occurrenceKey: slot.occurrenceKey,
                    financialMonth: monthKeyOfUtcDate(transaction.month),
                    status: transaction.status
                });
                if (parsed.success) links.push(parsed.data);
            }
            return { links, titles, live };
        },
        { readConcern: { level: 'snapshot' }, readPreference: 'primary' }
    );
}

export function groupRecurrenceAttention(bookings: RecurrenceBookingLink[], titles: ReadonlyMap<string, string>, current: MonthKey) {
    const groups = new Map<string, RecurrenceAttention>();
    for (const booking of bookings) {
        if (booking.status !== 'pending' || booking.occurrenceKey >= current) continue;
        const group = groups.get(booking.recurrenceId);
        if (group) group.bookings.push(booking);
        else groups.set(booking.recurrenceId, { recurrenceId: booking.recurrenceId, title: titles.get(booking.recurrenceId) ?? booking.title, bookings: [booking] });
    }
    return [...groups.values()];
}
