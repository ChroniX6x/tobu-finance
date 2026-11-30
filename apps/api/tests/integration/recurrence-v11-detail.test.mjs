import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { test } from 'node:test';
import { RecurrenceDetailSchema, RecurrenceHistorySchema, RecurrenceRevisionsSchema } from '@tobu/contracts/recurrence-mvp';
import { activityStack } from '../fixtures/activity-stack.mjs';

test('V11 detail, history, and revision GETs are account-scoped, truthful, paged, and write-free', { timeout: 300000 }, async (t) => {
    const s = await activityStack(t, { instant: '2026-11-15T12:00:00.000Z', enableV11Detail: true });
    const owner = await s.register('v11-owner');
    const outsider = await s.register('v11-outsider');
    const reader = await s.register('v17-reader');
    const member = await s.expectCall(owner, 'POST', '/api/members', { name: 'V11 owner', userId: owner.userId }, 201);
    const account = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'V11 account', members: [{ memberId: member._id }] }, 201);
    const category = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'Housing' }, 201);
    const accountId = new ObjectId(account._id);
    const readerMember = await s.expectCall(reader, 'POST', '/api/members', { name: 'Lesendes Mitglied', userId: reader.userId }, 201);
    await s.db.collection('accounts').updateOne({ _id: accountId }, { $push: { members: { memberId: new ObjectId(readerMember._id), role: 'member' } } });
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
        await s.db.collection('recurrence_revisions').insertOne({
            _id: id,
            accountId,
            recurrenceId,
            ordinal: index + 1,
            config: index === 0 ? { ...config, expectedAmountMinor: 42000, dayOfMonth: 31 } : index === 1 ? { ...config, expectedAmountMinor: 80000 } : config,
            actorUserId: new ObjectId(owner.userId),
            createdAt: new Date(at.getTime() + index),
            discardedAt: index === 0 ? at : null
        });
    }

    const seedOccurrence = async (occurrenceKey, resolution, status = null, bookDate = null, sourceRevisionId = revisionId) => {
        const occurrenceId = new ObjectId();
        const transactionId = status ? new ObjectId() : null;
        const assignment = { recurrenceId, occurrenceKey, sourceRevisionId };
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
            sourceRevisionId,
            resolution,
            parentTransactionId: transactionId
        });
    };
    await seedOccurrence('2026-06', 'intentionallyReleased');
    await seedOccurrence('2026-07', 'skipped');
    await seedOccurrence('2026-08', 'manualLinked', 'pending');
    await seedOccurrence('2026-09', 'generated', 'booked', '2026-10-17', revisionIds[0]);
    await seedOccurrence('2026-10', 'generated', 'pending');
    await seedOccurrence('2026-11', 'skipped');
    await seedOccurrence('2026-12', 'generated', 'booked', '2026-12-02');
    for (const year of [2024, 2025]) {
        for (let month = 1; month <= 12; month++) await seedOccurrence(`${year}-${String(month).padStart(2, '0')}`, 'skipped');
    }

    const base = `/api/accounts/${account._id}/recurrences/${recurrenceId}`;
    const originalRevisions = await s.db.collection('recurrence_revisions').find({ recurrenceId }).sort({ ordinal: 1 }).toArray();
    for (const direction of [1, -1]) {
        const plan = await s.db
            .collection('recurrence_occurrences')
            .aggregate([{ $match: { accountId, recurrenceId, occurrenceKey: { $gte: '2024-01', $lte: '2026-12' } } }, { $sort: { occurrenceKey: direction } }, { $limit: 21 }])
            .explain('queryPlanner');
        const winningPlan = JSON.stringify(plan.queryPlanner.winningPlan);
        assert.match(winningPlan, /recurrence_occurrence_(account|slot)/);
        assert.doesNotMatch(winningPlan, /"stage":"SORT"/);
    }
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
    assert.equal(history.totalCount, 2);
    assert.deepEqual(history.items[1], detail.recent[3]);
    assert.deepEqual(history.items[1].planned, { dueDate: '2026-09-30', amountMinor: 42000, revisionOrdinal: 1 });
    assert.equal(history.items[1].sourceRevisionId, revisionIds[0].toHexString());
    assert.equal(history.items[1].parent.month, '2026-10-01T00:00:00.000Z');
    assert.equal(history.items[1].parent.bookDate, '2026-10-17T00:00:00.000Z');
    assert.equal(history.items[1].parent.amountMinor, 85000);
    const historyPage = async (query) => RecurrenceHistorySchema.parse(await s.expectCall(owner, 'GET', `${base}/history?${new URLSearchParams(query)}`));
    const defaultPage = await historyPage({});
    assert.equal(defaultPage.totalCount, 31);
    assert.equal(defaultPage.items.length, 20);
    assert.deepEqual(defaultPage.items.slice(0, 5), detail.recent);
    const oldestPage = await historyPage({ direction: 'asc' });
    const oldestNextPage = await historyPage({ direction: 'asc', cursor: oldestPage.nextCursor });
    assert.deepEqual(
        [...oldestPage.items, ...oldestNextPage.items].map((row) => row.occurrenceKey),
        [...(await historyPage({ limit: 100 })).items].reverse().map((row) => row.occurrenceKey)
    );
    const historyPage1 = await historyPage({ limit: 2 });
    assert.equal(historyPage1.previousCursor, null);
    assert.ok(historyPage1.nextCursor);
    const historyPage2 = await historyPage({ limit: 2, cursor: historyPage1.nextCursor });
    assert.ok(historyPage2.previousCursor);
    assert.ok(historyPage2.nextCursor);
    const historyPage3 = await historyPage({ limit: 2, cursor: historyPage2.nextCursor });
    assert.deepEqual((await historyPage({ limit: 2, cursor: historyPage3.previousCursor })).items, historyPage2.items);
    const returnedFirstPage = await historyPage({ limit: 2, cursor: historyPage2.previousCursor });
    assert.deepEqual(returnedFirstPage.items, historyPage1.items);
    assert.equal(returnedFirstPage.previousCursor, null);
    const filtered = await historyPage({ direction: 'asc', fromMonth: '2026-08', toMonth: '2026-11', source: 'manualLinked', status: 'pending' });
    assert.deepEqual(
        filtered.items.map((row) => row.occurrenceKey),
        ['2026-08']
    );
    assert.equal(filtered.totalCount, 1);
    const empty = await historyPage({ status: 'skipped', source: 'generated' });
    assert.deepEqual([empty.totalCount, empty.hasHistory, empty.items], [0, true, []]);
    for (const query of [{ limit: 2, direction: 'asc' }, { limit: 2, status: 'booked' }, { limit: 3 }, { limit: 2, fromMonth: '2026-09' }]) {
        assert.equal((await s.call(owner.token, 'GET', `${base}/history?${new URLSearchParams({ ...query, cursor: historyPage1.nextCursor })}`)).status, 400);
    }
    assert.equal((await s.call(outsider.token, 'GET', `${base}/history`)).status, 404);
    assert.equal((await s.call(owner.token, 'GET', `${base}/history?fromMonth=2026-12&toMonth=2026-10`)).status, 400);
    const revisions = RecurrenceRevisionsSchema.parse(await s.expectCall(owner, 'GET', `${base}/revisions`));
    assert.deepEqual(
        revisions.items.map((item) => item.ordinal),
        [3, 2, 1]
    );
    assert.equal(revisions.items[0].config.title, 'V11 rent');
    assert.equal(revisions.currentRevisionId, String(revisionId));
    assert.equal(revisions.selection.revision.id, String(revisionId));
    assert.equal(revisions.selection.previousRevision.config.expectedAmountMinor, 80000);
    assert.equal(revisions.selection.actorName, 'V11 owner');
    const linkedRevision = RecurrenceRevisionsSchema.parse(await s.expectCall(reader, 'GET', `${base}/revisions?limit=1&revisionId=${history.items[1].sourceRevisionId}`));
    assert.equal(linkedRevision.items[0].id, String(revisionId));
    assert.equal(linkedRevision.selection.revision.id, String(revisionIds[0]));
    assert.equal(linkedRevision.selection.revision.config.expectedAmountMinor, 42000);
    assert.ok(linkedRevision.selection.revision.discardedAt);
    assert.equal(linkedRevision.selection.previousRevision, null);
    assert.equal((await s.call(outsider.token, 'GET', `${base}/revisions?revisionId=${revisionId}`)).status, 404);
    assert.equal((await s.call(owner.token, 'GET', `${base}/revisions?revisionId=${new ObjectId()}`)).status, 404);
    const revisionPage1 = RecurrenceRevisionsSchema.parse(await s.expectCall(owner, 'GET', `${base}/revisions?limit=1`));
    assert.equal(revisionPage1.previousCursor, null);
    assert.ok(revisionPage1.nextCursor);
    const revisionPage2 = RecurrenceRevisionsSchema.parse(await s.expectCall(owner, 'GET', `${base}/revisions?limit=1&cursor=${encodeURIComponent(revisionPage1.nextCursor)}`));
    assert.equal(revisionPage2.previousCursor, null);
    assert.ok(revisionPage2.nextCursor);
    const revisionPage3 = RecurrenceRevisionsSchema.parse(await s.expectCall(owner, 'GET', `${base}/revisions?limit=1&cursor=${encodeURIComponent(revisionPage2.nextCursor)}`));
    assert.equal(revisionPage3.previousCursor, revisionPage1.nextCursor, 'page 3 returns the cursor for page 2');
    assert.deepEqual(await countSnapshot(), before, 'GET detail/history/revisions must not create events, occurrences, or transactions');
    assert.deepEqual(await s.db.collection('recurrence_revisions').find({ recurrenceId }).sort({ ordinal: 1 }).toArray(), originalRevisions, 'GETs leave the saved snapshots unchanged');

    assert.equal((await s.call(outsider.token, 'GET', base)).status, 404);
    assert.equal((await s.call(owner.token, 'GET', `/api/accounts/${account._id}/recurrences/${new ObjectId()}`)).status, 404);
    assert.equal((await s.call(owner.token, 'GET', `${base}/history?cursor=not-a-cursor`)).status, 400);
    await s.db.collection('recurrence_revisions').updateOne({ _id: revisionId }, { $set: { 'config.categoryId': new ObjectId() } });
    assert.equal((await s.call(owner.token, 'GET', base)).status, 409, 'missing/cross-account category is reported as incomplete domain data');
    const afterCategoryRemoval = RecurrenceRevisionsSchema.parse(await s.expectCall(reader, 'GET', `${base}/revisions?revisionId=${revisionIds[0]}`));
    assert.deepEqual(afterCategoryRemoval.selection, linkedRevision.selection, 'history does not depend on a live category');
    const alias = new ObjectId();
    await s.db.collection('members').insertOne({ _id: alias, name: 'Another historical identity', userId: new ObjectId(owner.userId), email: null, avatar: null });
    await s.db.collection('accounts').updateOne({ _id: accountId }, { $push: { members: { memberId: alias, role: 'member' } } });
    const ambiguous = RecurrenceRevisionsSchema.parse(await s.expectCall(reader, 'GET', `${base}/revisions`));
    assert.equal(ambiguous.selection.actorName, null, 'historical attribution must not choose an arbitrary duplicate member');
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
    const otherHistoryUrl = `/api/accounts/${account._id}/recurrences/${brokenRecurrenceId}/history`;
    assert.equal((await s.call(reader.token, 'GET', `${base}/revisions?revisionId=${brokenRevisionId}`)).status, 404, 'a real revision in another template is not selectable');
    const noHistory = RecurrenceHistorySchema.parse(await s.expectCall(owner, 'GET', `${otherHistoryUrl}?status=booked`));
    assert.deepEqual([noHistory.totalCount, noHistory.hasHistory, noHistory.items], [0, false, []]);
    assert.equal((await s.call(owner.token, 'GET', `${otherHistoryUrl}?${new URLSearchParams({ limit: 2, cursor: historyPage1.nextCursor })}`)).status, 400);
    await s.db
        .collection('recurrence_occurrences')
        .insertOne({ _id: new ObjectId(), accountId, recurrenceId: brokenRecurrenceId, occurrenceKey: '2026-10', sourceRevisionId: brokenRevisionId, resolution: 'generated', parentTransactionId: new ObjectId() });
    const response = await s.call(owner.token, 'GET', `/api/accounts/${account._id}/recurrences/${brokenRecurrenceId}`);
    assert.equal(response.status, 409);
    assert.equal(response.json.code, 'INVALID_STATE');
});
