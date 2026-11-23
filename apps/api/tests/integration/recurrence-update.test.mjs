import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { RecurrenceMutationResultSchema } from '@tobu/contracts/recurrence-mvp';
import { activityStack } from '../fixtures/activity-stack.mjs';
import { test } from 'node:test';

test('V12 real HTTP/ReplicaSet: update is revisioned, confirms pending preservation, and leaves finance immutable', { timeout: 300000 }, async (t) => {
    const s = await activityStack(t, { instant: '2026-11-19T12:00:00.000Z', enableV08: true });
    const owner = await s.register('v12-update-owner');
    const member = await s.expectCall(owner, 'POST', '/api/members', { name: 'V12 owner', userId: owner.userId }, 201);
    const account = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'V12 account', members: [{ memberId: member._id }] }, 201);
    const category = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'V12 category' }, 201);
    const nextCategory = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'V12 next category' }, 201);
    const base = `/api/accounts/${account._id}/recurrences`;
    const created = RecurrenceMutationResultSchema.parse(
        await s.expectCall(
            owner,
            'POST',
            base,
            {
                config: { title: 'Original template', type: 'expense', expectedAmountMinor: 125000, categoryId: category._id, source: 'shared', paidByMemberId: null, startMonth: '2026-11', intervalMonths: 1, dayOfMonth: 31, notes: null },
                currentChoice: 'create',
                commandId: randomUUID()
            },
            201
        )
    );
    const recurrenceId = new ObjectId(created.recurrence.id);
    const transactionId = new ObjectId(created.occurrence.parent.id);
    const bookedId = new ObjectId();
    const bookedOccurrenceId = new ObjectId();
    const bookedAssignment = { recurrenceId, occurrenceKey: '2026-12', sourceRevisionId: new ObjectId(created.recurrence.currentRevision.id) };
    await s.db.collection('transactions').insertOne({
        _id: bookedId,
        accountId: new ObjectId(account._id),
        title: 'Booked future snapshot',
        categoryId: new ObjectId(category._id),
        type: 'expense',
        amountMinor: 125000,
        month: new Date('2026-12-01T00:00:00.000Z'),
        bookDate: new Date('2026-12-15T00:00:00.000Z'),
        status: 'booked',
        isFromSharedAccount: true,
        paidByMemberId: null,
        parentTransactionId: null,
        recurrenceId,
        provenance: { origin: 'generated', generatedFrom: bookedAssignment, currentAssignment: bookedAssignment },
        createdAt: new Date(),
        updatedAt: new Date()
    });
    await s.db
        .collection('recurrence_occurrences')
        .insertOne({ _id: bookedOccurrenceId, accountId: new ObjectId(account._id), recurrenceId, occurrenceKey: '2026-12', sourceRevisionId: bookedAssignment.sourceRevisionId, resolution: 'generated', parentTransactionId: bookedId });
    const transactionBefore = await s.db.collection('transactions').findOne({ _id: transactionId });
    const bookedBefore = await s.db.collection('transactions').findOne({ _id: bookedId });
    const beforeCounts = {
        revisions: await s.db.collection('recurrence_revisions').countDocuments({ recurrenceId }),
        updateEvents: await s.db.collection('events').countDocuments({ 'params.recurrenceId': created.recurrence.id, code: 'recurrence.config.updated' })
    };

    const rejected = await s.call(owner.token, 'PATCH', `${base}/${recurrenceId}`, {
        expectedVersion: 1,
        commandId: randomUUID(),
        config: { title: 'Rent, updated' },
        confirmPendingConflicts: false
    });
    assert.equal(rejected.status, 409);
    assert.equal(rejected.json.code, 'PENDING_CONFLICTS');
    assert.equal(await s.db.collection('recurrence_revisions').countDocuments({ recurrenceId }), beforeCounts.revisions);
    assert.equal(await s.db.collection('events').countDocuments({ 'params.recurrenceId': created.recurrence.id, code: 'recurrence.config.updated' }), beforeCounts.updateEvents);

    const firstUpdate = {
        expectedVersion: 1,
        commandId: randomUUID(),
        config: { title: 'Rent, updated' },
        confirmPendingConflicts: true
    };
    const concurrent = await Promise.all([s.call(owner.token, 'PATCH', `${base}/${recurrenceId}`, firstUpdate), s.call(owner.token, 'PATCH', `${base}/${recurrenceId}`, firstUpdate)]);
    assert.ok(
        concurrent.every((response) => response.status === 200),
        concurrent.map((response) => response.text).join('\n')
    );
    const changedResults = concurrent.map((response) => RecurrenceMutationResultSchema.parse(response.json));
    assert.deepEqual(changedResults.map((result) => result.changed).sort(), [false, true]);
    const updated = changedResults.find((result) => result.changed);
    assert.ok(updated);
    assert.equal(updated.recurrence.mutationVersion, 2);
    assert.equal(updated.recurrence.currentRevision.ordinal, 2);
    assert.equal(updated.recurrence.currentRevision.config.title, 'Rent, updated');
    assert.equal(updated.occurrence?.id, created.occurrence.id);
    assert.deepEqual(await s.db.collection('transactions').findOne({ _id: transactionId }), transactionBefore);
    assert.equal(await s.db.collection('recurrence_revisions').countDocuments({ recurrenceId }), 2);
    const updateEvent = await s.db.collection('events').findOne({ 'params.recurrenceId': created.recurrence.id, code: 'recurrence.config.updated' });
    assert.equal(updateEvent.params.previousRevisionId, created.recurrence.currentRevision.id);
    assert.equal(updateEvent.params.revisionId, updated.recurrence.currentRevision.id);
    assert.deepEqual(updateEvent.params.changedFields, ['title']);

    const rhythmUpdate = await s.call(owner.token, 'PATCH', `${base}/${recurrenceId}`, {
        expectedVersion: 2,
        commandId: randomUUID(),
        confirmPendingConflicts: true,
        config: { type: 'income', expectedAmountMinor: 99000, categoryId: nextCategory._id, source: 'private', paidByMemberId: member._id, startMonth: '2026-09', intervalMonths: 2, dayOfMonth: 15, notes: 'Future-only revision' }
    });
    assert.equal(rhythmUpdate.status, 200, `${rhythmUpdate.text}\n${s.apiOutput}`);
    const rhythmResult = RecurrenceMutationResultSchema.parse(rhythmUpdate.json);
    assert.equal(rhythmResult.recurrence.mutationVersion, 3);
    assert.equal(rhythmResult.recurrence.currentRevision.ordinal, 3);
    assert.equal(rhythmResult.recurrence.currentRevision.config.startMonth, '2026-09');
    assert.equal(rhythmResult.recurrence.currentRevision.config.intervalMonths, 2);
    assert.equal(rhythmResult.occurrence?.id, created.occurrence.id, 'rhythm edit reuses the existing current slot');
    assert.deepEqual(await s.db.collection('transactions').findOne({ _id: transactionId }), transactionBefore);
    assert.deepEqual(await s.db.collection('transactions').findOne({ _id: bookedId }), bookedBefore);
    assert.equal(await s.db.collection('recurrence_occurrences').countDocuments({ recurrenceId }), 2, 'no second current or future Parent/slot is created');
    const rhythmEvent = await s.db.collection('events').findOne({ 'params.recurrenceId': created.recurrence.id, code: 'recurrence.config.updated', 'params.revisionId': rhythmResult.recurrence.currentRevision.id });
    assert.deepEqual(rhythmEvent.params.changedFields, ['type', 'expectedAmountMinor', 'categoryId', 'source', 'paidByMemberId', 'startMonth', 'intervalMonths', 'dayOfMonth', 'notes']);

    const stale = await s.call(owner.token, 'PATCH', `${base}/${recurrenceId}`, {
        expectedVersion: 1,
        commandId: randomUUID(),
        config: { title: 'Stale overwrite' },
        confirmPendingConflicts: true
    });
    assert.equal(stale.status, 409);
    assert.equal(stale.json.code, 'VERSION_STALE');
    const noOp = await s.call(owner.token, 'PATCH', `${base}/${recurrenceId}`, {
        expectedVersion: 3,
        commandId: randomUUID(),
        config: { title: 'Rent, updated' },
        confirmPendingConflicts: true
    });
    assert.equal(noOp.status, 200);
    assert.equal(RecurrenceMutationResultSchema.parse(noOp.json).changed, false);
    assert.equal(await s.db.collection('recurrence_revisions').countDocuments({ recurrenceId }), 3);
    assert.equal(await s.db.collection('events').countDocuments({ 'params.recurrenceId': created.recurrence.id, code: 'recurrence.config.updated' }), 2);
});
