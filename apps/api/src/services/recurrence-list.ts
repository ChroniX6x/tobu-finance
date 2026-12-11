import { DateTime } from 'luxon';
import { Types } from 'mongoose';
import { BankDateCarrierSchema, monthKeyFromAnchor, monthKeyToAnchorIso } from '@tobu/contracts/calendar';
import { RecurrenceConfigSchema, RecurrenceListItemSchema, RecurrenceListQuerySchema, RecurrenceListSchema, RecurrencePreviewSchema, RecurrenceRootSchema } from '@tobu/contracts/recurrences';
import type { AuthorizedContext } from '../auth/account-context.js';
import Account from '../models/Account.js';
import Category from '../models/Category.js';
import RecurrenceOccurrence from '../models/RecurrenceOccurrence.js';
import RecurrenceRevision from '../models/RecurrenceRevision.js';
import RecurrenceRoot from '../models/RecurrenceRoot.js';
import Transaction from '../models/Transaction.js';
import { now } from '../lib/clock.js';
import { accountCalendar } from './account-time-zone-policy.js';
import { isDue, listUpcoming } from './recurrence-schedule.js';

type Query = ReturnType<typeof RecurrenceListQuerySchema.parse>;
type Config = ReturnType<typeof RecurrenceConfigSchema.parse>;
type RootResponse = ReturnType<typeof RecurrenceRootSchema.parse>;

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
type AssignmentRow = { recurrenceId: Types.ObjectId; occurrenceKey: string; sourceRevisionId: Types.ObjectId };
type OccurrenceRow = {
    _id: Types.ObjectId;
    accountId: Types.ObjectId;
    recurrenceId: Types.ObjectId;
    occurrenceKey: string;
    sourceRevisionId: Types.ObjectId;
    resolution: 'generated' | 'manualLinked' | 'skipped' | 'intentionallyReleased';
    parentTransactionId: Types.ObjectId | null;
};
type TransactionRow = {
    _id: Types.ObjectId;
    accountId: Types.ObjectId;
    status: 'pending' | 'booked';
    bookDate: Date | null;
    parentTransactionId?: Types.ObjectId | null;
    provenance?: {
        origin: 'manual' | 'generated';
        generatedFrom: AssignmentRow | null;
        currentAssignment: AssignmentRow | null;
    };
};
type Candidate = {
    recurrence: RootResponse;
    title: string;
    categoryName: string;
    amountMinor: number;
    pendingCount: number;
    openTaskCount: number;
    nextDue: ReturnType<typeof RecurrencePreviewSchema.parse> | null;
    lastExecutionDate: string | null;
};

const id = (value: Types.ObjectId | string) => String(value).toLowerCase();
const slotKey = (recurrenceId: Types.ObjectId | string, occurrenceKey: string) => `${id(recurrenceId)}:${occurrenceKey}`;
const textKey = (value: string) => value.normalize('NFC').toLowerCase();
const compareText = (left: string, right: string) => (left < right ? -1 : left > right ? 1 : 0);

export class InvalidRecurrenceListCursor extends Error {
    constructor() {
        super('INVALID_CURSOR');
    }
}

function cursorOffset(cursor: string | null | undefined, accountId: string): number {
    if (cursor === undefined || cursor === null) return 0;
    try {
        const decoded = Buffer.from(cursor, 'base64url').toString('utf8');
        const [cursorAccount, offsetText, extra] = decoded.split(':');
        if (extra !== undefined || cursorAccount !== accountId || !/^(0|[1-9]\d*)$/.test(offsetText ?? '')) throw new InvalidRecurrenceListCursor();
        const offset = Number(offsetText);
        if (!Number.isSafeInteger(offset)) throw new InvalidRecurrenceListCursor();
        return offset;
    } catch (error) {
        if (error instanceof InvalidRecurrenceListCursor) throw error;
        throw new InvalidRecurrenceListCursor();
    }
}

function nextMonth(month: string): string {
    const value = DateTime.fromISO(monthKeyToAnchorIso(month), { zone: 'utc' }).plus({ months: 1 });
    return monthKeyFromAnchor(value.toJSDate());
}

