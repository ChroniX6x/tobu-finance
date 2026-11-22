import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { test } from 'node:test';
import { RecurrenceDetailSchema, RecurrenceHistorySchema, RecurrenceRevisionsSchema } from '@tobu/contracts/recurrence-mvp';
import { activityStack } from '../fixtures/activity-stack.mjs';

test('V11 detail, history, and revision GETs are account-scoped, truthful, paged, and write-free', { timeout: 300000 }, async (t) => {
    const s = await activityStack(t, { instant: '2026-11-15T12:00:00.000Z', enableV11Detail: true });
    const owner = await s.register('v11-owner');
    const outsider = await s.register('v11-outsider');
    const member = await s.expectCall(owner, 'POST', '/api/members', { name: 'V11 owner', userId: owner.userId }, 201);
    const account = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'V11 account', members: [{ memberId: member._id }] }, 201);
    const category = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'Housing' }, 201);
    const accountId = new ObjectId(account._id);
    const recurrenceId = new ObjectId();
    const revisionIds = [new ObjectId(), new ObjectId(), new ObjectId()];
    const revisionId = revisionIds[2];
    const at = new Date('2026-11-01T10:00:00.000Z');
    const config = {
        title: 'V11 rent',
        type: 'expense',
        expectedAmountMinor: 85000,
        categoryId: new ObjectId(category._id),
        source: 'shared',
        paidByMemberId: null,
        startMonth: '2026-09',
        intervalMonths: 1,
        dayOfMonth: null,
        notes: 'Read-only test note'
    };
    await s.db.collection('recurrence_roots').insertOne({ _id: recurrenceId, accountId, isActive: true, mutationVersion: 1, nextRevisionOrdinal: 4, currentRevisionId: revisionId, createdAt: at, updatedAt: at });
    for (const [index, id] of revisionIds.entries()) {
        await s.db.collection('recurrence_revisions').insertOne({ _id: id, accountId, recurrenceId, ordinal: index + 1, config, actorUserId: new ObjectId(owner.userId), createdAt: new Date(at.getTime() + index), discardedAt: null });
    }

    const seedOccurrence = async (occurrenceKey, resolution, status = null, bookDate = null) => {
        const occurrenceId = new ObjectId();
        const transactionId = status ? new ObjectId() : null;
        const assignment = { recurrenceId, occurrenceKey, sourceRevisionId: revisionId };
        if (status) {
            const origin = resolution === 'generated' ? 'generated' : 'manual';
            await s.db.collection('transactions').insertOne({
                _id: transactionId,
                accountId,
                title: 'V11 rent',
                categoryId: config.categoryId,
                type: 'expense',
                amountMinor: 85000,
                month: new Date(`${bookDate ? bookDate.slice(0, 7) : occurrenceKey}-01T00:00:00.000Z`),
                bookDate: bookDate ? new Date(`${bookDate}T00:00:00.000Z`) : null,
                status,
                isFromSharedAccount: true,
                paidByMemberId: null,
                parentTransactionId: null,
                recurrenceId,
                provenance: {
                    origin,
                    generatedFrom: origin === 'generated' ? assignment : null,
                    currentAssignment: assignment
                },
                createdAt: at,
                updatedAt: at
            });
        }
        await s.db.collection('recurrence_occurrences').insertOne({
            _id: occurrenceId,
            accountId,
            recurrenceId,
            occurrenceKey,
            sourceRevisionId: revisionId,
            resolution,
            parentTransactionId: transactionId
        });
    };
    await seedOccurrence('2026-06', 'intentionallyReleased');
    await seedOccurrence('2026-07', 'skipped');
    await seedOccurrence('2026-08', 'manualLinked', 'pending');
    await seedOccurrence('2026-09', 'generated', 'booked', '2026-09-17');
    await seedOccurrence('2026-10', 'generated', 'pending');
    await seedOccurrence('2026-11', 'skipped');
    await seedOccurrence('2026-12', 'generated', 'booked', '2026-12-02');

    const base = `/api/accounts/${account._id}/recurrences/${recurrenceId}`;
    const countSnapshot = async () => Promise.all(['events', 'recurrence_occurrences', 'transactions'].map((name) => s.db.collection(name).countDocuments({ accountId })));
    const before = await countSnapshot();
    const detail = RecurrenceDetailSchema.parse(await s.expectCall(owner, 'GET', base));
    assert.equal(detail.recurrence.currentRevision.config.notes, 'Read-only test note');
    assert.equal(detail.pendingCount, 2);
    assert.equal(detail.openTaskCount, 2);
    assert.equal(detail.nextDue?.occurrenceKey, '2027-01');
    assert.deepEqual(
        detail.recent.map((row) => row.occurrenceKey),
        ['2026-12', '2026-11', '2026-10', '2026-09', '2026-08']
    );
    assert.deepEqual(
        detail.upcoming.map((row) => [row.occurrenceKey, row.state]),
        [
            ['2026-11', 'skipped'],
            ['2027-01', 'planned'],
            ['2027-02', 'planned']
        ]
    );
    assert.equal(
        detail.upcoming.some((row) => row.occurrenceKey === '2026-12'),
        false,
        'persisted booking must not be duplicated as virtual'
    );

    const history = RecurrenceHistorySchema.parse(await s.expectCall(owner, 'GET', `${base}/history?status=booked`));
    assert.deepEqual(
        history.items.map((row) => row.occurrenceKey),
        ['2026-12', '2026-09']
    );
    const historyPage1 = RecurrenceHistorySchema.parse(await s.expectCall(owner, 'GET', `${base}/history?limit=2`));
    assert.equal(historyPage1.previousCursor, null);
    assert.ok(historyPage1.nextCursor);
    const historyPage2 = RecurrenceHistorySchema.parse(await s.expectCall(owner, 'GET', `${base}/history?limit=2&cursor=${encodeURIComponent(historyPage1.nextCursor)}`));
    assert.equal(historyPage2.previousCursor, null, 'the first-page predecessor is represented by a null cursor');
    assert.ok(historyPage2.nextCursor);
    const historyPage3 = RecurrenceHistorySchema.parse(await s.expectCall(owner, 'GET', `${base}/history?limit=2&cursor=${encodeURIComponent(historyPage2.nextCursor)}`));
    assert.equal(historyPage3.previousCursor, historyPage1.nextCursor, 'page 3 returns the cursor for page 2');
    const revisions = RecurrenceRevisionsSchema.parse(await s.expectCall(owner, 'GET', `${base}/revisions`));
    assert.deepEqual(
        revisions.items.map((item) => item.ordinal),
        [3, 2, 1]
    );
    assert.equal(revisions.items[0].config.title, 'V11 rent');
    const revisionPage1 = RecurrenceRevisionsSchema.parse(await s.expectCall(owner, 'GET', `${base}/revisions?limit=1`));
    assert.equal(revisionPage1.previousCursor, null);
    assert.ok(revisionPage1.nextCursor);
    const revisionPage2 = RecurrenceRevisionsSchema.parse(await s.expectCall(owner, 'GET', `${base}/revisions?limit=1&cursor=${encodeURIComponent(revisionPage1.nextCursor)}`));
    assert.equal(revisionPage2.previousCursor, null);
    assert.ok(revisionPage2.nextCursor);
    const revisionPage3 = RecurrenceRevisionsSchema.parse(await s.expectCall(owner, 'GET', `${base}/revisions?limit=1&cursor=${encodeURIComponent(revisionPage2.nextCursor)}`));
    assert.equal(revisionPage3.previousCursor, revisionPage1.nextCursor, 'page 3 returns the cursor for page 2');
    assert.deepEqual(await countSnapshot(), before, 'GET detail/history/revisions must not create events, occurrences, or transactions');

    assert.equal((await s.call(outsider.token, 'GET', base)).status, 404);
    assert.equal((await s.call(owner.token, 'GET', `/api/accounts/${account._id}/recurrences/${new ObjectId()}`)).status, 404);
    assert.equal((await s.call(owner.token, 'GET', `${base}/history?cursor=not-a-cursor`)).status, 400);
    await s.db.collection('recurrence_revisions').updateOne({ _id: revisionId }, { $set: { 'config.categoryId': new ObjectId() } });
    assert.equal((await s.call(owner.token, 'GET', base)).status, 409, 'missing/cross-account category is reported as incomplete domain data');
    const brokenRecurrenceId = new ObjectId();
    const brokenRevisionId = new ObjectId();
    await s.db.collection('recurrence_roots').insertOne({ _id: brokenRecurrenceId, accountId, isActive: true, mutationVersion: 1, nextRevisionOrdinal: 2, currentRevisionId: brokenRevisionId, createdAt: at, updatedAt: at });
    await s.db.collection('recurrence_revisions').insertOne({
        _id: brokenRevisionId,
        accountId,
        recurrenceId: brokenRecurrenceId,
        ordinal: 1,
        config: { ...config, title: 'Incomplete parent reference' },
        actorUserId: new ObjectId(owner.userId),
        createdAt: at,
        discardedAt: null
    });
    await s.db
        .collection('recurrence_occurrences')
        .insertOne({ _id: new ObjectId(), accountId, recurrenceId: brokenRecurrenceId, occurrenceKey: '2026-10', sourceRevisionId: brokenRevisionId, resolution: 'generated', parentTransactionId: new ObjectId() });
    const response = await s.call(owner.token, 'GET', `/api/accounts/${account._id}/recurrences/${brokenRecurrenceId}`);
    assert.equal(response.status, 409);
    assert.equal(response.json.code, 'INVALID_STATE');
});
