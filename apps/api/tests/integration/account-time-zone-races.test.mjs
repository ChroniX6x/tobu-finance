import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import { activityStack } from '../fixtures/activity-stack.mjs';

function observe(child) {
    const mongo = [];
    child.on('message', (message) => {
        if (message.type === 'mongo') mongo.push(message);
    });
    const wait = (predicate) =>
        new Promise((resolve, reject) => {
            const done = (error, value) => {
                clearTimeout(timer);
                child.off('message', message);
                child.off('exit', exit);
                if (error) reject(error);
                else resolve(value);
            };
            const message = (value) => {
                if (predicate(value)) done(null, value);
            };
            const exit = (code) => done(new Error(`P04 fixture exited: ${code}`));
            const timer = setTimeout(() => done(new Error('P04 IPC checkpoint not reached')), 10000);
            child.on('message', message);
            child.on('exit', exit);
        });
    const control = async (op, args = {}) => {
        const id = randomUUID();
        const reply = wait((message) => message.type === 'ack' && message.id === id);
        child.send({ op, id, ...args });
        return reply;
    };
    return { mongo, wait, control };
}

test('P04 TZ-08/13/14/15: real account CAS consumers, owner races, commit failure, lost HTTP reply and restart; no D07 domain claims', { timeout: 240000 }, async (t) => {
    const s = await activityStack(t, { instant: '2026-10-15T12:00:00.000Z', apiEntry: fileURLToPath(new URL('../fixtures/account-time-zone-server.mjs', import.meta.url)) });
    let watcher = observe(s.apiProcess);
    const owner = await s.register('p04-race-owner');
    const second = await s.register('p04-race-second');
    const stranger = await s.register('p04-race-stranger');
    const a = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'P04 CAS' }, 201);
    const b = await s.expectCall(second, 'POST', '/api/accounts', { name: 'Second owner source' }, 201);
    // Isolated membership fixture; generic CRUD deliberately cannot assign another user's private member.
    const firstMember = a.members.find((member) => member.role === 'owner').memberId;
    const secondMember = b.members.find((member) => member.role === 'owner').memberId;
    await s.db.collection('accounts').updateOne({ _id: new ObjectId(a._id) }, { $push: { members: { memberId: new ObjectId(secondMember), role: 'owner' } } });
    const path = `/api/accounts/${a._id}/time-zone`;
    const current = async () => (await s.expectCall(owner, 'GET', `/api/accounts/${a._id}`)).calendar;
    const body = async (timeZone) => ({ timeZone, expectedVersion: (await current()).zone.accountVersion, commandId: randomUUID() });
    const raw = (payload, proof) =>
        fetch(s.base + path, {
            method: 'POST',
            signal: AbortSignal.timeout(15000),
            headers: { authorization: `Bearer ${owner.token}`, 'content-type': 'application/json', ...(proof ? { 'X-Tobu-Mutation': proof } : {}) },
            body: JSON.stringify(payload)
        });
    const proofFor = async (payload) => {
        const before = await s.snapshot();
        const response = await raw(payload);
        assert.equal(response.status, 428);
        const proof = (await response.json()).mutationProof;
        assert.ok(proof);
        assert.deepEqual(await s.snapshot(), before, 'negotiate before pausing: zero writes');
        return proof;
    };
    const zoneEvents = () => s.db.collection('events').countDocuments({ accountId: new ObjectId(a._id), code: 'account.timezone.changed' });

    // Consumer reads old snapshot, owner commits, real Mongo write conflict forces a fresh consumer attempt.
    await watcher.control('arm', { point: 'consumer', accountId: a._id });
    const consumerPaused = watcher.wait((message) => message.type === 'paused' && message.point === 'consumer');
    const consuming = s.call(owner.token, 'POST', '/api/p04-calendar-consumer', { accountId: a._id });
    await consumerPaused;
    const planned = await s.expectCall(owner, 'POST', path, await body('America/New_York'));
    await watcher.control('release');
    const consumed = await consuming;
    assert.equal(consumed.status, 200, consumed.text);
    assert.ok(consumed.json.attempts >= 2, 'real write-conflict retry, not merely a repeated read');
    assert.equal(consumed.json.snapshot.zone.accountVersion, planned.zone.accountVersion);
    assert.equal(consumed.json.snapshot.currentMonth, '2026-10');

    // Reverse ordering: owner has its signed proof and old snapshot; another consumer claims the account first.
    const reverse = await body('UTC');
    const reverseProof = await proofFor(reverse);
    const eventsBeforeReverse = await zoneEvents();
    await watcher.control('arm', { point: 'zone', accountId: a._id });
    const zonePaused = watcher.wait((message) => message.type === 'paused' && message.point === 'zone');
    const changing = raw(reverse, reverseProof);
    await zonePaused;
    await s.expectCall(owner, 'POST', '/api/p04-calendar-consumer', { accountId: a._id });
    await watcher.control('release');
    assert.equal((await changing).status, 409);
    assert.equal(await zoneEvents(), eventsBeforeReverse);

    // Both choices differ from the existing pending NY plan: exactly one concurrent owner wins.
    const version = (await current()).zone.accountVersion;
    const beforeParallel = await zoneEvents();
    const parallel = await Promise.all(
        [
            [owner, 'Asia/Tokyo'],
            [second, 'Pacific/Auckland']
        ].map(([user, timeZone]) => s.call(user.token, 'POST', path, { timeZone, expectedVersion: version, commandId: randomUUID() }))
    );
    assert.deepEqual(parallel.map((result) => result.status).sort(), [200, 409]);
    assert.equal(await zoneEvents(), beforeParallel + 1);
    const foreignBefore = await s.snapshot();
    assert.equal((await s.call(stranger.token, 'POST', '/api/p04-calendar-consumer', { accountId: a._id })).status, 404);
    assert.deepEqual(await s.snapshot(), foreignBefore);

    // Actual Mongo event-insert failure aborts both account changes and user/member revision writes.
    const rejected = await body('UTC');
    const rejectedProof = await proofFor(rejected);
    const beforeFault = await s.snapshot();
    try {
        await s.db.admin().command({ configureFailPoint: 'failCommand', mode: { times: 1 }, data: { failCommands: ['insert'], appName: 'tobu-p04-fixture', errorCode: 8 } });
        assert.equal((await raw(rejected, rejectedProof)).status, 500);
    } finally {
        await s.db.admin().command({ configureFailPoint: 'failCommand', mode: 'off' });
    }
    assert.deepEqual(await s.snapshot(), beforeFault, 'actual insert failure rolls back complete BSON');

    // Actual socket loss after activityRoute committed. Same body/proof recovers after a fresh API process.
    await watcher.control('drop-reply');
    const dropped = watcher.wait((message) => message.type === 'committed-reply-dropped');
    await assert.rejects(raw(rejected, rejectedProof), (error) => error instanceof TypeError);
    await dropped;
    const committed = await s.snapshot();
    await s.restart();
    watcher = observe(s.apiProcess);
    const replayed = await raw(rejected, rejectedProof);
    assert.equal(replayed.status, 200);
    assert.deepEqual(await s.snapshot(), committed, 'restart/readback must not reexecute domain or event writes');

    // Server executes commit but reports unknown once; driver retry must not duplicate the new zone event.
    const unknown = await body('America/New_York');
    const unknownProof = await proofFor(unknown);
    const eventsBeforeUnknown = await zoneEvents();
    const commitsBefore = watcher.mongo.filter((message) => message.command === 'commitTransaction').length;
    try {
        await s.db.admin().command({
            configureFailPoint: 'failCommand',
            mode: { times: 1 },
            data: { failCommands: ['commitTransaction'], appName: 'tobu-p04-fixture', writeConcernError: { code: 64, errmsg: 'P04 commit reply unavailable' }, errorLabels: ['UnknownTransactionCommitResult'] }
        });
        assert.equal((await raw(unknown, unknownProof)).status, 200);
    } finally {
        await s.db.admin().command({ configureFailPoint: 'failCommand', mode: 'off' });
    }
    assert.ok(watcher.mongo.filter((message) => message.command === 'commitTransaction').length >= commitsBefore + 2);
    assert.equal(await zoneEvents(), eventsBeforeUnknown + 1);

    // A lost no-op reply must not let the SAME proof become a fresh write after the month changes.
    const noop = await body('America/New_York');
    const noopProof = await proofFor(noop);
    const beforeNoop = await s.snapshot();
    await watcher.control('drop-reply');
    const noopDropped = watcher.wait((message) => message.type === 'committed-reply-dropped');
    await assert.rejects(raw(noop, noopProof), (error) => error instanceof TypeError);
    await noopDropped;
    assert.deepEqual(await s.snapshot(), beforeNoop, 'signed no-op and lost reply write nothing');
    await watcher.control('clock', { instant: '2026-11-01T01:00:00.000Z' });
    assert.equal((await raw(noop, noopProof)).status, 409, 'retained no-op proof cannot authorize December replanning');
    assert.deepEqual(await s.snapshot(), beforeNoop);

    // Crossing a stored boundary is a pure read; the next owner decision starts from the now-effective NY zone.
    const passiveBefore = await s.snapshot();
    for (const [instant, effectiveZone, pendingZone] of [
        ['2026-11-01T03:59:59.999Z', 'Europe/Berlin', 'America/New_York'],
        ['2026-11-01T04:00:00.000Z', 'America/New_York', null],
        ['2026-11-01T04:00:00.001Z', 'America/New_York', null]
    ]) {
        await watcher.control('clock', { instant });
        const projected = await current();
        assert.equal(projected.zone.effectiveZone, effectiveZone);
        assert.equal(projected.zone.pendingZone, pendingZone);
        assert.equal(projected.currentMonth, '2026-11');
    }
    assert.deepEqual(await s.snapshot(), passiveBefore, 'no system event or DB write from passive activation');
    const next = await s.expectCall(owner, 'POST', path, await body('Asia/Tokyo'));
    assert.equal(next.zone.effectiveZone, 'America/New_York');
    assert.equal(next.zone.effectiveAtUTC, '2026-12-01T05:00:00.000Z');

    // Permission revocation after the committing proof and real account snapshot, not during 428 negotiation.
    const revoked = await body('UTC');
    const revokedProof = await proofFor(revoked);
    await watcher.control('arm', { point: 'zone', accountId: a._id });
    const revokePaused = watcher.wait((message) => message.type === 'paused' && message.point === 'zone');
    const revokedWrite = raw(revoked, revokedProof);
    await revokePaused;
    await s.expectCall(second, 'PATCH', `/api/accounts/${a._id}`, {
        members: [
            { memberId: firstMember, role: 'member' },
            { memberId: secondMember, role: 'owner' }
        ]
    });
    const afterRevocation = await s.snapshot();
    await watcher.control('release');
    assert.equal((await revokedWrite).status, 403);
    assert.deepEqual(await s.snapshot(), afterRevocation, 'revoked zone action adds no hidden account or event mutation');
});