function rootResponse(root: RootRow, revision: RevisionRow): RootResponse {
    const config: Config = RecurrenceConfigSchema.parse({
        ...revision.config,
        categoryId: id(revision.config.categoryId),
        paidByMemberId: revision.config.paidByMemberId ? id(revision.config.paidByMemberId) : null
    });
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
            config,
            createdAt: revision.createdAt.toISOString(),
            actorUserId: id(revision.actorUserId),
            discardedAt: revision.discardedAt?.toISOString() ?? null
        },
        createdAt: root.createdAt.toISOString(),
        updatedAt: root.updatedAt.toISOString()
    });
}

function sameAssignment(left: AssignmentRow | null | undefined, right: AssignmentRow): boolean {
    return !!left && id(left.recurrenceId) === id(right.recurrenceId) && left.occurrenceKey === right.occurrenceKey && id(left.sourceRevisionId) === id(right.sourceRevisionId);
}

function isValidParent(occurrence: OccurrenceRow, parent: TransactionRow | undefined): parent is TransactionRow {
    if (!parent || id(parent.accountId) !== id(occurrence.accountId) || !occurrence.parentTransactionId || id(parent._id) !== id(occurrence.parentTransactionId)) return false;
    const provenance = parent.provenance;
    if (!sameAssignment(provenance?.currentAssignment, occurrence)) return false;
    if (occurrence.resolution === 'generated') return provenance?.origin === 'generated' && sameAssignment(provenance.generatedFrom, occurrence);
    return occurrence.resolution === 'manualLinked';
}

export function recurrenceActivityCounts(
    rootId: Types.ObjectId | string,
    occurrences: readonly OccurrenceRow[],
    transactions: readonly TransactionRow[],
    currentMonth: string,
    transactionById: ReadonlyMap<string, TransactionRow> = new Map(transactions.map((transaction) => [id(transaction._id), transaction]))
) {
    const occurrenceBySlot = new Map(occurrences.map((occurrence) => [slotKey(occurrence.recurrenceId, occurrence.occurrenceKey), occurrence]));
    const conflictSlots = new Set<string>();
    const openSlots = new Set<string>();
    let pendingCount = 0;
    let lastExecutionDate: string | null = null;
    for (const occurrence of occurrences) {
        const key = slotKey(occurrence.recurrenceId, occurrence.occurrenceKey);
        const parent = occurrence.parentTransactionId ? transactionById.get(id(occurrence.parentTransactionId)) : undefined;
        const expectsParent = occurrence.resolution === 'generated' || occurrence.resolution === 'manualLinked';
        if (expectsParent && !isValidParent(occurrence, parent)) conflictSlots.add(key);
        if (!expectsParent && occurrence.parentTransactionId !== null) conflictSlots.add(key);
        if (!expectsParent || !parent || !isValidParent(occurrence, parent)) continue;
        if (parent.status === 'pending') {
            pendingCount++;
            if (occurrence.occurrenceKey < currentMonth) openSlots.add(key);
        } else if (!parent.parentTransactionId && parent.bookDate && Number.isFinite(parent.bookDate.getTime())) {
            const date = BankDateCarrierSchema.safeParse(parent.bookDate.toISOString());
            if (date.success && (lastExecutionDate === null || date.data > lastExecutionDate)) lastExecutionDate = date.data;
        }
    }
    for (const transaction of transactions) {
        const assignment = transaction.provenance?.currentAssignment;
        if (!assignment || id(assignment.recurrenceId) !== id(rootId)) continue;
        const key = slotKey(assignment.recurrenceId, assignment.occurrenceKey);
        const occurrence = occurrenceBySlot.get(key);
        if (!occurrence || !isValidParent(occurrence, transaction) || id(occurrence.sourceRevisionId) !== id(assignment.sourceRevisionId)) conflictSlots.add(key);
    }
    for (const key of conflictSlots) openSlots.add(key);
    return { pendingCount, openTaskCount: openSlots.size, lastExecutionDate };
}

