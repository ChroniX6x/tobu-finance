import { DateTime } from 'luxon';
import { Types, type ClientSession, type PipelineStage } from 'mongoose';
import { MonthKeySchema, monthKeyFromAnchor, monthKeyToAnchorIso, type MonthKey } from '@tobu/contracts/calendar';
import {
    RecurrenceConfigSchema,
    RecurrenceDetailSchema,
    RecurrenceHistoryQuerySchema,
    RecurrenceHistorySchema,
    RecurrenceOccurrenceSchema,
    RecurrenceParentSchema,
    RecurrencePreviewSchema,
    RecurrenceRevisionSchema,
    RecurrenceRevisionsSchema,
    RecurrenceRevisionsQuerySchema,
    RecurrenceRootSchema,
    isRecurrenceDue
} from '@tobu/contracts/recurrence-mvp';
import type { AuthorizedContext } from '../auth/account-context.js';
import Account from '../models/Account.js';
import Category from '../models/Category.js';
import Member from '../models/Member.js';
import RecurrenceOccurrence from '../models/RecurrenceOccurrence.js';
import RecurrenceRevision from '../models/RecurrenceRevision.js';
import RecurrenceRoot from '../models/RecurrenceRoot.js';
import Transaction from '../models/Transaction.js';
import { now } from '../lib/clock.js';
import { accountCalendar } from './account-time-zone-policy.js';
import { recurrenceActivityCounts, nextDue } from './recurrence-list.js';
import { listUpcoming } from './recurrence-schedule.js';

