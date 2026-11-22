import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { test } from 'node:test';
import { RecurrenceEnsureResultSchema } from '@tobu/contracts/recurrence-mvp';
import { activityStack } from '../fixtures/activity-stack.mjs';

test('V09 real HTTP/ReplicaSet: server-only opt-in ensures current per account, once, with system activity', { timeout: 300000 }, async (t) => {
    const s = await activityStack(t, { instant: '2026-11-20T12:00:00.000Z', enableV09AutoEnsure: true });
    const owner = await s.register('v09-owner');
    const outsider = await s.register('v09-outsider');
    const member = await s.expectCall(owner, 'POST', '/api/members', { name: 'V09 owner', userId: owner.userId }, 201);
    const accountA = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'V09 A', members: [{ memberId: member._id }] }, 201);
    const accountB = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'V09 B', members: [{ memberId: member._id }] }, 201);
    const categoryA = await s.expectCall(owner, 'POST', '/api/categories', { accountId: accountA._id, name: 'V09 category A' }, 201);
    const categoryB = await s.expectCall(owner, 'POST', '/api/categories', { accountId: accountB._id, name: 'V09 category B' }, 201);
    const month = '2026-11';
    const timestamp = new Date('2026-11-20T12:00:00.000Z');
    const seed = async (account, categoryId, title) => {
        const accountId = new ObjectId(account._id);
        const recurrenceId = new ObjectId();
        const revisionId = new ObjectId();
        await s.db.collection('recurrence_roots').insertOne({ _id: recurrenceId, accountId, isActive: true, mutationVersion: 1, nextRevisionOrdinal: 2, currentRevisionId: revisionId, createdAt: timestamp, updatedAt: timestamp });
        await s.db.collection('recurrence_revisions').insertOne({
            _id: revisionId,
            accountId,
            recurrenceId,
            ordinal: 1,
            config: { title, type: 'expense', expectedAmountMinor: 1200, categoryId: new ObjectId(categoryId), source: 'shared', paidByMemberId: null, startMonth: '2024-01', intervalMonths: 1, dayOfMonth: null, notes: null },
            actorUserId: new ObjectId(owner.userId),
            createdAt: timestamp,
            discardedAt: null
        });
        return recurrenceId;
    };
    const recurrenceA = await seed(accountA, categoryA._id, 'A monthly');
    const invalidA = await seed(accountA, new ObjectId().toHexString(), 'A invalid reference');
    const recurrenceB = await seed(accountB, categoryB._id, 'B monthly');

    const availability = await s.expectCall(owner, 'GET', `/api/accounts/${accountA._id}/recurrence-availability`);
    assert.deepEqual(availability, { implemented: false, enabled: false, accountEntryEnabled: false, autoEnsureEnabled: true, listEnabled: false }, 'server auto-ensure, entry UI, and template list are independent switches');
    assert.equal((await s.call(outsider.token, 'POST', `/api/accounts/${accountA._id}/recurrences/ensure-current`, {})).status, 404);

    const pathA = `/api/accounts/${accountA._id}/recurrences/ensure-current`;
    const first = await s.call(owner.token, 'POST', pathA, {});
    assert.equal(first.status, 200, first.text);
    const result = RecurrenceEnsureResultSchema.parse(first.json);
    assert.equal(result.currentMonth, month);
    assert.equal(result.outcomes.find((item) => item.recurrenceId === recurrenceA.toHexString())?.result, 'created');
    assert.equal(result.outcomes.find((item) => item.recurrenceId === invalidA.toHexString())?.result, 'blocked');
    assert.ok(
        result.outcomes.every((item) => item.occurrenceKey === month),
        'a long gap never backfills old months'
    );

    const [retryOne, retryTwo] = await Promise.all([s.call(owner.token, 'POST', pathA, {}), s.call(owner.token, 'POST', pathA, {})]);
    for (const retry of [retryOne, retryTwo]) {
        assert.equal(retry.status, 200, retry.text);
        const parsed = RecurrenceEnsureResultSchema.parse(retry.json);
        assert.equal(parsed.outcomes.find((item) => item.recurrenceId === recurrenceA.toHexString())?.result, 'existing');
        assert.equal(parsed.outcomes.find((item) => item.recurrenceId === invalidA.toHexString())?.result, 'blocked');
    }

    const accountAId = new ObjectId(accountA._id);
    const accountBId = new ObjectId(accountB._id);
    const currentRowsA = await s.db.collection('recurrence_occurrences').find({ accountId: accountAId }).toArray();
    assert.equal(currentRowsA.length, 1);
    assert.equal(currentRowsA[0].recurrenceId.toHexString(), recurrenceA.toHexString());
    assert.equal(currentRowsA[0].occurrenceKey, month);
    assert.equal(await s.db.collection('transactions').countDocuments({ accountId: accountAId, 'provenance.currentAssignment.recurrenceId': recurrenceA }), 1);
    assert.equal(await s.db.collection('events').countDocuments({ accountId: accountAId, code: 'occurrence.generated' }), 1);

    const generatedEvent = await s.db.collection('events').findOne({ accountId: accountAId, code: 'occurrence.generated' });
    assert.deepEqual(generatedEvent.actor, { kind: 'system' });
    assert.deepEqual(generatedEvent.trigger, { kind: 'account_open', initiatedByUserId: owner.userId });

    const resultB = await s.call(owner.token, 'POST', `/api/accounts/${accountB._id}/recurrences/ensure-current`, {});
    assert.equal(resultB.status, 200, resultB.text);
    assert.equal(RecurrenceEnsureResultSchema.parse(resultB.json).outcomes[0].recurrenceId, recurrenceB.toHexString());
    assert.equal(await s.db.collection('transactions').countDocuments({ accountId: accountBId, 'provenance.currentAssignment.recurrenceId': recurrenceB }), 1);
    assert.equal(await s.db.collection('transactions').countDocuments({ accountId: accountBId, 'provenance.currentAssignment.recurrenceId': recurrenceA }), 0);
    assert.equal(await s.db.collection('events').countDocuments({ accountId: accountBId, code: 'occurrence.generated' }), 1);
});