export function nextDue(config: Config, isActive: boolean, currentMonth: string, occurrences: readonly OccurrenceRow[]) {
    if (!isActive) return null;
    const existing = new Set(occurrences.map((occurrence) => occurrence.occurrenceKey));
    let fromMonth = currentMonth;
    for (let attempt = 0; attempt <= existing.size; attempt++) {
        const candidate = listUpcoming({ startMonth: config.startMonth, intervalMonths: config.intervalMonths, dayOfMonth: config.dayOfMonth }, fromMonth, 3)[0];
        if (!candidate) return null;
        if (!existing.has(candidate.occurrenceKey)) return RecurrencePreviewSchema.parse({ ...candidate, expectedAmountMinor: config.expectedAmountMinor, state: 'planned' });
        fromMonth = nextMonth(candidate.occurrenceKey);
    }
    return null;
}

function compareCandidates(sort: Query['sort'], direction: 'asc' | 'desc', left: Candidate, right: Candidate): number {
    const directionFactor = direction === 'asc' ? 1 : -1;
    let result = 0;
    if (sort === 'nextDue') {
        if (left.nextDue === null || right.nextDue === null) {
            if (left.nextDue !== right.nextDue) return left.nextDue === null ? 1 : -1;
        } else {
            const leftDue = `${left.nextDue.occurrenceKey}:${String(left.nextDue.dayOfMonth ?? 0).padStart(2, '0')}`;
            const rightDue = `${right.nextDue.occurrenceKey}:${String(right.nextDue.dayOfMonth ?? 0).padStart(2, '0')}`;
            result = compareText(leftDue, rightDue);
        }
    } else if (sort === 'title') result = compareText(textKey(left.title), textKey(right.title));
    else if (sort === 'amount') result = left.amountMinor - right.amountMinor;
    else if (sort === 'category') result = compareText(textKey(left.categoryName), textKey(right.categoryName));
    else if (sort === 'updated') result = Date.parse(left.recurrence.updatedAt) - Date.parse(right.recurrence.updatedAt);
    else result = left.openTaskCount - right.openTaskCount;
    if (result !== 0) return result * directionFactor;
    return compareText(textKey(left.title), textKey(right.title)) || compareText(left.recurrence.id, right.recurrence.id);
}

