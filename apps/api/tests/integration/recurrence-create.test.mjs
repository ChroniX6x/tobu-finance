import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { RecurrenceMutationResultSchema } from '@tobu/contracts/recurrence-mvp';
import { activityStack } from '../fixtures/activity-stack.mjs';
import { test } from 'node:test';

test('V08 real HTTP/ReplicaSet: create with a current pending is atomic, evented, and retry safe', { timeout: 300000 }, async (t) => {
    const s = await activityStack(t, { instant: '2026-11-19T12:00:00.000Z', enableV08: true });
    const owner = await s.register('v08-create-owner');
    const member = await s.expectCall(owner, 'POST', '/api/members', { name: 'V08 owner', userId: owner.userId }, 201);
    const account = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'V08 account', members: [{ memberId: member._id }] }, 201);
    const category = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'V08 category' }, 201);
    const body = {
        config: {
            title: 'Monthly rent',
            type: 'expense',
            expectedAmountMinor: 125000,
            categoryId: category._id,
            source: 'shared',
            paidByMemberId: null,
            startMonth: '2026-11',
            intervalMonths: 1,
            dayOfMonth: 31,
            notes: 'Keep on the template'
        },
        currentChoice: 'create',
        commandId: randomUUID()
    };
    const path = `/api/accounts/${account._id}/recurrences`;
    const [first, concurrent] = await Promise.all([s.call(owner.token, 'POST', path, body), s.call(owner.token, 'POST', path, body)]);
    assert.equal(first.status, 201, `${first.text}\n${s.apiOutput}`);
    assert.equal(concurrent.status, 201, `${concurrent.text}\n${s.apiOutput}`);
    const result = RecurrenceMutationResultSchema.parse(first.json);
    const retry = RecurrenceMutationResultSchema.parse(concurrent.json);
    assert.deepEqual([result.changed, retry.changed].sort(), [false, true]);
    assert.equal(result.recurrence.id, retry.recurrence.id);
    assert.equal(result.recurrence.currentRevision.ordinal, 1);
    assert.equal(result.recurrence.currentRevision.actorUserId, owner.userId);
    assert.equal(result.occurrence?.resolution, 'generated');
    assert.equal(result.occurrence?.parent?.amountMinor, 125000);
    assert.equal(result.occurrence?.parent?.provenance.origin, 'generated');
    const recurrenceId = new ObjectId(result.recurrence.id);
    assert.equal(await s.db.collection('recurrence_roots').countDocuments({ accountId: new ObjectId(account._id), _id: recurrenceId }), 1);
    assert.equal(await s.db.collection('recurrence_revisions').countDocuments({ recurrenceId }), 1);
    assert.equal(await s.db.collection('recurrence_occurrences').countDocuments({ recurrenceId, resolution: 'generated' }), 1);
    const transaction = await s.db.collection('transactions').findOne({ 'provenance.generatedFrom.recurrenceId': recurrenceId });
    assert.equal(transaction.notes, null, 'template notes must not be copied into the financial transaction');
    const events = await s.db
        .collection('events')
        .find({ accountId: new ObjectId(account._id), 'params.recurrenceId': result.recurrence.id })
        .toArray();
    assert.deepEqual(events.map((event) => event.code).sort(), ['occurrence.generated', 'recurrence.created']);
    assert.ok(events.every((event) => event.actor.kind === 'user' && event.actor.userId === owner.userId));
    assert.equal(new Set(events.map((event) => event.commandId)).size, 1);
    assert.equal(new Set(events.map((event) => event.batchId)).size, 1);
});

test('V08 real HTTP/ReplicaSet: private payer, explicit skip, and no-current path', { timeout: 300000 }, async (t) => {
    const s = await activityStack(t, { instant: '2026-11-19T12:00:00.000Z', enableV08: true });
    const owner = await s.register('v08-private-owner');
    const self = await s.expectCall(owner, 'POST', '/api/members', { name: 'V08 owner', userId: owner.userId }, 201);
    const unregistered = await s.expectCall(owner, 'POST', '/api/members', { name: 'V08 payer' }, 201);
    const account = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'V08 private account', members: [{ memberId: self._id }, { memberId: unregistered._id, role: 'member' }] }, 201);
    const category = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'V08 private category' }, 201);
    const base = { title: 'Private invoice', type: 'income', expectedAmountMinor: 8000, categoryId: category._id, source: 'private', paidByMemberId: unregistered._id, startMonth: '2026-11', intervalMonths: 1, dayOfMonth: null, notes: null };
    const skipped = await s.call(owner.token, 'POST', `/api/accounts/${account._id}/recurrences`, { config: base, currentChoice: 'skip', commandId: randomUUID() });
    assert.equal(skipped.status, 201, skipped.text);
    const skippedResult = RecurrenceMutationResultSchema.parse(skipped.json);
    assert.equal(skippedResult.occurrence?.resolution, 'skipped');
    assert.equal(skippedResult.occurrence?.parent, null);
    assert.equal(await s.db.collection('transactions').countDocuments({ 'provenance.generatedFrom.recurrenceId': new ObjectId(skippedResult.recurrence.id) }), 0);
    const notDue = await s.call(owner.token, 'POST', `/api/accounts/${account._id}/recurrences`, { config: { ...base, title: 'Next month', startMonth: '2026-12' }, commandId: randomUUID() });
    assert.equal(notDue.status, 201, notDue.text);
    const notDueResult = RecurrenceMutationResultSchema.parse(notDue.json);
    assert.equal(notDueResult.occurrence, null);
    const generated = await s.call(owner.token, 'POST', `/api/accounts/${account._id}/recurrences`, {
        config: { ...base, title: 'Private current invoice' },
        currentChoice: 'create',
        commandId: randomUUID()
    });
    assert.equal(generated.status, 201, generated.text);
    const generatedResult = RecurrenceMutationResultSchema.parse(generated.json);
    assert.equal(generatedResult.occurrence?.resolution, 'generated');
    assert.equal(generatedResult.occurrence?.parent?.isFromSharedAccount, false);
    assert.equal(generatedResult.occurrence?.parent?.paidByMemberId, unregistered._id);
    const generatedTransaction = await s.db.collection('transactions').findOne({ 'provenance.generatedFrom.recurrenceId': new ObjectId(generatedResult.recurrence.id) });
    assert.equal(generatedTransaction.paidByMemberId.toHexString(), unregistered._id);
    assert.equal(generatedTransaction.isFromSharedAccount, false);
    assert.equal(await s.db.collection('recurrence_roots').countDocuments({ accountId: new ObjectId(account._id) }), 3);
});

