import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { RecurrenceCandidatesQuerySchema } from '@tobu/contracts/recurrence-mvp';
import { ObjectId } from 'mongodb';
import { buildCandidatePipeline } from '../../dist/src/services/recurrence-candidates.js';
import { activityStack } from '../fixtures/activity-stack.mjs';

test('V19 ranks and pages only same-account manual parents, and all search paths are read-only', { timeout: 300000 }, async (t) => {
    const s = await activityStack(t, { instant: '2026-11-15T12:00:00.000Z', enableV08: true, enableV11Detail: true, enableV19Candidates: true });
    const owner = await s.register('v19-owner');
    const other = await s.register('v19-other');
    const account = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'V19 account' }, 201);
    const foreign = await s.expectCall(other, 'POST', '/api/accounts', { name: 'Foreign V19 account' }, 201);
    const aid = new ObjectId(account._id);
    const category = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'Electricity' }, 201);
    const otherCategory = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'Utility reconciliation' }, 201);
    const payeeId = account.members[0].memberId;
    const createTemplate = (title, when) =>
        s.expectCall(
            owner,
            'POST',
            `/api/accounts/${account._id}/recurrences`,
            {
                config: { title, expectedAmountMinor: 8000, type: 'expense', categoryId: category._id, source: 'shared', paidByMemberId: null, startMonth: '2026-10', intervalMonths: 1, dayOfMonth: 31, notes: null },
                currentChoice: when,
                commandId: randomUUID()
            },
            201
        );
    const template = await createTemplate('Power (A+B)', 'create');
    const recurrenceId = template.recurrence.id;
    const root = new ObjectId(recurrenceId);
    const pathFor = (month, accountId = account._id, recurrence = recurrenceId) => `/api/accounts/${accountId}/recurrences/${recurrence}/occurrences/${month}/link-candidates`;
    const path = pathFor('2026-11');
    const createTx = (user, accountId, title, amountMinor, day, extra = {}) =>
        s.expectCall(
            user,
            'POST',
            '/api/transactions',
            {
                accountId,
                title,
                status: 'booked',
                amountMinor,
                type: 'expense',
                bookDate: `${day}T00:00:00.000Z`,
                isFromSharedAccount: true,
                ...extra
            },
            201
        );
    const closest = await createTx(owner, account._id, 'Power (A+B)', 8000, '2026-11-01', { categoryId: category._id });
    const tie = await createTx(owner, account._id, 'Power (A+B)', 8000, '2026-11-01', { categoryId: category._id });
    const different = await createTx(owner, account._id, 'Annual reconciliation', 9450, '2026-03-03', { categoryId: otherCategory._id, isFromSharedAccount: false, paidByMemberId: payeeId });
    const assigned = await createTx(owner, account._id, 'Already assigned', 7900, '2026-11-04');
    await createTx(owner, account._id, 'Excluded split', 120, '2026-11-01', { parentTransactionId: closest._id, categoryId: category._id });
    await createTx(other, foreign._id, 'Foreign candidate', 8000, '2026-11-01');
    const member = await s.db.collection('members').findOne({ userId: new ObjectId(other.userId) });
    const accounts = s.db.collection('accounts');
    const pending = template.occurrence.parent.id;
    const revisions = s.db.collection('recurrence_revisions');
    const source = await revisions.findOne({ recurrenceId: root });
    const beforeOpen = await s.snapshot();
    assert.equal((await s.expectCall(owner, 'GET', pathFor('2026-10'))).target.state, 'open');
    assert.equal((await s.call(other.token, 'GET', path)).status, 404);
    assert.deepEqual(await s.snapshot(), beforeOpen);
    // A real booked parent already fulfilling another month is shown as occupied.
    const assignment = { recurrenceId: root, occurrenceKey: '2026-10', sourceRevisionId: source._id };
    await s.db.collection('transactions').updateOne({ _id: new ObjectId(assigned._id) }, { $set: { provenance: { origin: 'manual', generatedFrom: null, currentAssignment: assignment } } });
    await s.db.collection('recurrence_occurrences').insertOne({ accountId: aid, ...assignment, resolution: 'manualLinked', parentTransactionId: new ObjectId(assigned._id) });
    await accounts.updateOne({ _id: aid }, { $push: { members: { memberId: member._id, role: 'member' } } });
    const baseline = await s.snapshot();

    const first = await s.expectCall(owner, 'GET', `${path}?limit=1`);
    const second = await s.expectCall(owner, 'GET', `${path}?limit=1&cursor=${encodeURIComponent(first.nextCursor)}`);
    assert.deepEqual([first.items[0].id, second.items[0].id], [closest._id, tie._id].sort());
    assert.equal(first.target.state, 'generatedPending');
    assert.equal(first.target.pending.id, pending);
    assert.equal(first.target.dueDate, '2026-11-30');
    assert.equal(first.items[0].availability, 'available');
    assert.equal((await s.call(owner.token, 'GET', `${path}?limit=1&mode=search&cursor=${encodeURIComponent(first.nextCursor)}`)).status, 400);
    const free = await s.expectCall(other, 'GET', `${path}?mode=search&q=annual&amountMinor=9450&categoryId=${otherCategory._id}&bookDate=2026-03-03`);
    assert.deepEqual(
        free.items.map((row) => row.id),
        [different._id]
    );
    assert.equal(free.items[0].categoryName, otherCategory.name);
    assert.equal(free.items[0].isFromSharedAccount, false);
    assert.ok(free.items[0].paidByName);
    assert.equal((await s.expectCall(owner, 'GET', `${path}?mode=search&q=assigned`)).items[0].availability, 'assigned');
    for (const q of ['Excluded split', 'Foreign candidate', '[a-z]+', 'no match']) {
        assert.deepEqual((await s.expectCall(owner, 'GET', `${path}?mode=search&q=${encodeURIComponent(q)}`)).items, []);
    }
    assert.equal((await s.expectCall(owner, 'GET', pathFor('2026-10'))).target.state, 'filled');
    assert.equal((await s.expectCall(owner, 'GET', pathFor('2026-12'))).target.state, 'unavailable');
    assert.equal(await s.expectCall(owner, 'GET', pathFor('2026-10', account._id, String(new ObjectId())), undefined, 404), undefined);
    assert.equal((await s.call(owner.token, 'GET', pathFor('2026-11', foreign._id))).status, 404);
    assert.equal((await s.call(other.token, 'GET', pathFor('2026-11', foreign._id))).status, 404);
    const view = await s.expectCall(owner, 'GET', `/api/accounts/${account._id}/recurrences/${recurrenceId}/history`);
    assert.equal(view.candidateSearchEnabled, true);
    assert.deepEqual(await s.snapshot(), baseline);

    for (const filters of [{ mode: 'suggestions' }, { mode: 'search', q: 'annual', fromMonth: '2026-03', toMonth: '2026-03' }]) {
        const query = RecurrenceCandidatesQuerySchema.parse(filters);
        const pipeline = buildCandidatePipeline(aid, first.target, query, 0);
        const explain = await s.db.collection('transactions').aggregate(pipeline).explain('queryPlanner');
        const planner = explain.queryPlanner ?? explain.stages?.find((stage) => stage.$cursor)?.$cursor.queryPlanner;
        assert.ok(planner, query.mode);
        assert.match(JSON.stringify(planner.winningPlan), /IXSCAN/, query.mode);
    }
});
