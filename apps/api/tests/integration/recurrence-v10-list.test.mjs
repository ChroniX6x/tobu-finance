import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { test } from 'node:test';
import { RecurrenceListSchema } from '@tobu/contracts/recurrence-mvp';
import { activityStack } from '../fixtures/activity-stack.mjs';

test('V10 real HTTP/ReplicaSet list is account-scoped, read-only, filterable, and cursor-stable', { timeout: 300000 }, async (t) => {
    const s = await activityStack(t, { instant: '2026-11-21T12:00:00.000Z', enableV10List: true });
    const owner = await s.register('v10-owner');
    const outsider = await s.register('v10-outsider');
    const member = await s.expectCall(owner, 'POST', '/api/members', { name: 'V10 owner', userId: owner.userId }, 201);
    const accountA = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'V10 A', members: [{ memberId: member._id }] }, 201);
    const accountB = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'V10 B', members: [{ memberId: member._id }] }, 201);
    const categoryA = await s.expectCall(owner, 'POST', '/api/categories', { accountId: accountA._id, name: 'Housing' }, 201);
    const categoryB = await s.expectCall(owner, 'POST', '/api/categories', { accountId: accountB._id, name: 'Foreign category' }, 201);
    const at = new Date('2026-11-21T12:00:00.000Z');

    const seedRoot = async ({ account, categoryId, title, source = 'shared', paidByMemberId = null, intervalMonths = 1, startMonth = '2024-01', isActive = true }) => {
        const accountId = new ObjectId(account._id);
        const recurrenceId = new ObjectId();
        const revisionId = new ObjectId();
        await s.db.collection('recurrence_roots').insertOne({ _id: recurrenceId, accountId, isActive, mutationVersion: 1, nextRevisionOrdinal: 2, currentRevisionId: revisionId, createdAt: at, updatedAt: at });
        await s.db.collection('recurrence_revisions').insertOne({
            _id: revisionId,
            accountId,
            recurrenceId,
            ordinal: 1,
            config: {
                title,
                type: 'expense',
                expectedAmountMinor: 3250,
                categoryId: new ObjectId(categoryId),
                source,
                paidByMemberId: paidByMemberId ? new ObjectId(paidByMemberId) : null,
                startMonth,
                intervalMonths,
                dayOfMonth: 31,
                notes: null
            },
            actorUserId: new ObjectId(owner.userId),
            createdAt: at,
            discardedAt: null
        });
        return recurrenceId;
    };

    const rootRent = await seedRoot({ account: accountA, categoryId: categoryA._id, title: 'Alpha rent' });
    const rootPrivate = await seedRoot({ account: accountA, categoryId: categoryA._id, title: 'Beta private', source: 'private', paidByMemberId: member._id, startMonth: '2026-11', intervalMonths: 2 });
    await seedRoot({ account: accountA, categoryId: categoryA._id, title: 'Gamma quarterly', startMonth: '2026-10', intervalMonths: 3 });
    await seedRoot({ account: accountA, categoryId: categoryA._id, title: 'Inactive rent', isActive: false });
    await seedRoot({ account: accountB, categoryId: categoryB._id, title: 'Foreign template' });

    const seedPending = async (occurrenceKey) => {
        const occurrenceId = new ObjectId();
        const transactionId = new ObjectId();
        const revisionId = (await s.db.collection('recurrence_roots').findOne({ _id: rootRent })).currentRevisionId;
        const assignment = { recurrenceId: rootRent, occurrenceKey, sourceRevisionId: revisionId };
        await s.db.collection('transactions').insertOne({
            _id: transactionId,
            accountId: new ObjectId(accountA._id),
            title: 'Pending rent',
            categoryId: new ObjectId(categoryA._id),
            type: 'expense',
            amountMinor: 3250,
            month: new Date(`${occurrenceKey}-01T00:00:00.000Z`),
            bookDate: null,
            status: 'pending',
            isFromSharedAccount: true,
            paidByMemberId: null,
            parentTransactionId: null,
            recurrenceId: rootRent,
            provenance: { origin: 'generated', generatedFrom: assignment, currentAssignment: assignment },
            createdAt: at,
            updatedAt: at
        });
        await s.db.collection('recurrence_occurrences').insertOne({
            _id: occurrenceId,
            accountId: new ObjectId(accountA._id),
            recurrenceId: rootRent,
            occurrenceKey,
            sourceRevisionId: revisionId,
            resolution: 'generated',
            parentTransactionId: transactionId
        });
    };
    await seedPending('2026-10');
    await seedPending('2026-11');
    const currentRoot = await s.db.collection('recurrence_roots').findOne({ _id: rootRent });
    const unmatchedAssignment = { recurrenceId: rootRent, occurrenceKey: '2026-12', sourceRevisionId: currentRoot.currentRevisionId };
    await s.db.collection('transactions').insertOne({
        _id: new ObjectId(),
        accountId: new ObjectId(accountA._id),
        title: 'Unmatched assignment',
        categoryId: new ObjectId(categoryA._id),
        type: 'expense',
        amountMinor: 3250,
        month: new Date('2026-11-01T00:00:00.000Z'),
        bookDate: null,
        status: 'pending',
        isFromSharedAccount: true,
        paidByMemberId: null,
        parentTransactionId: null,
        recurrenceId: rootRent,
        provenance: { origin: 'generated', generatedFrom: unmatchedAssignment, currentAssignment: unmatchedAssignment },
        createdAt: at,
        updatedAt: at
    });
    const conflictRevisionId = (await s.db.collection('recurrence_roots').findOne({ _id: rootRent })).currentRevisionId;
    const conflictTransactionId = new ObjectId();
    const conflictOccurrenceKey = '2026-09';
    const conflictOccurrenceAssignment = { recurrenceId: rootRent, occurrenceKey: conflictOccurrenceKey, sourceRevisionId: conflictRevisionId };
    const conflictParentAssignment = { recurrenceId: rootPrivate, occurrenceKey: '2026-08', sourceRevisionId: conflictRevisionId };
    await s.db.collection('transactions').insertOne({
        _id: conflictTransactionId,
        accountId: new ObjectId(accountA._id),
        title: 'Conflicting link',
        categoryId: new ObjectId(categoryA._id),
        type: 'expense',
        amountMinor: 3250,
        month: new Date('2026-09-01T00:00:00.000Z'),
        bookDate: null,
        status: 'pending',
        isFromSharedAccount: true,
        paidByMemberId: null,
        parentTransactionId: null,
        recurrenceId: rootRent,
        provenance: { origin: 'generated', generatedFrom: conflictOccurrenceAssignment, currentAssignment: conflictParentAssignment },
        createdAt: at,
        updatedAt: at
    });
    await s.db.collection('recurrence_occurrences').insertOne({
        _id: new ObjectId(),
        accountId: new ObjectId(accountA._id),
        recurrenceId: rootRent,
        occurrenceKey: conflictOccurrenceKey,
        sourceRevisionId: conflictRevisionId,
        resolution: 'generated',
        parentTransactionId: conflictTransactionId
    });

    const availability = await s.expectCall(owner, 'GET', `/api/accounts/${accountA._id}/recurrence-availability`);
    assert.equal(availability.listEnabled, true);
    assert.equal(availability.enabled, false, 'the list switch does not enable the recurrence module');
    const beforeReads = await s.snapshot();

    const path = `/api/accounts/${accountA._id}/recurrences`;
    const firstResponse = await s.call(owner.token, 'GET', `${path}?limit=1&sort=title`);
    assert.equal(firstResponse.status, 200, firstResponse.text);
    const first = RecurrenceListSchema.parse(firstResponse.json);
    assert.equal(first.totalCount, 3, 'the default preset lists only active recurrences');
    assert.equal(first.items[0].recurrence.currentRevision.config.title, 'Alpha rent');
    assert.equal(first.items[0].pendingCount, 2);
    assert.equal(first.items[0].openTaskCount, 3, 'older pending and inconsistent links are tasks; current pending alone is not overdue');
    assert.ok(first.nextCursor);

    const secondResponse = await s.call(owner.token, 'GET', `${path}?limit=1&sort=title&cursor=${encodeURIComponent(first.nextCursor)}`);
    const second = RecurrenceListSchema.parse(secondResponse.json);
    assert.equal(second.items[0].recurrence.currentRevision.config.title, 'Beta private');
    assert.ok(second.nextCursor);
    const thirdResponse = await s.call(owner.token, 'GET', `${path}?limit=1&sort=title&cursor=${encodeURIComponent(second.nextCursor)}`);
    const third = RecurrenceListSchema.parse(thirdResponse.json);
    assert.equal(third.items[0].recurrence.currentRevision.config.title, 'Gamma quarterly');
    assert.ok(third.previousCursor);
    const backResponse = await s.call(owner.token, 'GET', `${path}?limit=1&sort=title&cursor=${encodeURIComponent(third.previousCursor)}`);
    assert.equal(RecurrenceListSchema.parse(backResponse.json).items[0].recurrence.currentRevision.config.title, 'Beta private');

    const due = RecurrenceListSchema.parse((await s.call(owner.token, 'GET', `${path}?preset=dueThisMonth`)).json);
    assert.deepEqual(due.items.map((item) => item.recurrence.currentRevision.config.title).sort(), ['Alpha rent', 'Beta private']);
    const task = RecurrenceListSchema.parse((await s.call(owner.token, 'GET', `${path}?preset=openTasks&sort=openTasks`)).json);
    assert.deepEqual(
        task.items.map((item) => item.recurrence.currentRevision.config.title),
        ['Alpha rent', 'Beta private']
    );
    assert.equal(task.items[0].openTaskCount, 3);
    assert.equal(task.items[1].openTaskCount, 1, 'the other side of the inconsistent relation is visible only inside this account');
    const privatePayer = RecurrenceListSchema.parse((await s.call(owner.token, 'GET', `${path}?source=private&paidByMemberId=${member._id}`)).json);
    assert.deepEqual(
        privatePayer.items.map((item) => item.recurrence.currentRevision.config.title),
        ['Beta private']
    );
    const search = RecurrenceListSchema.parse((await s.call(owner.token, 'GET', `${path}?q=quarter&sort=title`)).json);
    assert.deepEqual(
        search.items.map((item) => item.recurrence.currentRevision.config.title),
        ['Gamma quarterly']
    );
    const inactive = RecurrenceListSchema.parse((await s.call(owner.token, 'GET', `${path}?preset=inactive`)).json);
    assert.equal(inactive.items[0].recurrence.isActive, false);
    assert.equal(inactive.items[0].nextDue, null, 'inactive templates have no invented next date');

    const outsiderResponse = await s.call(outsider.token, 'GET', path);
    const unknownResponse = await s.call(outsider.token, 'GET', `/api/accounts/${new ObjectId()}/recurrences`);
    assert.deepEqual([outsiderResponse.status, outsiderResponse.text], [unknownResponse.status, unknownResponse.text]);
    const foreignResponse = RecurrenceListSchema.parse((await s.call(owner.token, 'GET', `/api/accounts/${accountB._id}/recurrences`)).json);
    assert.deepEqual(
        foreignResponse.items.map((item) => item.recurrence.currentRevision.config.title),
        ['Foreign template']
    );
    assert.deepEqual(await s.snapshot(), beforeReads, 'list, filters, and pagination do not write transactions, occurrences, or Activity events');
});
