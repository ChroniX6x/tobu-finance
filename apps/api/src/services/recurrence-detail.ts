import { DateTime } from 'luxon';
import { Types } from 'mongoose';
import { monthKeyFromAnchor, monthKeyToAnchorIso, type MonthKey } from '@tobu/contracts/calendar';
import {
    RecurrenceConfigSchema,
    RecurrenceDetailSchema,
    RecurrenceHistoryQuerySchema,
    RecurrenceHistorySchema,
    RecurrenceOccurrenceSchema,
    RecurrencePageQuerySchema,
    RecurrenceParentSchema,
    RecurrencePreviewSchema,
    RecurrenceRevisionSchema,
    RecurrenceRevisionsSchema,
    RecurrenceRootSchema
} from '@tobu/contracts/recurrence-mvp';
import type { AuthorizedContext } from '../auth/account-context.js';
import Account from '../models/Account.js';
import Category from '../models/Category.js';
import RecurrenceOccurrence from '../models/RecurrenceOccurrence.js';
import RecurrenceRevision from '../models/RecurrenceRevision.js';
import RecurrenceRoot from '../models/RecurrenceRoot.js';
import Transaction from '../models/Transaction.js';
import { now } from '../lib/clock.js';
import { accountCalendar } from './account-time-zone-policy.js';
import { recurrenceActivityCounts, nextDue } from './recurrence-list.js';
import { listUpcoming } from './recurrence-schedule.js';

type Assignment = { recurrenceId: Types.ObjectId; occurrenceKey: string; sourceRevisionId: Types.ObjectId };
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
type OccurrenceRow = {
    _id: Types.ObjectId;
    accountId: Types.ObjectId;
    recurrenceId: Types.ObjectId;
    occurrenceKey: string;
    sourceRevisionId: Types.ObjectId;
    resolution: 'generated' | 'manualLinked' | 'skipped' | 'intentionallyReleased';
    parentTransactionId: Types.ObjectId | null;
};
type ParentRow = {
    _id: Types.ObjectId;
    accountId: Types.ObjectId;
    title: string;
    categoryId: Types.ObjectId | null;
    status: 'pending' | 'booked';
    type: 'income' | 'expense';
    amountMinor: number;
    bookDate: Date | null;
    month: Date;
    isFromSharedAccount: boolean;
    paidByMemberId: Types.ObjectId | null;
    mutationVersion?: number;
    provenance?: {
        origin: 'manual' | 'generated';
        generatedFrom: Assignment | null;
        currentAssignment: Assignment | null;
    };
};

const id = (value: Types.ObjectId | string) => String(value).toLowerCase();
const slotKey = (occurrenceKey: string) => occurrenceKey;

export class InvalidRecurrenceDetailCursor extends Error {
    constructor() {
        super('INVALID_CURSOR');
    }
}

export class InvalidRecurrenceDetailData extends Error {
    constructor() {
        super('INVALID_RECURRENCE_DATA');
    }
}

function pageCursor(accountId: string, recurrenceId: string, kind: 'history' | 'revisions', offset: number): string {
    return Buffer.from(`${accountId}:${recurrenceId}:${kind}:${offset}`).toString('base64url');
}

function previousPageCursor(accountId: string, recurrenceId: string, kind: 'history' | 'revisions', offset: number, limit: number): string | null {
    const previousOffset = Math.max(0, offset - limit);
    return offset > 0 && previousOffset > 0 ? pageCursor(accountId, recurrenceId, kind, previousOffset) : null;
}

function cursorOffset(cursor: string | null | undefined, accountId: string, recurrenceId: string, kind: 'history' | 'revisions'): number {
    if (cursor == null) return 0;
    try {
        const decoded = Buffer.from(cursor, 'base64url').toString('utf8');
        const [cursorAccount, cursorRecurrence, cursorKind, offsetText, extra] = decoded.split(':');
        if (extra !== undefined || cursorAccount !== accountId || cursorRecurrence !== recurrenceId || cursorKind !== kind || !/^(0|[1-9]\d*)$/.test(offsetText ?? '')) throw new InvalidRecurrenceDetailCursor();
        const offset = Number(offsetText);
        if (!Number.isSafeInteger(offset)) throw new InvalidRecurrenceDetailCursor();
        return offset;
    } catch (error) {
        if (error instanceof InvalidRecurrenceDetailCursor) throw error;
        throw new InvalidRecurrenceDetailCursor();
    }
}

