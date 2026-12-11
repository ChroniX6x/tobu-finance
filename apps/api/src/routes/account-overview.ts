import { Router } from 'express';
import { Types } from 'mongoose';
import { DateTime } from 'luxon';

import Account from '../models/Account.js';
import { accountCalendar } from '../services/account-time-zone.js';
import { requireAccountAccess } from '../auth/account-access.js';
import Member from '../models/Member.js';
import Transaction from '../models/Transaction.js';
import { splitAmounts } from '../lib/transaction-split-totals.js';
import AccountBalance from '../models/AccountBalance.js';
import Category from '../models/Category.js';
import CategoryBudget from '../models/CategoryBudget.js';
import MemberIncome from '../models/MemberIncome.js';
import CarryOver from '../models/CarryOver.js';
import ContributionRule from '../models/ContributionRule.js';

import { toMonthAnchorISO, monthRangeFromISO, lastNMonthAnchorsISO, forwardFill } from '../utils/date.js';
import { now as clockNow } from '../lib/clock.js';
import { activeInMonthFilter } from '../lib/month.js';
import { round1, linRegForecastNext } from '../utils/math.js';
import { incomeWeights, distribute, type Dist } from '../utils/contrib.js';
import { buildInsights } from '../services/insights.js';
import { ActivityReadError, readAccountActivity, previewActivity } from '../services/activity-read.js';
import { recurrenceInteropEnabled } from '../config/recurrence-features.js';
import { groupRecurrenceAttention, readRecurrenceBookings } from '../services/recurrence-insights.js';

const r = Router();

