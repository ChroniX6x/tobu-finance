import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import { activityStack } from '../fixtures/activity-stack.mjs';
import { recurrenceMvpOperations, RecurrenceAvailabilitySchema } from '@tobu/contracts/recurrence-mvp';
test('P03 real JWT/account availability and disabled planned operations cause no domain/event/revision writes', { timeout: 180000 }, async (t) => {
    const s = await activityStack(t);
    const owner = await s.register('p03-owner');
    const member = await s.register('p03-member');
    const outsider = await s.register('p03-outsider');
    const admin = await s.register('p03-admin');
    await s.db.collection('users').updateOne({ _id: new ObjectId(admin.userId) }, { $set: { roles: ['admin'] } });
    const self = await s.expectCall(owner, 'POST', '/api/members', { name: 'Owner', userId: owner.userId }, 201);
    const registeredMember = await s.expectCall(member, 'POST', '/api/members', { name: 'Member', userId: member.userId }, 201);
    const a = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'P03 account', members: [{ memberId: self._id }] }, 201);
    // Membership setup is deliberately isolated: generic account CRUD must not grant
    // the owner permission to assign another registered user's private member.
    await s.db.collection('accounts').updateOne({ _id: new ObjectId(a._id) }, { $push: { members: { memberId: new ObjectId(registeredMember._id), role: 'member' } } });
    const missing = new ObjectId().toHexString();
    const availability = `/api/accounts/${a._id}/recurrence-availability`;
    assert.equal((await s.call(owner.token, 'POST', `/api/_test/recurrences/${a._id}/ensure-current`, {})).status, 404, 'test-only D07 adapter is absent unless explicitly enabled by an isolated test');
    const before = await s.snapshot();
    for (const user of [owner, member]) {
        const response = await s.expectCall(user, 'GET', availability);
        assert.deepEqual(RecurrenceAvailabilitySchema.parse(response), { implemented: false, enabled: false, accountEntryEnabled: false, autoEnsureEnabled: false, listEnabled: false });
        for (const op of recurrenceMvpOperations) {
            const path = op.path.replace(':accountId', a._id).replaceAll(':recurrenceId', missing).replaceAll(':revisionId', missing).replaceAll(':occurrenceKey', '2026-11');
            const rejected = await s.call(user.token, op.method.toUpperCase(), path, op.method === 'get' ? undefined : { actor: 'system', month: '1900-01', commandId: 'forged' });
            assert.equal(rejected.status, 404, op.method + path);
            assert.equal(rejected.json.code, 'RECURRENCE_NOT_AVAILABLE');
        }
    }
    for (const user of [outsider, admin]) {
        const foreign = await s.call(user.token, 'GET', availability);
        const unknown = await s.call(user.token, 'GET', `/api/accounts/${missing}/recurrence-availability`);
        assert.equal(foreign.status, 404);
        assert.deepEqual([foreign.status, foreign.text], [unknown.status, unknown.text]);
        assert.equal((await s.call(user.token, 'POST', `/api/accounts/${a._id}/recurrences/ensure-current`, {})).status, 404);
    }
    for (const token of [undefined, 'invalid.jwt.token']) assert.equal((await s.call(token, 'GET', availability)).status, 401);
    await s.db.collection('users').updateOne({ _id: new ObjectId(member.userId) }, { $set: { isActive: false } });
    assert.equal((await s.call(member.token, 'GET', availability)).status, 401);
    // Deactivation is the fixture's intentional write, not a write from the rejected commands.
    await s.db.collection('users').updateOne({ _id: new ObjectId(member.userId) }, { $set: { isActive: true } });
    assert.deepEqual(await s.snapshot(), before);
});
