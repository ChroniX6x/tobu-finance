import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import { activityStack } from '../fixtures/activity-stack.mjs';
import { AccountCalendarSchema } from '@tobu/contracts/account-time-zone';

test('P04 TZ-01/02/03/05/06/07/10/11/12/15 real JWT, Mongo, write-free proof and authorized retry', { timeout: 240000 }, async (t) => {
    const s = await activityStack(t, { instant: '2026-10-31T23:30:00.000Z', zone: 'Pacific/Auckland' });
    const apiErrors = [];
    s.apiProcess.stderr.on('data', (chunk) => apiErrors.push(String(chunk)));
    const owner = await s.register('p04-owner');
    const member = await s.register('p04-member');
    const stranger = await s.register('p04-stranger');
    const admin = await s.register('p04-admin');
    await s.db.collection('users').updateOne({ _id: new ObjectId(admin.userId) }, { $set: { roles: ['admin'] } });
    const a = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'Berlin' }, 201);
    const other = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'New York', timeZone: 'America/New_York' }, 201);
    const m = await s.expectCall(member, 'POST', '/api/members', { name: 'Member', userId: member.userId }, 201);
    await s.db.collection('accounts').updateOne({ _id: new ObjectId(a._id) }, { $push: { members: { memberId: new ObjectId(m._id), role: 'member' } } });
    await s.expectCall(owner, 'POST', '/api/transactions', { accountId: a._id, title: 'Existing booked', type: 'expense', amountMinor: 1299, status: 'booked', bookDate: '2026-10-15T00:00:00.000Z', isFromSharedAccount: true }, 201);
    const parent = await s.expectCall(owner, 'POST', '/api/transactions', { accountId: a._id, title: 'Existing parent', type: 'expense', amountMinor: 1000, status: 'pending', month: '2026-10', isFromSharedAccount: true }, 201);
    await s.expectCall(owner, 'POST', '/api/transactions', { accountId: a._id, parentTransactionId: parent._id, title: 'Existing child', type: 'expense', amountMinor: 300, status: 'pending', month: '2026-10', isFromSharedAccount: true }, 201);
    assert.equal(a.calendar.zone.effectiveZone, 'Europe/Berlin');
    assert.equal(a.calendar.currentMonth, '2026-11');
    assert.equal(other.calendar.currentMonth, '2026-10');
    const path = `/api/accounts/${a._id}/time-zone`;
    const refreshed = await s.expectCall(owner, 'GET', `/api/accounts/${a._id}`);
    const body = { timeZone: 'America/New_York', expectedVersion: refreshed.calendar.zone.accountVersion, commandId: randomUUID() };
    const ownerless = new ObjectId();
    await s.db.collection('accounts').insertOne({ _id: ownerless, name: 'Ownerless legacy', currency: 'EUR', members: [], effectiveZone: 'Europe/Berlin', pendingZone: null, effectiveAtUTC: null });
    const before = await s.snapshot();
    const send = async (payload, proof) =>
        fetch(s.base + path, { method: 'POST', headers: { authorization: `Bearer ${owner.token}`, 'content-type': 'application/json', ...(proof ? { 'X-Tobu-Mutation': proof } : {}) }, body: JSON.stringify(payload) });
    const challenge = await send(body);
    assert.equal(challenge.status, 428);
    const proof = (await challenge.json()).mutationProof;
    assert.ok(proof);
    assert.deepEqual(await s.snapshot(), before, 'proof negotiation writes nothing');
    for (const [user, expected] of [
        [member, 403],
        [stranger, 404],
        [admin, 404]
    ])
        assert.equal((await s.call(user.token, 'POST', path, body)).status, expected);
    for (const token of ['', 'invalid']) assert.equal((await s.call(token, 'POST', path, body)).status, 401);
    const foreign = await s.call(stranger.token, 'POST', path, body);
    const unknown = await s.call(stranger.token, 'POST', `/api/accounts/${new ObjectId()}/time-zone`, body);
    assert.equal(unknown.status, 404);
    assert.equal(foreign.text, unknown.text);
    assert.equal((await s.call(owner.token, 'POST', `/api/accounts/${ownerless}/time-zone`, body)).status, 404);
    assert.equal((await s.call(owner.token, 'POST', '/api/accounts', { name: 'Invalid zone', timeZone: '+01:00' })).status, 422);
    await s.db.collection('users').updateOne({ _id: new ObjectId(owner.userId) }, { $set: { isActive: false } });
    const inactive = await s.snapshot();
    assert.equal((await s.call(owner.token, 'POST', path, body)).status, 401);
    assert.deepEqual(await s.snapshot(), inactive);
    await s.db.collection('users').updateOne({ _id: new ObjectId(owner.userId) }, { $set: { isActive: true } });
    for (const payload of [
        { ...body, actor: 'system' },
        { ...body, effectiveAtUTC: '1900-01-01T00:00:00Z' },
        { ...body, timeZone: '+01:00' }
    ])
        assert.equal((await s.call(owner.token, 'POST', path, payload)).status, 422);
    assert.deepEqual(await s.snapshot(), before, 'rejections preserve all domain and events');
    const savedResponse = await send(body, proof);
    assert.equal(savedResponse.status, 200, (await savedResponse.clone().text()) + apiErrors.join(''));
    const saved = AccountCalendarSchema.parse(await savedResponse.json());
    assert.equal(saved.zone.pendingZone, 'America/New_York');
    // At this instant Berlin is November: this NEW intention schedules December.
    assert.equal(saved.zone.effectiveAtUTC, '2026-12-01T05:00:00.000Z');
    const bson = await s.db.collection('accounts').findOne({ _id: new ObjectId(a._id) });
    assert.equal(saved.zone.accountVersion, bson.__v, 'return actual writer-finished account version');
    const events = await s.db
        .collection('events')
        .find({ accountId: new ObjectId(a._id), code: 'account.timezone.changed' })
        .toArray();
    assert.equal(events.length, 1);
    assert.deepEqual(events[0].actor, { kind: 'user', userId: owner.userId });
    assert.equal(events[0].params.previousEffectiveZone, 'Europe/Berlin');
    const financialAfter = await s.snapshot();
    for (const name of Object.keys(before).filter((name) => !['accounts', 'events', 'userRevisions'].includes(name))) assert.equal(financialAfter[name], before[name], 'zone change must preserve ' + name);
    const committed = await s.snapshot();
    const retry = await send(body, proof); // A retained proof after a lost response.
    assert.equal(retry.status, 200);
    assert.deepEqual(await s.snapshot(), committed);
    assert.equal((await s.call(owner.token, 'POST', path, { ...body, commandId: randomUUID() })).status, 409);
    const cancel = await s.expectCall(owner, 'POST', path, { ...body, timeZone: 'Europe/Berlin', expectedVersion: saved.zone.accountVersion, commandId: randomUUID() });
    assert.equal(cancel.zone.pendingZone, null);
    const cancelled = await s.snapshot();
    await s.expectCall(owner, 'POST', path, { ...body, timeZone: 'Europe/Berlin', expectedVersion: cancel.zone.accountVersion, commandId: randomUUID() });
    assert.deepEqual(await s.snapshot(), cancelled, 'same effective zone without pending is a true no-op');
    const passive = await s.snapshot();
    for (const id of [a._id, other._id]) {
        const current = id === a._id ? '2026-11' : '2026-10';
        assert.equal((await s.expectCall(owner, 'GET', `/api/accounts/${id}`)).calendar.currentMonth, current);
        assert.equal((await s.expectCall(owner, 'GET', `/api/accounts/${id}/planning`)).referenceMonth.slice(0, 7), current);
        assert.equal((await s.expectCall(owner, 'GET', `/api/accounts/${id}/month-view`)).account.monthIso.slice(0, 7), current);
    }
    assert.deepEqual(await s.snapshot(), passive, 'all reads are write-free');
    await s.db.collection('accounts').updateOne({ _id: new ObjectId(a._id) }, { $set: { __v: null } });
    assert.equal((await s.expectCall(owner, 'GET', `/api/accounts/${a._id}`)).calendar.zone.accountVersion, 0);
    const normalized = await s.expectCall(owner, 'POST', path, { timeZone: 'Asia/Tokyo', expectedVersion: 0, commandId: randomUUID() });
    assert.equal(normalized.zone.accountVersion, 2, 'legacy null is atomically claimed, then writer advances it');
    await s.db.collection('accounts').updateOne({ _id: new ObjectId(a._id) }, { $set: { __v: Number.MAX_SAFE_INTEGER } });
    assert.equal((await s.expectCall(owner, 'GET', `/api/accounts/${a._id}`)).calendar.zone.accountVersion, Number.MAX_SAFE_INTEGER);
    const exhausted = await s.snapshot();
    assert.equal((await s.call(owner.token, 'POST', path, { timeZone: 'UTC', expectedVersion: Number.MAX_SAFE_INTEGER, commandId: randomUUID() })).status, 409);
    assert.deepEqual(await s.snapshot(), exhausted);
    await s.db.collection('accounts').updateOne({ _id: new ObjectId(a._id) }, { $set: { __v: 2 } });
    await s.db.collection('accounts').updateOne({ _id: new ObjectId(a._id) }, { $set: { effectiveZone: 'Invalid/Zone', pendingZone: null, effectiveAtUTC: null } });
    const corrupt = await s.snapshot();
    assert.equal((await s.call(owner.token, 'GET', `/api/accounts/${a._id}`)).status, 409);
    assert.equal((await s.call(owner.token, 'POST', path, { timeZone: 'Europe/Berlin', expectedVersion: 2, commandId: randomUUID() })).status, 409);
    assert.deepEqual(await s.snapshot(), corrupt, 'invalid persisted IANA fails closed without writes');
});