r.get('/:id/overview', async (req, res) => {
    const { id } = req.params;
    if (!/^[a-f\d]{24}$/i.test(id)) return res.status(400).json({ error: 'INVALID_ID' });

    if (!(await requireAccountAccess(req, res, id))) return;
    const account = await Account.findById(id).lean();
    if (!account) return res.sendStatus(404);

    const accountId = new Types.ObjectId(id);
    const historyMonths = account.settings?.dashboard?.historyMonths ?? 6;
    const topK = account.settings?.dashboard?.topKCategories ?? 5;
    const lowForecast = account.settings?.alerts?.lowBalanceForecastMinor ?? 100_000;
    const carryoverLarge = account.settings?.alerts?.carryoverLargeMinor ?? 10_000;

    // current month (ISO month anchor, UTC; the clock can be frozen in tests only)
    const now = DateTime.fromJSDate(clockNow(), { zone: 'utc' });
    const currentMonth = accountCalendar(account, now.toJSDate()).currentMonth;
    const currentMonthISO = toMonthAnchorISO(currentMonth);
    const { start: curStart, end: curEnd } = monthRangeFromISO(currentMonthISO);

    // Mitglieder
    const memberIds = (account.members ?? []).map((m: unknown) => {
        const mm = m as { memberId: unknown };
        return String(mm.memberId as unknown as string);
    });
    const roleByMember: Record<string, 'owner' | 'member' | undefined> = {};
    for (const m of account.members ?? []) {
        const mm = m as { memberId: unknown; role?: 'owner' | 'member' };
        roleByMember[String(mm.memberId as string)] = mm.role ?? 'member';
    }

    const memberDocs = await Member.find({ _id: { $in: memberIds.map((x) => new Types.ObjectId(x)) } }, { name: 1, avatar: 1 }).lean();
    const memberNameById: Record<string, string | null> = {};
    const memberAvatarById: Record<string, string | null> = {};
    for (const m of memberDocs) {
        memberNameById[String(m._id)] = (m as { name?: string | null }).name ?? null;
        memberAvatarById[String(m._id)] = (m as { avatar?: string | null }).avatar ?? null;
    }

    // History Labels
    const labelsISO = lastNMonthAnchorsISO(historyMonths, curStart);
    const firstISO = labelsISO[0];
    const lastISO = labelsISO[labelsISO.length - 1];
    if (!firstISO || !lastISO) throw new Error('Account history must contain at least one month');

    const today = now.toJSDate();

    // Balances für History-Chart (nur im Fenster)
    const balances = await AccountBalance.find(
        {
            accountId,
            month: { $gte: new Date(firstISO), $lt: monthRangeFromISO(lastISO).end }
        },
        { month: 1, closingBalanceMinor: 1 }
    ).lean();

    const byISO: Record<string, number | undefined> = {};
    for (const b of balances) {
        const iso = toMonthAnchorISO((b as { month: Date }).month);
        byISO[iso] = Number((b as { closingBalanceMinor?: number }).closingBalanceMinor ?? 0);
    }

    const historyData = forwardFill(labelsISO, byISO);

    // Letzter verlässlicher Stand – separat abfragen, unabhängig vom History-Fenster
    // Wichtig: Limitierung auf historyMonths würde ältere, aber gültige Salden ignorieren
    const lastReliable = await AccountBalance.findOne({ accountId, month: { $lte: curStart } }, { month: 1, closingBalanceMinor: 1 })
        .sort({ month: -1 })
        .lean();

    const currentBalanceMinor = lastReliable ? Number((lastReliable as { closingBalanceMinor?: number }).closingBalanceMinor ?? 0) : 0;
    const reliableMonth = lastReliable ? toMonthAnchorISO((lastReliable as { month: Date }).month) : currentMonthISO;

    // Staleness berechnen
    const reliableMonthDate = new Date(reliableMonth);
    const y = reliableMonthDate.getUTCFullYear();
    const m = reliableMonthDate.getUTCMonth();
    const endOfReliableMonth = new Date(Date.UTC(y, m + 1, 0, 23, 59, 59, 999));
    const stalenessDays = Math.floor((today.getTime() - endOfReliableMonth.getTime()) / (1000 * 60 * 60 * 24));
    const stalenessThreshold = account.settings?.alerts?.stalenessDays ?? 30;
    const isStale = stalenessDays > stalenessThreshold;

    // Fehlende Monate
    const missingMonths = labelsISO.filter((iso) => byISO[iso] === undefined);

    const prevBalance = historyData.length > 1 ? historyData[historyData.length - 2] : 0;
    const balanceChangePct = prevBalance ? round1(((currentBalanceMinor - prevBalance) / prevBalance) * 100) : 0;
    const forecast = linRegForecastNext(historyData);

    // Income vs Expense (booked, current month)
    const booked = await Transaction.find({ accountId, month: { $gte: curStart, $lt: curEnd }, status: 'booked' }, { type: 1, amountMinor: 1, categoryId: 1, paidByMemberId: 1, parentTransactionId: 1 }).lean();
    const bookedAmounts = splitAmounts(booked);
    const sumByType: Record<string, number> = {};
    const paidByMember: Record<string, number> = {};
    for (const { row: tx, allocatedToParent } of bookedAmounts) {
        if (allocatedToParent) continue;
        sumByType[tx.type] = (sumByType[tx.type] ?? 0) + tx.amountMinor;
        if (tx.type === 'income' && tx.paidByMemberId) {
            const memberId = String(tx.paidByMemberId);
            paidByMember[memberId] = (paidByMember[memberId] ?? 0) + tx.amountMinor;
        }
    }
    const incomeSum = sumByType['income'] ?? 0;
    const expenseSum = sumByType['expense'] ?? 0;

    // Top categories (booked expenses in current month)
    const spentByCategory = new Map<string, number>();
    for (const { row, amountMinor } of bookedAmounts) {
        if (row.type !== 'expense' || !row.categoryId || amountMinor === 0) continue;
        const key = String(row.categoryId);
        spentByCategory.set(key, (spentByCategory.get(key) ?? 0) + amountMinor);
    }
    const expensesByCat = Array.from(spentByCategory, ([_id, sum]) => ({ _id, sum }));
    const topAgg = [...expensesByCat].sort((a, b) => b.sum - a.sum || a._id.localeCompare(b._id)).slice(0, topK);
    const catIds = topAgg.map((x) => x._id);
    const cats = await Category.find({ _id: { $in: catIds }, accountId }, { name: 1 }).lean();
    const catNameById: Record<string, string | null> = {};
    for (const c of cats) catNameById[String(c._id)] = (c as { name?: string | null }).name ?? null;
    const topCategories = (topAgg as Array<{ _id: unknown; sum?: number }>).map((x) => ({
        name: catNameById[String(x._id)] ?? null,
        sum: x.sum ?? 0
    }));

    // Pending recurring (current month)
    const recurrenceBookings = recurrenceInteropEnabled ? await readRecurrenceBookings(req, id) : undefined;
    const pendingLegacyCount = await Transaction.countDocuments({
        accountId,
        month: { $gte: curStart, $lt: curEnd },
        status: 'pending',
        recurrenceId: { $ne: null },
        ...(recurrenceBookings ? { parentTransactionId: null, 'provenance.currentAssignment': null } : {})
    });
    const pendingRecurringCount = pendingLegacyCount + (recurrenceBookings?.links.filter((booking) => booking.occurrenceKey === currentMonth).length ?? 0);

    // Contribution rules active this month
    const rules = await ContributionRule.find({
        accountId,
        ...activeInMonthFilter(curStart, curEnd)
    }).lean();

    const addRules = (rules as Array<{ type?: string; amountMinor?: number }>).filter((r) => r.type === 'additional');
    const topupRules = (rules as Array<{ type?: string; amountMinor?: number }>).filter((r) => r.type === 'topup');
    const extraContribCount = addRules.length + topupRules.length;
    const extraContribSumMinor = addRules.reduce((a, r) => a + (r.amountMinor ?? 0), 0) + topupRules.reduce((a, r) => a + (r.amountMinor ?? 0), 0);

    // Incomes active in current month (for proRataIncome)
    const incomes = await MemberIncome.find(
        {
            accountId,
            ...activeInMonthFilter(curStart, curEnd)
        },
        { memberId: 1, amountMinor: 1 }
    ).lean();

    const incomeByMember: Record<string, number> = {};
    for (const m of incomes) {
        const k = String((m as { memberId: unknown }).memberId);
        const amt = Number((m as { amountMinor?: number }).amountMinor ?? 0);
        incomeByMember[k] = (incomeByMember[k] ?? 0) + amt;
    }

    const incWeights = incomeWeights(memberIds, incomeByMember);

    // monthlyDue per member
    const ensureDist = (r: unknown): Dist => {
        const d = (r as { distribution?: { mode?: string; memberId?: unknown; customSplit?: Array<{ memberId: unknown; split?: number }> } }).distribution ?? {};
        if (d.mode === 'perMember') return { mode: 'perMember', memberId: String(d.memberId ?? '') };
        if (d.mode === 'customSplit') {
            const cs = (d.customSplit ?? []).map((s) => ({ memberId: String(s.memberId ?? ''), split: Number(s.split ?? 0) }));
            return { mode: 'customSplit', customSplit: cs };
        }
        return { mode: 'proRataIncome' };
    };
    const addTo = (dst: Record<string, number>, partial: Record<string, number>): void => {
        for (const k of Object.keys(partial)) dst[k] = (dst[k] ?? 0) + (partial[k] ?? 0);
    };

    const dueByMember: Record<string, number> = {};
    for (const r0 of rules) {
        const amount = Number((r0 as { amountMinor?: number }).amountMinor ?? 0);
        if (!amount) continue;
        const part = distribute(amount, ensureDist(r0), memberIds, incWeights);
        addTo(dueByMember, part);
    }

    const members = memberIds.map((mid) => {
        const monthlyDue = dueByMember[mid] ?? 0;
        const paidAmount = paidByMember[mid] ?? 0;
        return {
            id: mid,
            name: memberNameById[mid] ?? null,
            role: roleByMember[mid],
            avatar: memberAvatarById[mid] ?? null,
            monthlyDueMinor: monthlyDue,
            paidAmountMinor: paidAmount,
            paid: paidAmount >= monthlyDue
        };
    });

    // budgets check
    const budgets = await CategoryBudget.find(
        {
            accountId,
            ...activeInMonthFilter(curStart, curEnd)
        },
        { categoryId: 1, amountMinor: 1 }
    ).lean();

    const budgetByCat: Record<string, number | undefined> = {};
    for (const b of budgets) budgetByCat[String((b as { categoryId: unknown }).categoryId)] = Number((b as { amountMinor?: number }).amountMinor ?? 0);

    const overBudget: Array<{ categoryId: string; categoryName: string | null; actualMinor: number; budgetMinor: number }> = [];
    const missingBudget: Array<{ categoryId: string; categoryName: string | null; actualMinor: number }> = [];

    for (const e of expensesByCat as Array<{ _id: unknown; sum?: number }>) {
        const catId = String(e._id);
        const spent = e.sum ?? 0;
        const budget = budgetByCat[catId];
        const catName = catNameById[catId] ?? null;
        if (typeof budget !== 'number') {
            missingBudget.push({ categoryId: catId, categoryName: catName, actualMinor: spent });
        } else if (spent > budget) {
            overBudget.push({ categoryId: catId, categoryName: catName, actualMinor: spent, budgetMinor: budget });
        }
    }

    // carryovers (current month)
    const carryovers = await CarryOver.find({ accountId, month: { $gte: curStart, $lt: curEnd } }, { memberId: 1, amountMinor: 1 }).lean();

    // insights
    const openDues = members.filter((m: any) => !m.paid).map((m: any) => ({ memberId: m.id, monthlyDueMinor: m.monthlyDueMinor, paidAmountMinor: m.paidAmountMinor }));
    const insights = buildInsights({
        accountId: String(accountId),
        currentMonthISO,
        pendingRecurringCount,
        ...(recurrenceBookings ? { recurrenceAttention: groupRecurrenceAttention(recurrenceBookings.links, recurrenceBookings.titles, currentMonth) } : {}),
        extraContribCount,
        extraContribSumMinor,
        forecastMinor: forecast,
        thresholdForecastMinor: lowForecast,
        carryovers: (carryovers as Array<{ memberId?: unknown; amountMinor?: number }>).map((c) => ({
            memberId: c.memberId ? String(c.memberId) : null,
            amountMinor: Number(c.amountMinor ?? 0)
        })),
        carryoverLargeMinor: carryoverLarge,
        overBudget,
        missingBudget,
        openDues
    });

    // Same decoder, actor mapping, privacy projection and keyset order as the full activity page.
    let timeline;
    try {
        timeline = previewActivity(await readAccountActivity(req, id, { limit: 20 }));
    } catch (error) {
        if (error instanceof ActivityReadError && error.status === 404) return res.sendStatus(404);
        return res.status(error instanceof ActivityReadError ? error.status : 503).json({ error: error instanceof ActivityReadError ? error.code : 'ACTIVITY_UNAVAILABLE' });
    }

    res.json({
        account: {
            id: String(accountId),
            name: (account as { name?: string | null }).name ?? null,
            currentMonth: reliableMonth,
            currentBalanceMinor,
            stalenessDays,
            isStale,
            missingMonths,
            balanceChangePct,
            forecastMinor: forecast,
            warning: forecast < lowForecast ? 'Forecast unter Schwellenwert' : null
        },
        members,
        quickStats: {
            openDuesCount: openDues.length,
            pendingRecurringCount,
            extraContributionsCount: extraContribCount,
            extraContributionsSumMinor: extraContribSumMinor,
            warningsCount: insights.filter((i) => i.kind === 'warning' || i.kind === 'critical').length
        },
        charts: {
            history: { labels: labelsISO, data: historyData },
            incomeVsExpenseMinor: { incomeMinor: incomeSum, expenseMinor: expenseSum },
            topCategories: topCategories.map((tc) => ({ name: tc.name, sumMinor: tc.sum }))
        },
        insights,
        timeline
    });
});

export default r;