export async function listRecurrences(context: AuthorizedContext, query: Query) {
    const accountId = new Types.ObjectId(context.account.accountId);
    const instant = now();
    const account = await Account.findById(accountId).lean();
    if (!account) return RecurrenceListSchema.parse({ callerRole: context.account.role, items: [], totalCount: 0, previousCursor: null, nextCursor: null });
    const currentMonth = accountCalendar(account, instant).currentMonth;
    const rootFilter = query.preset === 'active' || query.preset === 'dueThisMonth' ? { accountId, isActive: true } : query.preset === 'inactive' ? { accountId, isActive: false } : { accountId };
    const roots = await RecurrenceRoot.find(rootFilter).sort({ _id: 1 }).lean<RootRow[]>();
    const rootIds = roots.map((root) => root._id);
    if (rootIds.length === 0) return RecurrenceListSchema.parse({ callerRole: context.account.role, items: [], totalCount: 0, previousCursor: null, nextCursor: null });

    const revisions = await RecurrenceRevision.find({ accountId, _id: { $in: roots.map((root) => root.currentRevisionId) }, discardedAt: null }).lean<RevisionRow[]>();
    const revisionById = new Map(revisions.map((revision) => [id(revision._id), revision]));
    const revisionRows = roots.flatMap((root) => {
        const revision = revisionById.get(id(root.currentRevisionId));
        return revision && id(revision.accountId) === id(accountId) && id(revision.recurrenceId) === id(root._id) ? [{ root, revision }] : [];
    });
    const occurrences = await RecurrenceOccurrence.find({ accountId, recurrenceId: { $in: rootIds } }).lean<OccurrenceRow[]>();
    const parentIds = occurrences.flatMap((occurrence) => (occurrence.parentTransactionId ? [occurrence.parentTransactionId] : []));
    const transactions = await Transaction.find({
        accountId,
        $or: [{ _id: { $in: parentIds } }, { 'provenance.currentAssignment.recurrenceId': { $in: rootIds } }]
    }).lean<TransactionRow[]>();
    const transactionById = new Map<string, TransactionRow>();
    const assignmentsByRoot = new Map<string, TransactionRow[]>();
    for (const transaction of transactions) {
        transactionById.set(id(transaction._id), transaction);
        const assignment = transaction.provenance?.currentAssignment;
        if (!assignment) continue;
        const key = id(assignment.recurrenceId);
        const assigned = assignmentsByRoot.get(key) ?? [];
        assigned.push(transaction);
        assignmentsByRoot.set(key, assigned);
    }
    const occurrencesByRoot = new Map<string, OccurrenceRow[]>();
    for (const occurrence of occurrences) {
        const key = id(occurrence.recurrenceId);
        const list = occurrencesByRoot.get(key) ?? [];
        list.push(occurrence);
        occurrencesByRoot.set(key, list);
    }
    const candidateRoots = revisionRows.filter(({ revision }) => {
        const config = revision.config;
        if (query.q && !textKey(config.title).includes(textKey(query.q.trim()))) return false;
        if (query.categoryId && id(config.categoryId) !== query.categoryId.toLowerCase()) return false;
        if (query.type && config.type !== query.type) return false;
        if (query.source && config.source !== query.source) return false;
        if (query.paidByMemberId && (config.source !== 'private' || !config.paidByMemberId || id(config.paidByMemberId) !== query.paidByMemberId.toLowerCase())) return false;
        if (query.intervalMonths && config.intervalMonths !== query.intervalMonths) return false;
        if (query.preset === 'dueThisMonth' && !isDue(currentMonth, config.startMonth, config.intervalMonths)) return false;
        return true;
    });
    const categoryIds = [...new Set(candidateRoots.map(({ revision }) => id(revision.config.categoryId)))].map((value) => new Types.ObjectId(value));
    const categories = await Category.find({ accountId, _id: { $in: categoryIds } }, { _id: 1, name: 1 }).lean<{ _id: Types.ObjectId; name: string }[]>();
    const categoryNames = new Map(categories.map((category) => [id(category._id), category.name]));
    const candidates: Candidate[] = [];
    for (const { root, revision } of candidateRoots) {
        const config = RecurrenceConfigSchema.parse({
            ...revision.config,
            categoryId: id(revision.config.categoryId),
            paidByMemberId: revision.config.paidByMemberId ? id(revision.config.paidByMemberId) : null
        });
        const rootKey = id(root._id);
        const rootOccurrences = occurrencesByRoot.get(rootKey) ?? [];
        const counts = recurrenceActivityCounts(root._id, rootOccurrences, assignmentsByRoot.get(rootKey) ?? [], currentMonth, transactionById);
        const candidate: Candidate = {
            recurrence: rootResponse(root, revision),
            title: config.title,
            categoryName: categoryNames.get(id(revision.config.categoryId)) ?? '',
            amountMinor: config.expectedAmountMinor,
            pendingCount: counts.pendingCount,
            openTaskCount: counts.openTaskCount,
            lastExecutionDate: counts.lastExecutionDate,
            nextDue: nextDue(config, root.isActive, currentMonth, rootOccurrences)
        };
        if (query.preset === 'openTasks' && candidate.openTaskCount === 0) continue;
        candidates.push(candidate);
    }

    const direction = query.direction ?? (query.sort === 'updated' || query.sort === 'openTasks' ? 'desc' : 'asc');
    candidates.sort((left, right) => compareCandidates(query.sort, direction, left, right));
    const offset = cursorOffset(query.cursor, id(accountId));
    const page = candidates.slice(offset, offset + query.limit);
    const items = page.map(({ recurrence, pendingCount, openTaskCount, nextDue, lastExecutionDate }) => RecurrenceListItemSchema.parse({ recurrence, pendingCount, openTaskCount, nextDue, lastExecutionDate }));
    const nextOffset = offset + page.length;
    const previousOffset = Math.max(0, offset - query.limit);
    const previousCursor = offset > 0 && previousOffset > 0 ? Buffer.from(`${id(accountId)}:${previousOffset}`).toString('base64url') : null;
    const nextCursor = nextOffset < candidates.length ? Buffer.from(`${id(accountId)}:${nextOffset}`).toString('base64url') : null;
    return RecurrenceListSchema.parse({ callerRole: context.account.role, items, totalCount: candidates.length, previousCursor, nextCursor });
}