function nextMonth(month: MonthKey): MonthKey | null {
    const value = DateTime.fromISO(monthKeyToAnchorIso(month), { zone: 'utc' }).plus({ months: 1 });
    if (!value.isValid || value.year > 9999) return null;
    return monthKeyFromAnchor(value.toJSDate());
}

function sameAssignment(left: Assignment | null | undefined, right: OccurrenceRow): boolean {
    return !!left && id(left.recurrenceId) === id(right.recurrenceId) && left.occurrenceKey === right.occurrenceKey && id(left.sourceRevisionId) === id(right.sourceRevisionId);
}

function parentFor(occurrence: OccurrenceRow, parent: ParentRow | undefined) {
    const requiresParent = occurrence.resolution === 'generated' || occurrence.resolution === 'manualLinked';
    if (!requiresParent) {
        if (occurrence.parentTransactionId !== null) throw new InvalidRecurrenceDetailData();
        return null;
    }
    const provenance = parent?.provenance;
    if (!parent || !occurrence.parentTransactionId || id(parent._id) !== id(occurrence.parentTransactionId) || id(parent.accountId) !== id(occurrence.accountId) || !provenance) throw new InvalidRecurrenceDetailData();
    if (!sameAssignment(provenance.currentAssignment, occurrence)) throw new InvalidRecurrenceDetailData();
    if (occurrence.resolution === 'generated' && (provenance.origin !== 'generated' || !sameAssignment(provenance.generatedFrom, occurrence))) throw new InvalidRecurrenceDetailData();
    if (occurrence.resolution === 'manualLinked' && provenance.currentAssignment == null) throw new InvalidRecurrenceDetailData();
    return RecurrenceParentSchema.parse({
        id: id(parent._id),
        accountId: id(parent.accountId),
        title: parent.title,
        categoryId: parent.categoryId ? id(parent.categoryId) : null,
        status: parent.status,
        type: parent.type,
        amountMinor: parent.amountMinor,
        bookDate: parent.bookDate?.toISOString() ?? null,
        month: parent.month.toISOString(),
        mutationVersion: parent.mutationVersion ?? 0,
        isFromSharedAccount: parent.isFromSharedAccount,
        paidByMemberId: parent.paidByMemberId ? id(parent.paidByMemberId) : null,
        provenance: {
            origin: provenance.origin,
            generatedFrom: provenance.generatedFrom
                ? {
                      recurrenceId: id(provenance.generatedFrom.recurrenceId),
                      occurrenceKey: provenance.generatedFrom.occurrenceKey,
                      sourceRevisionId: id(provenance.generatedFrom.sourceRevisionId)
                  }
                : null,
            currentAssignment: provenance.currentAssignment
                ? {
                      recurrenceId: id(provenance.currentAssignment.recurrenceId),
                      occurrenceKey: provenance.currentAssignment.occurrenceKey,
                      sourceRevisionId: id(provenance.currentAssignment.sourceRevisionId)
                  }
                : null
        }
    });
}

function projectOccurrence(occurrence: OccurrenceRow, parents: ReadonlyMap<string, ParentRow>) {
    return RecurrenceOccurrenceSchema.parse({
        id: id(occurrence._id),
        accountId: id(occurrence.accountId),
        recurrenceId: id(occurrence.recurrenceId),
        occurrenceKey: occurrence.occurrenceKey,
        sourceRevisionId: id(occurrence.sourceRevisionId),
        resolution: occurrence.resolution,
        parent: parentFor(occurrence, occurrence.parentTransactionId ? parents.get(id(occurrence.parentTransactionId)) : undefined)
    });
}

