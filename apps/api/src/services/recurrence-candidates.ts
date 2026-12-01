import { createHash } from 'node:crypto';
import { DateTime } from 'luxon';
import { Types, type PipelineStage } from 'mongoose';
import { bankDateToCarrier, monthKeyToAnchor, type MonthKey } from '@tobu/contracts/calendar';
import { RecurrenceCandidatesQuerySchema, RecurrenceCandidatesSchema } from '@tobu/contracts/recurrence-mvp';
import type { AuthorizedContext } from '../auth/account-context.js';
import Category from '../models/Category.js';
import Member from '../models/Member.js';
import RecurrenceOccurrence from '../models/RecurrenceOccurrence.js';
import Transaction from '../models/Transaction.js';
import { InvalidRecurrenceDetailCursor, readCandidateTarget } from './recurrence-detail.js';

type CandidateQuery = ReturnType<typeof RecurrenceCandidatesQuerySchema.parse>;
type CandidateRow = {
    _id: Types.ObjectId;
    title: string;
    type: 'expense' | 'income';
    status: 'pending' | 'booked';
    amountMinor: number;
    month: Date;
    bookDate?: Date | null;
    isFromSharedAccount: boolean;
    categoryId?: Types.ObjectId | null;
    paidByMemberId?: Types.ObjectId | null;
    recurrenceId?: Types.ObjectId | null;
    isRecurring?: boolean;
    provenance?: { currentAssignment?: unknown };
};

const utcMonth = (month: MonthKey) => DateTime.fromJSDate(monthKeyToAnchor(month), { zone: 'utc' });
const literalTitle = (text: string) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

export function candidateSuggestionSignals(target: { title: string; expectedAmountMinor: number; occurrenceKey: MonthKey }) {
    const month = utcMonth(target.occurrenceKey);
    const tolerance = Math.floor(target.expectedAmountMinor / 5);
    return {
        title: literalTitle(target.title),
        minAmount: target.expectedAmountMinor > 0 ? target.expectedAmountMinor - tolerance : null,
        maxAmount: Math.min(Number.MAX_SAFE_INTEGER, target.expectedAmountMinor + tolerance),
        from: month.minus({ months: 1 }).toJSDate(),
        until: month.plus({ months: 2 }).toJSDate()
    };
}

function cursorOffset(cursor: string | null | undefined, scope: string) {
    if (!cursor) return 0;
    const decoded = Buffer.from(cursor, 'base64url');
    const [key, index, extra] = decoded.toString().split(':');
    const offset = Number(index);
    if (decoded.toString('base64url') !== cursor || key !== scope || extra !== undefined || !/^[1-9]\d*$/.test(index ?? '') || !Number.isSafeInteger(offset)) {
        throw new InvalidRecurrenceDetailCursor();
    }
    return offset;
}

export function buildCandidatePipeline(accountId: Types.ObjectId, target: Parameters<typeof candidateSuggestionSignals>[0], query: CandidateQuery, offset: number): PipelineStage[] {
    const match = {
        accountId,
        parentTransactionId: null,
        status: query.status ?? 'booked',
        'provenance.generatedFrom': null,
        $or: [{ 'provenance.origin': 'manual' }, { provenance: null }],
        ...(query.q ? { title: literalTitle(query.q) } : {}),
        ...(query.categoryId ? { categoryId: new Types.ObjectId(query.categoryId) } : {}),
        ...(query.amountMinor !== undefined ? { amountMinor: query.amountMinor } : {}),
        ...(query.fromMonth || query.toMonth
            ? {
                  month: {
                      ...(query.fromMonth ? { $gte: monthKeyToAnchor(query.fromMonth) } : {}),
                      ...(query.toMonth ? { $lt: utcMonth(query.toMonth).plus({ months: 1 }).toJSDate() } : {})
                  }
              }
            : {}),
        ...(query.bookDate ? { bookDate: { $gte: new Date(bankDateToCarrier(query.bookDate)), $lt: DateTime.fromISO(query.bookDate, { zone: 'utc' }).plus({ days: 1 }).toJSDate() } } : {})
    };
    const pipeline: PipelineStage[] = [{ $match: match }];
    if (query.mode === 'suggestions') {
        const { title, minAmount, maxAmount, from, until } = candidateSuggestionSignals(target);
        pipeline.push(
            { $match: { $or: [{ title }, { month: { $gte: from, $lt: until } }, ...(minAmount === null ? [] : [{ amountMinor: { $gte: minAmount, $lte: maxAmount } }])] } },
            {
                $set: {
                    score: {
                        $add: [
                            { $cond: [{ $regexMatch: { input: '$title', regex: title } }, 4, 0] },
                            { $cond: [{ $and: [{ $gte: ['$month', from] }, { $lt: ['$month', until] }] }, 1, 0] },
                            ...(minAmount === null ? [] : [{ $cond: [{ $and: [{ $gte: ['$amountMinor', minAmount] }, { $lte: ['$amountMinor', maxAmount] }] }, 2, 0] }])
                        ]
                    }
                }
            }
        );
    }
    pipeline.push(
        { $sort: { ...(query.mode === 'suggestions' ? { score: -1 as const } : {}), month: -1, bookDate: -1, _id: 1 } },
        { $skip: offset },
        { $limit: query.limit + 1 },
        { $project: { title: 1, type: 1, status: 1, amountMinor: 1, month: 1, bookDate: 1, isFromSharedAccount: 1, categoryId: 1, paidByMemberId: 1, recurrenceId: 1, isRecurring: 1, 'provenance.currentAssignment': 1 } }
    );
    return pipeline;
}

