import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import { activityStack } from '../fixtures/activity-stack.mjs';

test('V14 books the generated parent in its actual month and retains the source slot', { timeout: 300000 }, async (t) => {
    const apiAppName = 'v14-booking-integration';
    const s = await activityStack(t, { instant: '2026-10-15T12:00:00.000Z', enableV08: true, enableD07: true, enableV11Detail: true, apiAppName });
    const owner = await s.register('v14-booking-owner');
    const member = await s.expectCall(owner, 'POST', '/api/members', { name: 'V14 owner', userId: owner.userId }, 201);
    const payer = await s.expectCall(owner, 'POST', '/api/members', { name: 'V14 payer' }, 201);
    const account = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'V14 account', members: [{ memberId: member._id }, { memberId: payer._id }] }, 201);
    const category = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'V14 category' }, 201);
    const config = { title: 'Variable V14 bill', type: 'expense', expectedAmountMinor: 0, categoryId: category._id, source: 'shared', paidByMemberId: null, startMonth: '2026-10', intervalMonths: 1, dayOfMonth: null, notes: null };
    const created = await s.expectCall(owner, 'POST', `/api/accounts/${account._id}/recurrences`, { config, currentChoice: 'create', commandId: randomUUID() }, 201);
    const parentId = created.occurrence.parent.id;
    const path = `/api/transactions/${parentId}`;
    const day = '2026-11-03T00:00:00.000Z';
    const tx = s.db.collection('transactions');
    const slots = s.db.collection('recurrence_occurrences');
    const revisions = s.db.collection('recurrence_revisions');
    const recurrenceId = new ObjectId(created.recurrence.id);
    const slotBefore = await slots.findOne({ recurrenceId });
    const revisionBefore = await revisions.findOne({ recurrenceId });
    const before = await s.snapshot();
    const zero = await s.call(owner.token, 'PATCH', path, { status: 'booked', bookDate: day });
    assert.equal(zero.status, 422);
    assert.equal(zero.json.error, 'GENERATED_BOOKING_REQUIRES_AMOUNT');
    assert.deepEqual(await s.snapshot(), before);

    await s.expectCall(owner, 'PATCH', path, { amountMinor: 1600 }, 200);
    const child = await s.expectCall(
        owner,
        'POST',
        '/api/transactions',
        {
            accountId: account._id,
            parentTransactionId: parentId,
            title: 'Split part',
            type: 'expense',
            categoryId: category._id,
            status: 'pending',
            isFromSharedAccount: true,
            month: '2026-10',
            amountMinor: 700
        },
        201
    );
    const monthView = (month) => s.expectCall(owner, 'GET', `/api/accounts/${account._id}/month-view?month=${month}`);
    assert.equal((await monthView('2026-10')).kpis.totalSpentMinor, 0);
    const rollbackBefore = await s.snapshot();
    const adminDb = s.client.db('admin');
    await adminDb.command({ configureFailPoint: 'failCommand', mode: { times: 1 }, data: { failCommands: ['commitTransaction'], errorCode: 8, appName: apiAppName } });
    try {
        assert.equal((await s.call(owner.token, 'PATCH', path, { status: 'booked', bookDate: day })).status, 500);
    } finally {
        await adminDb.command({ configureFailPoint: 'failCommand', mode: 'off' });
    }
    assert.deepEqual(await s.snapshot(), rollbackBefore);
    const result = await s.expectCall(owner, 'PATCH', path, { status: 'booked', bookDate: day }, 200);
    assert.equal(result.month, '2026-11-01T00:00:00.000Z');
    const split = await tx.findOne({ _id: new ObjectId(child._id) });
    assert.equal(split.status, 'booked');
    assert.equal(split.bookDate.toISOString(), day);
    assert.equal(split.month.toISOString(), result.month);
    assert.equal(split.provenance, undefined);
    assert.equal((await monthView('2026-10')).kpis.totalSpentMinor, 0);
    assert.equal((await monthView('2026-11')).kpis.totalSpentMinor, 1600);
    await s.expectCall(owner, 'PATCH', path, { isFromSharedAccount: false, paidByMemberId: payer._id }, 200);
    const november = await monthView('2026-11');
    assert.equal(november.kpis.totalSpentMinor, 1600);
    assert.equal(november.members.find((item) => item.id === payer._id).privateAdvancesMinor, 1600);
    const lateSplit = await s.expectCall(
        owner,
        'POST',
        '/api/transactions',
        {
            accountId: account._id,
            parentTransactionId: parentId,
            title: 'Late split',
            categoryId: category._id,
            type: 'expense',
            status: 'pending',
            isFromSharedAccount: false,
            paidByMemberId: payer._id,
            month: '2026-11',
            bookDate: day,
            amountMinor: 200
        },
        201
    );
    assert.equal(lateSplit.status, 'booked');
    assert.equal((await monthView('2026-11')).kpis.totalSpentMinor, 1600);
    assert.deepEqual(await slots.find({ recurrenceId }).toArray(), [slotBefore]);
    assert.deepEqual(await revisions.find({ recurrenceId }).toArray(), [revisionBefore]);
    const query = `/api/transactions?accountId=${account._id}&transactionId=${parentId}`;
    const list = await s.expectCall(owner, 'GET', query, undefined, 200);
    assert.deepEqual(list.items[0].generatedBooking, { title: config.title, recurrenceId: recurrenceId.toHexString(), sourceRevisionId: String(revisionBefore._id), occurrenceKey: '2026-10', requiresPositiveAmount: true });
    await s.expectCall(owner, 'PATCH', path, { status: 'booked', bookDate: day }, 200);
    const events = await s.db
        .collection('events')
        .find({ accountId: new ObjectId(account._id), code: { $in: ['transaction.booked', 'recurrence.booked'] } })
        .toArray();
    assert.deepEqual(
        events.map((event) => event.code),
        ['transaction.booked']
    );
    assert.equal(String(events[0].actor.userId), owner.userId);
    const correction = await s.db.collection('events').findOne({ accountId: new ObjectId(account._id), code: 'transaction.updated', 'params.changedFields': 'paidByMemberId' });
    assert.equal(String(correction.actor.userId), owner.userId);

    const accountPath = `/api/accounts/${account._id}`;
    const overviewBefore = await s.expectCall(owner, 'GET', `${accountPath}/overview`);
    const income = await s.expectCall(
        owner,
        'POST',
        `${accountPath}/recurrences`,
        {
            config: { ...config, title: 'Private income', type: 'income', source: 'private', paidByMemberId: payer._id, expectedAmountMinor: 900 },
            currentChoice: 'create',
            commandId: randomUUID()
        },
        201
    );
    assert.equal((await monthView('2026-10')).kpis.totalPaidMinor, 0);
    const incomePath = `/api/transactions/${income.occurrence.parent.id}`;
    await s.expectCall(owner, 'PATCH', incomePath, { bookDate: '2026-10-23T00:00:00.000Z' }, 200);
    await s.expectCall(owner, 'PATCH', incomePath, { status: 'booked' }, 200);
    const overview = await s.expectCall(owner, 'GET', `${accountPath}/overview`);
    assert.equal(overview.account.currentBalanceMinor, overviewBefore.account.currentBalanceMinor);
    assert.equal(overview.charts.incomeVsExpenseMinor.incomeMinor, 900);
    assert.equal((await monthView('2026-10')).members.find((item) => item.id === payer._id).paidAmountMinor, 900);

    const ordinary = {
        accountId: account._id,
        title: 'Legacy split example',
        categoryId: category._id,
        type: 'expense',
        isFromSharedAccount: true,
        bookDate: '2026-10-23T00:00:00.000Z'
    };
    const pendingParent = await s.expectCall(owner, 'POST', '/api/transactions', { ...ordinary, status: 'pending', amountMinor: 300 }, 201);
    await s.expectCall(owner, 'POST', '/api/transactions', { ...ordinary, parentTransactionId: pendingParent._id, status: 'booked', amountMinor: 100 }, 201);
    const mixedOverview = await s.expectCall(owner, 'GET', `${accountPath}/overview`);
    assert.equal(mixedOverview.charts.incomeVsExpenseMinor.expenseMinor, 100);
    const october = await monthView('2026-10');
    assert.equal(october.kpis.totalSpentMinor, 100);
    assert.equal(october.categories.find((item) => item.id === category._id).spentMinor, 100);

    // Fixture represents a discarded revision that is still referenced by an already booked occurrence.
    const replacementRevision = new ObjectId();
    await revisions.insertOne({ ...revisionBefore, _id: replacementRevision, ordinal: 2, config: { ...revisionBefore.config, expectedAmountMinor: 2000, dayOfMonth: 22 } });
    await revisions.updateOne({ _id: revisionBefore._id }, { $set: { discardedAt: new Date('2026-10-15T12:00:00.000Z') } });
    await s.db.collection('recurrence_roots').updateOne({ _id: recurrenceId }, { $set: { currentRevisionId: replacementRevision, nextRevisionOrdinal: 3 } });
    const beforeHistory = await s.snapshot();
    const history = await s.expectCall(owner, 'GET', `${accountPath}/recurrences/${recurrenceId}/history?status=booked`);
    assert.equal(history.totalCount, 1);
    const [historical] = history.items;
    assert.deepEqual(historical.planned, { amountMinor: 0, dueDate: null, revisionOrdinal: 1 });
    assert.equal(historical.occurrenceKey, '2026-10');
    assert.equal(historical.sourceRevisionId, String(revisionBefore._id));
    assert.equal(historical.parent.id, parentId);
    assert.equal(historical.parent.bookDate, day);
    assert.equal(historical.parent.month, '2026-11-01T00:00:00.000Z');
    const activity = await s.expectCall(owner, 'GET', `${accountPath}/activity?code=transaction.booked&subjectKind=transaction&subjectId=${parentId}`);
    assert.equal(activity.items.length, 1);
    assert.equal(activity.items[0].subject.id, historical.parent.id);
    assert.equal(activity.items[0].actor.kind, 'user');
    assert.equal(activity.items[0].actor.memberId, member._id);
    assert.deepEqual(await s.snapshot(), beforeHistory);
});