export function buildUpcoming(config: ReturnType<typeof RecurrenceConfigSchema.parse>, occurrences: readonly OccurrenceRow[], currentMonth: MonthKey) {
    const occurrenceByMonth = new Map(occurrences.map((occurrence) => [slotKey(occurrence.occurrenceKey), occurrence]));
    const result: ReturnType<typeof RecurrencePreviewSchema.parse>[] = [];
    let fromMonth: MonthKey | null = currentMonth;
    let examined = 0;
    while (result.length < 3 && fromMonth !== null && examined <= occurrences.length + 3) {
        const candidates = listUpcoming({ startMonth: config.startMonth, intervalMonths: config.intervalMonths, dayOfMonth: config.dayOfMonth }, fromMonth, 4);
        if (candidates.length === 0) break;
        for (const candidate of candidates) {
            examined++;
            const persisted = occurrenceByMonth.get(candidate.occurrenceKey);
            if (persisted && persisted.resolution !== 'skipped') continue;
            result.push(
                RecurrencePreviewSchema.parse({
                    ...candidate,
                    expectedAmountMinor: config.expectedAmountMinor,
                    state: persisted ? 'skipped' : 'planned'
                })
            );
            if (result.length === 3) break;
        }
        fromMonth = nextMonth(candidates[candidates.length - 1]!.occurrenceKey);
    }
    return result;
}

async function readRows(context: AuthorizedContext, recurrenceId: string) {
    if (!Types.ObjectId.isValid(recurrenceId)) return null;
    const accountId = new Types.ObjectId(context.account.accountId);
    const root = await RecurrenceRoot.findOne({ _id: recurrenceId, accountId }).lean<RootRow | null>();
    if (!root) return null;
    const revision = await RecurrenceRevision.findOne({ _id: root.currentRevisionId, accountId, recurrenceId: root._id, discardedAt: null }).lean<RevisionRow | null>();
    if (!revision) throw new InvalidRecurrenceDetailData();
    const category = await Category.findOne({ _id: revision.config.categoryId, accountId }, { _id: 1 }).lean();
    if (!category) throw new InvalidRecurrenceDetailData();
    const account = await Account.findById(accountId).lean();
    if (!account) return null;
    const occurrences = await RecurrenceOccurrence.find({ accountId, recurrenceId: root._id }).sort({ occurrenceKey: -1, _id: -1 }).lean<OccurrenceRow[]>();
    const sourceRevisionIds = [...new Set(occurrences.map((occurrence) => id(occurrence.sourceRevisionId)))].map((value) => new Types.ObjectId(value));
    const sourceRevisions = await RecurrenceRevision.find({ _id: { $in: sourceRevisionIds }, accountId, recurrenceId: root._id }, { _id: 1 }).lean<{ _id: Types.ObjectId }[]>();
    if (sourceRevisions.length !== sourceRevisionIds.length) throw new InvalidRecurrenceDetailData();
    const parentIds = occurrences.flatMap((occurrence) => (occurrence.parentTransactionId ? [occurrence.parentTransactionId] : []));
    const parents = await Transaction.find(
        {
            accountId,
            $or: [{ _id: { $in: parentIds } }, { 'provenance.currentAssignment.recurrenceId': root._id }]
        },
        {
            _id: 1,
            accountId: 1,
            title: 1,
            categoryId: 1,
            status: 1,
            type: 1,
            amountMinor: 1,
            bookDate: 1,
            month: 1,
            isFromSharedAccount: 1,
            paidByMemberId: 1,
            mutationVersion: 1,
            provenance: 1
        }
    ).lean<ParentRow[]>();
    const parentById = new Map(parents.map((parent) => [id(parent._id), parent]));
    return { accountId, account, root, revision, occurrences, parents, parentById };
}

export async function getRecurrenceDetail(context: AuthorizedContext, recurrenceId: string) {
    const rows = await readRows(context, recurrenceId);
    if (!rows) return null;
    const config = RecurrenceConfigSchema.parse({
        ...rows.revision.config,
        categoryId: id(rows.revision.config.categoryId),
        paidByMemberId: rows.revision.config.paidByMemberId ? id(rows.revision.config.paidByMemberId) : null
    });
    const recurrence = RecurrenceRootSchema.parse({
        id: id(rows.root._id),
        accountId: id(rows.root.accountId),
        isActive: rows.root.isActive,
        mutationVersion: rows.root.mutationVersion,
        nextRevisionOrdinal: rows.root.nextRevisionOrdinal,
        currentRevision: {
            id: id(rows.revision._id),
            accountId: id(rows.revision.accountId),
            recurrenceId: id(rows.revision.recurrenceId),
            ordinal: rows.revision.ordinal,
            config,
            createdAt: rows.revision.createdAt.toISOString(),
            actorUserId: id(rows.revision.actorUserId),
            discardedAt: rows.revision.discardedAt?.toISOString() ?? null
        },
        createdAt: rows.root.createdAt.toISOString(),
        updatedAt: rows.root.updatedAt.toISOString()
    });
    const currentMonth = accountCalendar(rows.account, now()).currentMonth;
    const counts = recurrenceActivityCounts(rows.root._id, rows.occurrences, rows.parents, currentMonth);
    return RecurrenceDetailSchema.parse({
        recurrence,
        callerRole: context.account.role,
        currentMonth,
        pendingCount: counts.pendingCount,
        openTaskCount: counts.openTaskCount,
        nextDue: nextDue(config, recurrence.isActive, currentMonth, rows.occurrences),
        recent: rows.occurrences.slice(0, 5).map((occurrence) => projectOccurrence(occurrence, rows.parentById)),
        upcoming: buildUpcoming(config, rows.occurrences, currentMonth)
    });
}