type Assignment = { recurrenceId: Types.ObjectId; occurrenceKey: string; sourceRevisionId: Types.ObjectId };
export type RootRow = {
    _id: Types.ObjectId;
    accountId: Types.ObjectId;
    isActive: boolean;
    mutationVersion: number;
    nextRevisionOrdinal: number;
    currentRevisionId: Types.ObjectId;
    createdAt: Date;
    updatedAt: Date;
};
export type RevisionRow = {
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
export type OccurrenceRow = {
    _id: Types.ObjectId;
    accountId: Types.ObjectId;
    recurrenceId: Types.ObjectId;
    occurrenceKey: string;
    sourceRevisionId: Types.ObjectId;
    resolution: 'generated' | 'manualLinked' | 'skipped' | 'intentionallyReleased';
    parentTransactionId: Types.ObjectId | null;
};
export type ParentRow = {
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

export function parentFor(occurrence: OccurrenceRow, parent: ParentRow | undefined) {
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

function plannedBankDate(month: MonthKey, dayOfMonth: number | null) {
    if (dayOfMonth === null) return null;
    const daysInMonth = DateTime.fromISO(monthKeyToAnchorIso(month), { zone: 'utc' }).daysInMonth!;
    return `${month}-${String(Math.min(dayOfMonth, daysInMonth)).padStart(2, '0')}`;
}

function projectOccurrence(occurrence: OccurrenceRow, parents: ReadonlyMap<string, ParentRow>, revisions: ReadonlyMap<string, SourceRevisionRow>) {
    const revision = revisions.get(id(occurrence.sourceRevisionId));
    if (!revision) throw new InvalidRecurrenceDetailData();
    const month = MonthKeySchema.parse(occurrence.occurrenceKey);
    return RecurrenceOccurrenceSchema.parse({
        id: id(occurrence._id),
        accountId: id(occurrence.accountId),
        recurrenceId: id(occurrence.recurrenceId),
        occurrenceKey: occurrence.occurrenceKey,
        sourceRevisionId: id(occurrence.sourceRevisionId),
        resolution: occurrence.resolution,
        planned: {
            dueDate: plannedBankDate(month, revision.config.dayOfMonth),
            amountMinor: revision.config.expectedAmountMinor,
            revisionOrdinal: revision.ordinal
        },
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

async function readRoot(context: AuthorizedContext, recurrenceId: string, session: ClientSession | null) {
    if (!Types.ObjectId.isValid(recurrenceId)) return null;
    const accountId = new Types.ObjectId(context.account.accountId);
    return RecurrenceRoot.findOne({ _id: recurrenceId, accountId }).session(session).lean<RootRow | null>();
}

async function readHeader(context: AuthorizedContext, recurrenceId: string, session: ClientSession | null = null) {
    const root = await readRoot(context, recurrenceId, session);
    if (!root) return null;
    const accountId = root.accountId;
    const revision = await RecurrenceRevision.findOne({ _id: root.currentRevisionId, accountId, recurrenceId: root._id, discardedAt: null }).session(session).lean<RevisionRow | null>();
    if (!revision) throw new InvalidRecurrenceDetailData();
    const category = await Category.findOne({ _id: revision.config.categoryId, accountId }, { _id: 1 }).session(session).lean();
    if (!category) throw new InvalidRecurrenceDetailData();
    const account = await Account.findById(accountId).session(session).lean();
    if (!account) return null;
    return { accountId, account, root, revision };
}

type SourceRevisionRow = Pick<RevisionRow, '_id' | 'ordinal'> & { config: Pick<RevisionRow['config'], 'dayOfMonth' | 'expectedAmountMinor'> };

async function readSourceRevisions(accountId: Types.ObjectId, recurrenceId: Types.ObjectId, occurrences: OccurrenceRow[], session: ClientSession | null = null) {
    const sourceRevisionIds = [...new Set(occurrences.map((occurrence) => id(occurrence.sourceRevisionId)))].map((value) => new Types.ObjectId(value));
    const sourceRevisions = await RecurrenceRevision.find({ _id: { $in: sourceRevisionIds }, accountId, recurrenceId }, { ordinal: 1, 'config.dayOfMonth': 1, 'config.expectedAmountMinor': 1 })
        .session(session)
        .lean<SourceRevisionRow[]>();
    if (sourceRevisions.length !== sourceRevisionIds.length) throw new InvalidRecurrenceDetailData();
    return new Map(sourceRevisions.map((revision) => [id(revision._id), revision]));
}

async function readParents(accountId: Types.ObjectId, occurrences: OccurrenceRow[], session: ClientSession | null, includeAssignmentsTo?: Types.ObjectId) {
    const parentIds = occurrences.flatMap((occurrence) => (occurrence.parentTransactionId ? [occurrence.parentTransactionId] : []));
    const byId = { _id: { $in: parentIds } };
    return Transaction.find(
        {
            accountId,
            ...(includeAssignmentsTo ? { $or: [byId, { 'provenance.currentAssignment.recurrenceId': includeAssignmentsTo }] } : byId)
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
    )
        .session(session)
        .lean<ParentRow[]>();
}

function projectRoot(root: RootRow, revision: RevisionRow) {
    return RecurrenceRootSchema.parse({
        id: id(root._id),
        accountId: id(root.accountId),
        isActive: root.isActive,
        mutationVersion: root.mutationVersion,
        nextRevisionOrdinal: root.nextRevisionOrdinal,
        currentRevision: revisionSnapshot(revision),
        createdAt: root.createdAt.toISOString(),
        updatedAt: root.updatedAt.toISOString()
    });
}

export async function readLinkedOccurrence(context: AuthorizedContext, recurrenceId: string, occurrenceKey: MonthKey, transactionId: string, session: ClientSession) {
    const result = await readOccurrenceResult(context, recurrenceId, occurrenceKey, session);
    return result?.occurrence?.resolution === 'manualLinked' && result.occurrence.parent.id === transactionId ? result : null;
}

export async function readOccurrenceResult(context: AuthorizedContext, recurrenceId: string, occurrenceKey: MonthKey | null, session: ClientSession) {
    const root = await readRoot(context, recurrenceId, session);
    if (!root) return null;
    const scope = { accountId: root.accountId, recurrenceId: root._id };
    const revision = await RecurrenceRevision.findOne({ ...scope, _id: root.currentRevisionId, discardedAt: null })
        .session(session)
        .lean<RevisionRow | null>();
    if (!revision) throw new InvalidRecurrenceDetailData();
    const occurrence = occurrenceKey
        ? await RecurrenceOccurrence.findOne({ ...scope, occurrenceKey })
              .session(session)
              .lean<OccurrenceRow | null>()
        : null;
    if (!occurrence) return { recurrence: projectRoot(root, revision), occurrence: null };
    const parents = await readParents(root.accountId, [occurrence], session);
    const sources = await readSourceRevisions(root.accountId, root._id, [occurrence], session);
    return { recurrence: projectRoot(root, revision), occurrence: projectOccurrence(occurrence, new Map(parents.map((parent) => [id(parent._id), parent])), sources) };
}

export async function getRecurrenceDetail(context: AuthorizedContext, recurrenceId: string) {
    const rows = await readHeader(context, recurrenceId);
    if (!rows) return null;
    const occurrences = await RecurrenceOccurrence.find({ accountId: rows.accountId, recurrenceId: rows.root._id }).sort({ occurrenceKey: -1 }).lean<OccurrenceRow[]>();
    const [revisions, parents] = await Promise.all([readSourceRevisions(rows.accountId, rows.root._id, occurrences), readParents(rows.accountId, occurrences, null, rows.root._id)]);
    const parentById = new Map(parents.map((parent) => [id(parent._id), parent]));
    const recurrence = projectRoot(rows.root, rows.revision);
    const config = recurrence.currentRevision.config;
    const currentMonth = accountCalendar(rows.account, now()).currentMonth;
    const counts = recurrenceActivityCounts(rows.root._id, occurrences, parents, currentMonth);
    return RecurrenceDetailSchema.parse({
        recurrence,
        callerRole: context.account.role,
        currentMonth,
        pendingCount: counts.pendingCount,
        openTaskCount: counts.openTaskCount,
        nextDue: nextDue(config, recurrence.isActive, currentMonth, occurrences),
        recent: occurrences.slice(0, 5).map((occurrence) => projectOccurrence(occurrence, parentById, revisions)),
        upcoming: buildUpcoming(config, occurrences, currentMonth)
    });
}

export async function readCandidateTarget(context: AuthorizedContext, recurrenceId: string, occurrenceKey: MonthKey, session: ClientSession, at = now()) {
    const root = await readRoot(context, recurrenceId, session);
    if (!root) return null;
    const accountId = root.accountId;
    const account = await Account.findById(accountId).session(session).lean();
    if (!account) return null;
    const scope = { accountId, recurrenceId: root._id };
    const occurrence = await RecurrenceOccurrence.findOne({ ...scope, occurrenceKey })
        .session(session)
        .lean<OccurrenceRow | null>();
    const revision = await RecurrenceRevision.findOne({
        ...scope,
        _id: occurrence?.sourceRevisionId ?? root.currentRevisionId,
        ...(occurrence ? {} : { discardedAt: null })
    })
        .session(session)
        .lean<RevisionRow | null>();
    if (!revision) throw new InvalidRecurrenceDetailData();
    const parents = occurrence?.parentTransactionId ? await readParents(accountId, [occurrence], session) : [];
    const parent = occurrence ? parentFor(occurrence, parents[0]) : null;
    const currentMonth = accountCalendar(account, at).currentMonth;
    const { config } = revision;
    const state =
        parent?.status === 'booked' || occurrence?.resolution === 'manualLinked'
            ? 'filled'
            : occurrenceKey > currentMonth || occurrence?.resolution === 'skipped'
              ? 'unavailable'
              : parent?.status === 'pending'
                ? 'generatedPending'
                : occurrence?.resolution === 'intentionallyReleased' || (root.isActive && isRecurrenceDue(occurrenceKey, config.startMonth, config.intervalMonths))
                  ? 'open'
                  : 'unavailable';
    return {
        accountId,
        root,
        occurrence,
        revision,
        linkedParent: parent,
        currentMonth,
        memberIds: account.members.map((entry) => entry.memberId),
        target: {
            accountId: id(accountId),
            recurrenceId: id(root._id),
            occurrenceKey,
            title: config.title,
            expectedAmountMinor: config.expectedAmountMinor,
            dueDate: plannedBankDate(occurrenceKey, config.dayOfMonth),
            currency: account.currency || 'EUR',
            state,
            pending: state === 'generatedPending' ? parent : null
        } as const
    };
}

export async function getRecurrenceHistory(context: AuthorizedContext, recurrenceId: string, query: ReturnType<typeof RecurrenceHistoryQuerySchema.parse>) {
    // Keep count, page and linked documents on the same read snapshot while booking/skip can change them.
    return RecurrenceOccurrence.db.transaction((session) => readHistory(context, recurrenceId, query, session), { readConcern: { level: 'snapshot' }, readPreference: 'primary' });
}

async function readHistory(context: AuthorizedContext, recurrenceId: string, query: ReturnType<typeof RecurrenceHistoryQuerySchema.parse>, session: ClientSession) {
    const rows = await readHeader(context, recurrenceId, session);
    if (!rows) return null;
    const { accountId, root } = rows;
    const { direction, limit, fromMonth, toMonth, source, status } = query;
    const scope = ['history-v16', id(accountId), id(root._id), direction, limit, fromMonth, toMonth, source, status].join(':');
    const makeCursor = (edge: string, movement: 'next' | 'previous') => Buffer.from(`${scope}|${movement}|${edge}`).toString('base64url');
    const [cursorScope, movement, edge, extra] = query.cursor ? Buffer.from(query.cursor, 'base64url').toString('utf8').split('|') : [];
    if (query.cursor && (extra !== undefined || cursorScope !== scope || !MonthKeySchema.safeParse(edge).success || (movement !== 'next' && movement !== 'previous'))) throw new InvalidRecurrenceDetailCursor();

    const backwards = movement === 'previous';
    const ascending = (direction === 'asc') !== backwards;
    // The unique slot index guarantees one row per recurrence and month, so a month is a complete page key.
    const rootFilter = { accountId, recurrenceId: root._id };
    const monthRange = { ...(fromMonth ? { $gte: fromMonth } : {}), ...(toMonth ? { $lte: toMonth } : {}) };
    const statusResolution = status === 'skipped' ? 'skipped' : status === 'released' ? 'intentionallyReleased' : undefined;
    const resolution = source && statusResolution ? { $in: [] } : (source ?? statusResolution);
    const baseFilter = { ...rootFilter, ...(resolution ? { resolution } : {}) };
    const pageRange = { ...monthRange, ...(edge ? { [ascending ? '$gt' : '$lt']: edge } : {}) };
    const statusStages: PipelineStage[] = [];
    if (status === 'pending' || status === 'booked') {
        statusStages.push(
            { $match: { resolution: { $in: ['generated', 'manualLinked'] } } },
            {
                $lookup: {
                    from: Transaction.collection.name,
                    localField: 'parentTransactionId',
                    foreignField: '_id',
                    pipeline: [{ $match: { accountId, status, parentTransactionId: null } }, { $project: { _id: 1 } }],
                    as: 'matchingParent'
                }
            },
            { $match: { 'matchingParent.0': { $exists: true } } },
            { $unset: 'matchingParent' }
        );
    }
    const page = await RecurrenceOccurrence.aggregate<OccurrenceRow>([
        { $match: { ...baseFilter, ...(fromMonth || toMonth || edge ? { occurrenceKey: pageRange } : {}) } },
        { $sort: { occurrenceKey: ascending ? 1 : -1 } },
        ...statusStages,
        { $limit: limit + 1 }
    ]).session(session);
    const totals = await RecurrenceOccurrence.aggregate<{ count: number }>([{ $match: { ...baseFilter, ...(fromMonth || toMonth ? { occurrenceKey: monthRange } : {}) } }, ...statusStages, { $count: 'count' }]).session(session);
    const totalCount = totals[0]?.count ?? 0;
    const hasHistory = totalCount > 0 || (fromMonth || toMonth || source || status ? !!(await RecurrenceOccurrence.exists(rootFilter).session(session)) : false);
    const selected = page.slice(0, limit);
    if (backwards) selected.reverse();
    const parents = await readParents(accountId, selected, session);
    const revisions = await readSourceRevisions(accountId, root._id, selected, session);
    const parentById = new Map(parents.map((parent) => [id(parent._id), parent]));
    const items = selected.map((occurrence) => projectOccurrence(occurrence, parentById, revisions));
    const first = items[0];
    const last = items.at(-1);
    return RecurrenceHistorySchema.parse({
        items,
        totalCount,
        hasHistory,
        previousCursor: first && (backwards ? page.length > limit : !!edge) ? makeCursor(first.occurrenceKey, 'previous') : null,
        nextCursor: last && (backwards ? !!edge : page.length > limit) ? makeCursor(last.occurrenceKey, 'next') : null,
        currentMonth: accountCalendar(rows.account, now()).currentMonth,
        isActive: rows.root.isActive,
        mutationVersion: rows.root.mutationVersion
    });
}

function revisionSnapshot(revision: RevisionRow) {
    return RecurrenceRevisionSchema.parse({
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
    });
}

export async function getRecurrenceRevisions(context: AuthorizedContext, recurrenceId: string, query: ReturnType<typeof RecurrenceRevisionsQuerySchema.parse>) {
    return RecurrenceRevision.db.transaction((session) => readRevisions(context, recurrenceId, query, session), { readConcern: { level: 'snapshot' }, readPreference: 'primary' });
}

async function readRevisions(context: AuthorizedContext, recurrenceId: string, query: ReturnType<typeof RecurrenceRevisionsQuerySchema.parse>, session: ClientSession) {
    const root = await readRoot(context, recurrenceId, session);
    if (!root) return null;
    const account = await Account.findById(root.accountId, { members: 1 }).session(session).lean();
    if (!account) return null;
    const accountId = id(root.accountId);
    const idValue = id(root._id);
    const offset = cursorOffset(query.cursor, accountId, idValue, 'revisions');
    const scope = { accountId: root.accountId, recurrenceId: root._id };
    const revisions = await RecurrenceRevision.find(scope)
        .sort({ ordinal: -1 })
        .skip(offset)
        .limit(query.limit + 1)
        .session(session)
        .lean<RevisionRow[]>();
    const items = revisions.slice(0, query.limit).map(revisionSnapshot);
    const selected = query.revisionId
        ? await RecurrenceRevision.findOne({ ...scope, _id: query.revisionId })
              .session(session)
              .lean<RevisionRow | null>()
        : (revisions.slice(0, query.limit).find((revision) => !revision.discardedAt) ?? revisions[0]);
    if (query.revisionId && !selected) return null;
    let selection = null;
    if (selected) {
        const previous = await RecurrenceRevision.findOne({ ...scope, ordinal: { $lt: selected.ordinal }, discardedAt: null })
            .sort({ ordinal: -1 })
            .session(session)
            .lean<RevisionRow | null>();
        const actors = await Member.find({ _id: { $in: account.members.map((entry) => entry.memberId) }, userId: selected.actorUserId }, { name: 1 })
            .limit(2)
            .session(session)
            .lean();
        selection = { revision: revisionSnapshot(selected), previousRevision: previous ? revisionSnapshot(previous) : null, actorName: actors.length === 1 ? (actors[0]?.name ?? null) : null };
    }
    const nextOffset = offset + items.length;
    const previousCursor = previousPageCursor(accountId, idValue, 'revisions', offset, query.limit);
    const nextCursor = revisions.length > query.limit ? pageCursor(accountId, idValue, 'revisions', nextOffset) : null;
    return RecurrenceRevisionsSchema.parse({ items, previousCursor, nextCursor, currentRevisionId: id(root.currentRevisionId), selection });
}