test('V08 real HTTP/ReplicaSet: registered member create succeeds, membership revocation before write is write-free', { timeout: 300000 }, async (t) => {
    const s = await activityStack(t, { instant: '2026-11-19T12:00:00.000Z', enableV08: true });
    const owner = await s.register('v08-member-owner');
    const memberUser = await s.register('v08-member-caller');
    const ownerMember = await s.expectCall(owner, 'POST', '/api/members', { name: 'V08 race owner', userId: owner.userId }, 201);
    const callerMember = await s.expectCall(memberUser, 'POST', '/api/members', { name: 'V08 linked caller', userId: memberUser.userId }, 201);
    const account = await s.expectCall(
        owner,
        'POST',
        '/api/accounts',
        {
            name: 'V08 member account',
            members: [{ memberId: ownerMember._id, role: 'owner' }]
        },
        201
    );
    await s.db.collection('accounts').updateOne({ _id: new ObjectId(account._id) }, { $push: { members: { memberId: new ObjectId(callerMember._id), role: 'member' } } });
    const category = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'V08 member category' }, 201);
    const config = { title: 'Member current expense', type: 'expense', expectedAmountMinor: 5400, categoryId: category._id, source: 'shared', paidByMemberId: null, startMonth: '2026-11', intervalMonths: 1, dayOfMonth: null, notes: null };
    const path = `/api/accounts/${account._id}/recurrences`;
    const memberCreate = await s.call(memberUser.token, 'POST', path, { config, currentChoice: 'create', commandId: randomUUID() });
    assert.equal(memberCreate.status, 201, memberCreate.text);
    const created = RecurrenceMutationResultSchema.parse(memberCreate.json);
    assert.equal(created.recurrence.currentRevision.actorUserId, memberUser.userId);
    assert.equal(created.occurrence?.parent?.amountMinor, 5400);

    const trackedCollections = ['events', 'recurrence_roots', 'recurrence_revisions', 'recurrence_occurrences', 'transactions'];
    const snapshot = async () => Object.fromEntries(await Promise.all(trackedCollections.map(async (name) => [name, JSON.stringify(await s.db.collection(name).find({}).sort({ _id: 1 }).toArray())])));
    const before = await snapshot();
    const revoked = await s.call(memberUser.token, 'POST', path, { config: { ...config, title: 'Must not write after revoke' }, currentChoice: 'create', commandId: randomUUID() }, { 'x-tobu-test-v08-revoke': 'membership' });
    assert.equal(revoked.status, 404, revoked.text);
    assert.deepEqual(await snapshot(), before);
    assert.equal(await s.db.collection('accounts').countDocuments({ _id: new ObjectId(account._id), 'members.memberId': new ObjectId(callerMember._id) }), 0, 'the test-only revocation happened after the initial HTTP authorization');
});

test('V08 real HTTP/ReplicaSet: denied and invalid creates leave domain and activity snapshots unchanged', { timeout: 300000 }, async (t) => {
    const s = await activityStack(t, { instant: '2026-11-19T12:00:00.000Z', enableV08: true });
    const owner = await s.register('v08-guard-owner');
    const outsider = await s.register('v08-guard-outsider');
    const self = await s.expectCall(owner, 'POST', '/api/members', { name: 'V08 owner', userId: owner.userId }, 201);
    const account = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'V08 guarded account', members: [{ memberId: self._id }] }, 201);
    const category = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'V08 guarded category' }, 201);
    const body = {
        config: { title: 'Guarded', type: 'expense', expectedAmountMinor: 0, categoryId: category._id, source: 'shared', paidByMemberId: null, startMonth: '2026-11', intervalMonths: 1, dayOfMonth: null, notes: null },
        currentChoice: 'skip',
        commandId: randomUUID()
    };
    const path = `/api/accounts/${account._id}/recurrences`;
    const before = await s.snapshot();
    assert.equal((await s.call(outsider.token, 'POST', path, body)).status, 404);
    assert.equal((await s.call(owner.token, 'POST', path, { ...body, commandId: randomUUID(), currentChoice: undefined })).status, 422);
    assert.equal((await s.call(owner.token, 'POST', path, { ...body, commandId: randomUUID(), config: { ...body.config, categoryId: new ObjectId().toHexString() } })).status, 422);
    assert.deepEqual(await s.snapshot(), before);
});