export async function getRecurrenceCandidates(context: AuthorizedContext, recurrenceId: string, occurrenceKey: MonthKey, query: CandidateQuery) {
    return Transaction.db.transaction(
        async (session) => {
            const contextRows = await readCandidateTarget(context, recurrenceId, occurrenceKey, session);
            if (!contextRows) return null;
            const { target, accountId, memberIds } = contextRows;
            const { cursor, ...filters } = query;
            const scope = createHash('sha256')
                .update(JSON.stringify([target.accountId, target.recurrenceId, occurrenceKey, target.title, target.expectedAmountMinor, filters]))
                .digest('hex');
            const offset = cursorOffset(cursor, scope);
            const empty = { target, items: [], nextCursor: null };
            if (target.state === 'filled' || target.state === 'unavailable') return RecurrenceCandidatesSchema.parse(empty);
            if (query.categoryId && !(await Category.exists({ _id: query.categoryId, accountId }).session(session))) return RecurrenceCandidatesSchema.parse(empty);

            const pipeline = buildCandidatePipeline(accountId, target, query, offset);
            const rows = await Transaction.aggregate<CandidateRow>(pipeline).session(session);
            const page = rows.slice(0, query.limit);
            const occupied = await RecurrenceOccurrence.find({ accountId, parentTransactionId: { $in: page.map((row) => row._id) } }, { parentTransactionId: 1 })
                .session(session)
                .lean();
            const occupiedIds = new Set(occupied.map((row) => String(row.parentTransactionId)));
            const categories = await Category.find({ accountId, _id: { $in: page.flatMap((row) => row.categoryId ?? []) } }, { name: 1 })
                .session(session)
                .lean();
            const categoryNames = new Map(categories.map((category) => [String(category._id), category.name]));
            const memberIdSet = new Set(memberIds.map(String));
            const members = await Member.find({ _id: { $in: page.flatMap((row) => (row.paidByMemberId && memberIdSet.has(String(row.paidByMemberId)) ? [row.paidByMemberId] : [])) } }, { name: 1 })
                .session(session)
                .lean();
            const memberNames = new Map(members.map((member) => [String(member._id), member.name]));
            const items = page.map((row) => ({
                id: String(row._id),
                title: row.title,
                type: row.type,
                status: row.status,
                amountMinor: row.amountMinor,
                month: row.month.toISOString(),
                bookDate: row.bookDate?.toISOString() ?? null,
                isFromSharedAccount: row.isFromSharedAccount,
                categoryName: categoryNames.get(String(row.categoryId)) ?? null,
                paidByName: memberNames.get(String(row.paidByMemberId)) ?? null,
                availability: occupiedIds.has(String(row._id)) || row.provenance?.currentAssignment ? 'assigned' : row.recurrenceId || row.isRecurring === true ? 'legacy' : 'available'
            }));
            const nextCursor = rows.length > query.limit ? Buffer.from(`${scope}:${offset + query.limit}`).toString('base64url') : null;
            return RecurrenceCandidatesSchema.parse({ target, items, nextCursor });
        },
        { readConcern: { level: 'snapshot' }, readPreference: 'primary' }
    );
}