export async function getRecurrenceHistory(context: AuthorizedContext, recurrenceId: string, query: ReturnType<typeof RecurrenceHistoryQuerySchema.parse>) {
    const rows = await readRows(context, recurrenceId);
    if (!rows) return null;
    const accountId = id(rows.accountId);
    const idValue = id(rows.root._id);
    const offset = cursorOffset(query.cursor, accountId, idValue, 'history');
    const all = rows.occurrences.filter((occurrence) => {
        if (query.fromMonth && occurrence.occurrenceKey < query.fromMonth) return false;
        if (query.toMonth && occurrence.occurrenceKey > query.toMonth) return false;
        if (query.source && occurrence.resolution !== query.source) return false;
        if (query.status) {
            const parent = occurrence.parentTransactionId ? rows.parentById.get(id(occurrence.parentTransactionId)) : undefined;
            const status = occurrence.resolution === 'skipped' ? 'skipped' : occurrence.resolution === 'intentionallyReleased' ? 'released' : parent?.status;
            if (status !== query.status) return false;
        }
        return true;
    });
    const projected = rows.occurrences.map((occurrence) => projectOccurrence(occurrence, rows.parentById));
    const projectedById = new Map(projected.map((item) => [item.id, item]));
    const items = all.slice(offset, offset + query.limit).map((occurrence) => projectedById.get(id(occurrence._id))!);
    const nextOffset = offset + items.length;
    const previousCursor = previousPageCursor(accountId, idValue, 'history', offset, query.limit);
    const nextCursor = nextOffset < all.length ? pageCursor(accountId, idValue, 'history', nextOffset) : null;
    return RecurrenceHistorySchema.parse({
        items,
        previousCursor,
        nextCursor,
        currentMonth: accountCalendar(rows.account, now()).currentMonth,
        isActive: rows.root.isActive,
        mutationVersion: rows.root.mutationVersion
    });
}

export async function getRecurrenceRevisions(context: AuthorizedContext, recurrenceId: string, query: ReturnType<typeof RecurrencePageQuerySchema.parse>) {
    const rows = await readRows(context, recurrenceId);
    if (!rows) return null;
    const accountId = id(rows.accountId);
    const idValue = id(rows.root._id);
    const offset = cursorOffset(query.cursor, accountId, idValue, 'revisions');
    const revisions = await RecurrenceRevision.find({ accountId: rows.accountId, recurrenceId: rows.root._id }).sort({ ordinal: -1 }).lean<RevisionRow[]>();
    const items = revisions.slice(offset, offset + query.limit).map((revision) =>
        RecurrenceRevisionSchema.parse({
            id: id(revision._id),
            accountId: id(revision.accountId),
            recurrenceId: id(revision.recurrenceId),
            ordinal: revision.ordinal,
            config: {
                ...revision.config,
                categoryId: id(revision.config.categoryId),
                paidByMemberId: revision.config.paidByMemberId ? id(revision.config.paidByMemberId) : null
            },
            createdAt: revision.createdAt.toISOString(),
            actorUserId: id(revision.actorUserId),
            discardedAt: revision.discardedAt?.toISOString() ?? null
        })
    );
    const nextOffset = offset + items.length;
    const previousCursor = previousPageCursor(accountId, idValue, 'revisions', offset, query.limit);
    const nextCursor = nextOffset < revisions.length ? pageCursor(accountId, idValue, 'revisions', nextOffset) : null;
    return RecurrenceRevisionsSchema.parse({ items, previousCursor, nextCursor });
}
