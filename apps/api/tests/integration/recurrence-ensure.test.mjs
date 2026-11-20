import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { RecurrenceEnsureResultSchema } from '@tobu/contracts/recurrence-mvp';
import { activityStack } from '../fixtures/activity-stack.mjs';

test('D07 real HTTP/ReplicaSet: current ensure is account scoped, idempotent and emits exactly one atomic generated event', { timeout: 300000 }, async (t) => {
    const s = await activityStack(t, { instant: '2026-11-19T12:00:00.000Z', enableD07: true, dropCommitReply: true });
    const owner = await s.register('d07-owner');
    const outsider = await s.register('d07-outsider');
    const self = await s.expectCall(owner, 'POST', '/api/members', { name: 'D07 owner', userId: owner.userId }, 201);
    const account = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'D07 account', members: [{ memberId: self._id }] }, 201);
    const category = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'D07 category' }, 201);
    const accountId = new ObjectId(account._id);
    const recurrenceId = new ObjectId();
    const revisionId = new ObjectId();
    const timestamp = new Date('2026-11-19T12:00:00.000Z');
    const config = { title: 'Monthly bill', type: 'expense', expectedAmountMinor: 12345, categoryId: new ObjectId(category._id), source: 'shared', paidByMemberId: null, startMonth: '2026-11', intervalMonths: 1, dayOfMonth: 31, notes: 'D07 test' };
    await s.db.collection('recurrence_roots').insertOne({ _id: recurrenceId, accountId, isActive: true, mutationVersion: 1, nextRevisionOrdinal: 2, currentRevisionId: revisionId, createdAt: timestamp, updatedAt: timestamp });
    await s.db.collection('recurrence_revisions').insertOne({ _id: revisionId, accountId, recurrenceId, ordinal: 1, config, actorUserId: new ObjectId(owner.userId), createdAt: timestamp, discardedAt: null });

    const addRecurrence = async ({
        active = true,
        startMonth = '2026-11',
        categoryId = new ObjectId(category._id),
        resolution = null,
        parent = null,
        assignmentRevisionId,
        occurrenceRevisionId,
        assignmentMonth = '2026-11',
        invalidBooked = false,
        origin,
        generatedFromOverride
    } = {}) => {
        const id = new ObjectId();
        const rev = new ObjectId();
        await s.db.collection('recurrence_roots').insertOne({ _id: id, accountId, isActive: active, mutationVersion: 1, nextRevisionOrdinal: 2, currentRevisionId: rev, createdAt: timestamp, updatedAt: timestamp });
        await s.db.collection('recurrence_revisions').insertOne({ _id: rev, accountId, recurrenceId: id, ordinal: 1, config: { ...config, categoryId, startMonth }, actorUserId: new ObjectId(owner.userId), createdAt: timestamp, discardedAt: null });
        if (resolution) {
            const parentId = parent ? new ObjectId() : null;
            if (parent)
                await s.db.collection('transactions').insertOne({
                    _id: parentId,
                    accountId,
                    title: `Existing ${resolution}`,
                    categoryId: new ObjectId(category._id),
                    type: 'expense',
                    amountMinor: 12345,
                    month: new Date('2026-11-01T00:00:00.000Z'),
                    bookDate: parent === 'booked' && !invalidBooked ? new Date('2026-11-15T00:00:00.000Z') : null,
                    status: parent === 'booked' ? 'booked' : 'pending',
                    isFromSharedAccount: true,
                    paidByMemberId: null,
                    parentTransactionId: null,
                    provenance: {
                        origin: origin ?? (resolution === 'manualLinked' ? 'manual' : 'generated'),
                        generatedFrom: (origin ?? (resolution === 'manualLinked' ? 'manual' : 'generated')) === 'generated' ? (generatedFromOverride ?? { recurrenceId: id, occurrenceKey: '2026-11', sourceRevisionId: rev }) : null,
                        currentAssignment: { recurrenceId: id, occurrenceKey: assignmentMonth, sourceRevisionId: assignmentRevisionId ?? rev }
                    }
                });
            await s.db.collection('recurrence_occurrences').insertOne({
                _id: new ObjectId(),
                accountId,
                recurrenceId: id,
                occurrenceKey: '2026-11',
                sourceRevisionId: occurrenceRevisionId ?? rev,
                resolution,
                parentTransactionId: parentId
            });
        }
        return { id, rev };
    };
    const skipped = await addRecurrence({ resolution: 'skipped' });
    const released = await addRecurrence({ resolution: 'intentionallyReleased' });
    const booked = await addRecurrence({ resolution: 'generated', parent: 'booked' });
    const manualLinked = await addRecurrence({ resolution: 'manualLinked', parent: 'pending' });
    const invalidBooked = await addRecurrence({ resolution: 'manualLinked', parent: 'booked', invalidBooked: true });
    const invalidGenerator = await addRecurrence({ resolution: 'manualLinked', parent: 'pending', origin: 'generated', generatedFromOverride: { recurrenceId: new ObjectId(), occurrenceKey: '2026-11', sourceRevisionId: new ObjectId() } });
    const corruptAssignment = await addRecurrence({ resolution: 'generated', parent: 'pending', assignmentMonth: '2026-10' });
    const corruptRevision = await addRecurrence({ resolution: 'skipped', occurrenceRevisionId: new ObjectId() });
    const inactive = await addRecurrence({ active: false });
    const future = await addRecurrence({ startMonth: '2026-12' });
    const invalidReference = await addRecurrence({ categoryId: new ObjectId() });

    const path = `/api/_test/recurrences/${account._id}/ensure-current`;
    assert.equal((await s.call(undefined, 'POST', path, {})).status, 401);
    assert.equal((await s.call(outsider.token, 'POST', path, {})).status, 404);
    assert.equal((await s.call(owner.token, 'POST', path, { month: '1900-01' })).status, 422);

    const before = await s.snapshot();
    const [first, second] = await Promise.all([s.call(owner.token, 'POST', path, {}), s.call(owner.token, 'POST', path, {})]);
    for (const response of [first, second]) {
        assert.equal(response.status, 200, response.text);
        RecurrenceEnsureResultSchema.parse(response.json);
        assert.equal(response.json.accountId, account._id.toLowerCase());
        assert.equal(response.json.currentMonth, '2026-11');
        const results = new Map(response.json.outcomes.map((item) => [item.recurrenceId, item.result]));
        assert.equal(results.size, 10, 'active, due roots only; future and inactive roots are omitted');
        assert.ok(['created', 'existing'].includes(results.get(recurrenceId.toHexString())));
        assert.equal(results.get(skipped.id.toHexString()), 'skipped');
        assert.equal(results.get(released.id.toHexString()), 'released');
        assert.equal(results.get(booked.id.toHexString()), 'existing');
        assert.equal(results.get(manualLinked.id.toHexString()), 'existing');
        assert.equal(results.get(invalidBooked.id.toHexString()), 'blocked');
        assert.equal(results.get(invalidGenerator.id.toHexString()), 'blocked');
        assert.equal(results.get(corruptAssignment.id.toHexString()), 'blocked');
        assert.equal(results.get(corruptRevision.id.toHexString()), 'blocked');
        assert.equal(results.get(invalidReference.id.toHexString()), 'blocked');
        assert.equal(results.has(inactive.id.toHexString()), false);
        assert.equal(results.has(future.id.toHexString()), false);
    }
    const generated = await s.db.collection('transactions').find({ accountId, parentTransactionId: null, 'provenance.currentAssignment.recurrenceId': recurrenceId }).toArray();
    const occurrences = await s.db.collection('recurrence_occurrences').find({ accountId, recurrenceId }).toArray();
    const events = await s.db.collection('events').find({ accountId, code: 'occurrence.generated', 'params.recurrenceId': recurrenceId.toHexString() }).toArray();
    assert.equal(generated.length, 1);
    assert.equal(occurrences.length, 1);
    assert.equal(events.length, 1);
    assert.equal(String(generated[0]._id), String(occurrences[0].parentTransactionId));
    assert.deepEqual(generated[0].provenance, {
        origin: 'generated',
        generatedFrom: { recurrenceId, occurrenceKey: '2026-11', sourceRevisionId: revisionId },
        currentAssignment: { recurrenceId, occurrenceKey: '2026-11', sourceRevisionId: revisionId }
    });
    assert.equal(generated[0].status, 'pending');
    assert.equal(generated[0].notes ?? null, null, 'template notes never copy into the financial transaction');
    assert.equal(generated[0].amountMinor, 12345);
    assert.equal(generated[0].month.toISOString(), '2026-11-01T00:00:00.000Z');
    assert.deepEqual(events[0].actor, { kind: 'system' });
    assert.deepEqual(events[0].trigger, { kind: 'account_open', initiatedByUserId: owner.userId });
    assert.match(events[0].batchId, /^[a-f0-9]{64}$/);

    const lostReplySlot = await addRecurrence();
    s.armCommitReplyLoss();
    const afterLostReply = await s.call(owner.token, 'POST', path, {});
    assert.equal(afterLostReply.status, 200, afterLostReply.text);
    assert.equal(s.lostCommitReplies(), 1, 'the Mongo proxy dropped an actually successful commit reply');
    assert.ok(afterLostReply.json.outcomes.some((item) => item.recurrenceId === lostReplySlot.id.toHexString() && ['created', 'existing'].includes(item.result)));
    assert.equal(await s.db.collection('transactions').countDocuments({ accountId, parentTransactionId: null, 'provenance.currentAssignment.recurrenceId': { $in: [recurrenceId, lostReplySlot.id] } }), 2);
    assert.equal(await s.db.collection('events').countDocuments({ accountId, code: 'occurrence.generated' }), 2);
    const generatedEvents = await s.db.collection('events').find({ accountId, code: 'occurrence.generated' }).toArray();
    assert.equal(new Set(generatedEvents.map((event) => event.batchId)).size, 2, 'separate ensure invocations have separate batches');
    assert.notEqual(generatedEvents[0].batchId, generatedEvents[1].batchId);

    const repeat = await s.call(owner.token, 'POST', path, {});
    assert.equal(repeat.status, 200, repeat.text);
    assert.equal(repeat.json.outcomes.find((item) => item.recurrenceId === recurrenceId.toHexString()).result, 'existing');
    assert.equal((await s.db.collection('events').find({ accountId, code: 'occurrence.generated' }).toArray()).length, 2);
    const after = await s.snapshot();
    assert.notDeepEqual(after, before);
});

test('D07 domain write failure before event insertion aborts the whole real Mongo transaction', { timeout: 300000 }, async (t) => {
    const s = await activityStack(t, { instant: '2026-11-19T12:00:00.000Z', enableD07: true, d07FailureMode: 'throw' });
    const owner = await s.register('d07-abort-owner');
    const self = await s.expectCall(owner, 'POST', '/api/members', { name: 'D07 abort owner', userId: owner.userId }, 201);
    const account = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'D07 abort account', members: [{ memberId: self._id }] }, 201);
    const category = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'D07 abort category' }, 201);
    const accountId = new ObjectId(account._id);
    const recurrenceId = new ObjectId();
    const revisionId = new ObjectId();
    const timestamp = new Date('2026-11-19T12:00:00.000Z');
    await s.db.collection('recurrence_roots').insertOne({ _id: recurrenceId, accountId, isActive: true, mutationVersion: 1, nextRevisionOrdinal: 2, currentRevisionId: revisionId, createdAt: timestamp, updatedAt: timestamp });
    await s.db.collection('recurrence_revisions').insertOne({
        _id: revisionId,
        accountId,
        recurrenceId,
        ordinal: 1,
        config: { title: 'Abort bill', type: 'expense', expectedAmountMinor: 100, categoryId: new ObjectId(category._id), source: 'shared', paidByMemberId: null, startMonth: '2026-11', intervalMonths: 1, dayOfMonth: null, notes: null },
        actorUserId: new ObjectId(owner.userId),
        createdAt: timestamp,
        discardedAt: null
    });
    const before = await s.snapshot();
    const failed = await s.call(owner.token, 'POST', `/api/_test/recurrences/${account._id}/ensure-current`, {});
    assert.equal(failed.status, 200, failed.text);
    assert.equal(failed.json.outcomes.find((item) => item.recurrenceId === recurrenceId.toHexString()).code, 'ROOT_FAILED');
    assert.deepEqual(await s.snapshot(), before, 'transaction removed parent, occurrence and event after the injected pre-event failure');
});

test('D07 reports a committed earlier root when a later root fails', { timeout: 300000 }, async (t) => {
    const appName = 'd07-partial-failure';
    const s = await activityStack(t, { instant: '2026-11-19T12:00:00.000Z', enableD07: true, apiAppName: appName });
    const owner = await s.register('d07-partial-owner');
    const self = await s.expectCall(owner, 'POST', '/api/members', { name: 'D07 partial owner', userId: owner.userId }, 201);
    const account = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'D07 partial account', members: [{ memberId: self._id }] }, 201);
    const category = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'D07 partial category' }, 201);
    const accountId = new ObjectId(account._id);
    const timestamp = new Date('2026-11-19T12:00:00.000Z');
    const insertRoot = async (id) => {
        const revisionId = new ObjectId();
        await s.db.collection('recurrence_roots').insertOne({ _id: id, accountId, isActive: true, mutationVersion: 1, nextRevisionOrdinal: 2, currentRevisionId: revisionId, createdAt: timestamp, updatedAt: timestamp });
        await s.db.collection('recurrence_revisions').insertOne({
            _id: revisionId,
            accountId,
            recurrenceId: id,
            ordinal: 1,
            config: { title: 'Partial bill', type: 'expense', expectedAmountMinor: 100, categoryId: new ObjectId(category._id), source: 'shared', paidByMemberId: null, startMonth: '2026-11', intervalMonths: 1, dayOfMonth: null, notes: null },
            actorUserId: new ObjectId(owner.userId),
            createdAt: timestamp,
            discardedAt: null
        });
    };
    const committedId = new ObjectId('000000000000000000000010');
    const failedId = new ObjectId('000000000000000000000020');
    await insertRoot(committedId);
    await insertRoot(failedId);
    await s.db.admin().command({ configureFailPoint: 'failCommand', mode: { skip: 5 }, data: { failCommands: ['insert'], appName, errorCode: 121 } });
    let response;
    try {
        response = await s.call(owner.token, 'POST', `/api/_test/recurrences/${account._id}/ensure-current`, {});
    } finally {
        await s.db.admin().command({ configureFailPoint: 'failCommand', mode: 'off' });
    }
    assert.equal(response.status, 200, response.text);
    assert.deepEqual(
        response.json.outcomes.map(({ recurrenceId, result, code }) => ({ recurrenceId, result, code })),
        [
            { recurrenceId: committedId.toHexString(), result: 'created', code: undefined },
            { recurrenceId: failedId.toHexString(), result: 'error', code: 'ROOT_FAILED' }
        ]
    );
    assert.equal(await s.db.collection('transactions').countDocuments({ accountId, parentTransactionId: null }), 1);
    assert.equal(await s.db.collection('events').countDocuments({ accountId, code: 'occurrence.generated' }), 1);
});

test('D07 rechecks membership and active user after HTTP account authentication', { timeout: 300000 }, async (t) => {
    const s = await activityStack(t, { instant: '2026-11-19T12:00:00.000Z', enableD07: true, d07AuthRace: true });
    const owner = await s.register('d07-revoke-owner');
    const self = await s.expectCall(owner, 'POST', '/api/members', { name: 'D07 revoke owner', userId: owner.userId }, 201);
    const first = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'D07 revoke membership', members: [{ memberId: self._id }] }, 201);
    const second = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'D07 revoke user', members: [{ memberId: self._id }] }, 201);
    const path = (accountId) => `/api/_test/recurrences/${accountId}/ensure-current`;
    const beforeMembership = await s.snapshot();
    const membership = await s.call(owner.token, 'POST', path(first._id), {}, { 'x-tobu-test-d07-revoke': 'membership' });
    assert.equal(membership.status, 404, membership.text);
    assert.equal(await s.db.collection('transactions').countDocuments({ accountId: new ObjectId(first._id) }), 0);
    assert.equal((await s.snapshot()).events, beforeMembership.events);
    assert.equal(await s.db.collection('events').countDocuments({ accountId: new ObjectId(first._id), code: 'occurrence.generated' }), 0);
    assert.notDeepEqual(await s.snapshot(), beforeMembership, 'only the explicit test hook revoked the account membership');
    const beforeUser = await s.snapshot();
    const user = await s.call(owner.token, 'POST', path(second._id), {}, { 'x-tobu-test-d07-revoke': 'user' });
    assert.equal(user.status, 401, user.text);
    assert.equal(await s.db.collection('transactions').countDocuments({ accountId: new ObjectId(second._id) }), 0);
    const afterUser = await s.snapshot();
    assert.equal(afterUser.transactions, beforeUser.transactions);
    assert.equal(afterUser.events, beforeUser.events);
    assert.equal(await s.db.collection('events').countDocuments({ accountId: new ObjectId(second._id), code: 'occurrence.generated' }), 0);
});

test('D07 rechecks membership and user after its authorization snapshot under concurrent revocation', { timeout: 300000 }, async (t) => {
    const appName = 'd07-revoke-write';
    const s = await activityStack(t, { instant: '2026-11-19T12:00:00.000Z', enableD07: true, apiAppName: appName });
    const owner = await s.register('d07-revoke-write-owner');
    const self = await s.expectCall(owner, 'POST', '/api/members', { name: 'D07 revoke write owner', userId: owner.userId }, 201);
    const accounts = [];
    for (const label of ['membership', 'user']) {
        const account = await s.expectCall(owner, 'POST', '/api/accounts', { name: `D07 revoke during write ${label}`, members: [{ memberId: self._id }] }, 201);
        const category = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: `D07 revoke category ${label}` }, 201);
        const accountId = new ObjectId(account._id);
        const recurrenceId = new ObjectId();
        const revisionId = new ObjectId();
        const timestamp = new Date('2026-11-19T12:00:00.000Z');
        await s.db.collection('recurrence_roots').insertOne({ _id: recurrenceId, accountId, isActive: true, mutationVersion: 1, nextRevisionOrdinal: 2, currentRevisionId: revisionId, createdAt: timestamp, updatedAt: timestamp });
        await s.db.collection('recurrence_revisions').insertOne({
            _id: revisionId,
            accountId,
            recurrenceId,
            ordinal: 1,
            config: { title: 'Revocation race', type: 'expense', expectedAmountMinor: 100, categoryId: new ObjectId(category._id), source: 'shared', paidByMemberId: null, startMonth: '2026-11', intervalMonths: 1, dayOfMonth: null, notes: null },
            actorUserId: new ObjectId(owner.userId),
            createdAt: timestamp,
            discardedAt: null
        });
        accounts.push({ accountId, recurrenceId });
    }

    const runAtWriteFence = async ({ accountId, mutate, expectedStatus }) => {
        const before = await s.snapshot();
        const configured = await s.db.admin().command({
            configureFailPoint: 'failCommand',
            mode: { times: 1 },
            data: { failCommands: ['update'], appName, blockConnection: true, blockTimeMS: 2500 }
        });
        const request = s.call(owner.token, 'POST', `/api/_test/recurrences/${accountId}/ensure-current`, {});
        try {
            await s.db.admin().command({ waitForFailPoint: 'failCommand', timesEntered: configured.count + 1, maxTimeMS: 5000 });
            await mutate();
            const response = await request;
            assert.equal(response.status, expectedStatus, response.text);
        } finally {
            await s.db.admin().command({ configureFailPoint: 'failCommand', mode: 'off' });
        }
        const after = await s.snapshot();
        for (const collection of ['transactions', 'recurrence_occurrences', 'events']) assert.equal(after[collection], before[collection], `${collection} stayed unchanged after authority revocation`);
    };

    await runAtWriteFence({
        ...accounts[0],
        expectedStatus: 404,
        mutate: async () => s.db.collection('accounts').updateOne({ _id: accounts[0].accountId }, { $pull: { members: { memberId: new ObjectId(self._id) } }, $inc: { __v: 1 } })
    });
    await runAtWriteFence({
        ...accounts[1],
        expectedStatus: 401,
        mutate: async () => s.db.collection('users').updateOne({ _id: new ObjectId(owner.userId) }, { $set: { isActive: false } })
    });
});

test('D07 process death between domain writes and event insertion leaves no partial commit', { timeout: 300000 }, async (t) => {
    const s = await activityStack(t, { instant: '2026-11-19T12:00:00.000Z', enableD07: true, d07FailureMode: 'process-crash' });
    const owner = await s.register('d07-crash-owner');
    const self = await s.expectCall(owner, 'POST', '/api/members', { name: 'D07 crash owner', userId: owner.userId }, 201);
    const account = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'D07 crash account', members: [{ memberId: self._id }] }, 201);
    const category = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'D07 crash category' }, 201);
    const accountId = new ObjectId(account._id);
    const recurrenceId = new ObjectId();
    const revisionId = new ObjectId();
    const timestamp = new Date('2026-11-19T12:00:00.000Z');
    await s.db.collection('recurrence_roots').insertOne({ _id: recurrenceId, accountId, isActive: true, mutationVersion: 1, nextRevisionOrdinal: 2, currentRevisionId: revisionId, createdAt: timestamp, updatedAt: timestamp });
    await s.db.collection('recurrence_revisions').insertOne({
        _id: revisionId,
        accountId,
        recurrenceId,
        ordinal: 1,
        config: { title: 'Crash bill', type: 'expense', expectedAmountMinor: 100, categoryId: new ObjectId(category._id), source: 'shared', paidByMemberId: null, startMonth: '2026-11', intervalMonths: 1, dayOfMonth: null, notes: null },
        actorUserId: new ObjectId(owner.userId),
        createdAt: timestamp,
        discardedAt: null
    });
    const before = await s.snapshot();
    const process = s.apiProcess;
    const exited = once(process, 'exit');
    await assert.rejects(s.call(owner.token, 'POST', `/api/_test/recurrences/${account._id}/ensure-current`, {}));
    assert.deepEqual(await exited, [86, null], 'the isolated API process actually exited at the domain/event boundary');
    assert.deepEqual(await s.snapshot(), before, 'Mongo aborts the in-flight transaction when its API process dies');
});

test('D07 serializes P04 calendar, root revision and competing skip/release writes', { timeout: 300000 }, async (t) => {
    const appName = 'd07-race-fixture';
    const s = await activityStack(t, { instant: '2026-12-01T05:00:00.000Z', enableD07: true, apiAppName: appName });
    const owner = await s.register('d07-races-owner');
    const self = await s.expectCall(owner, 'POST', '/api/members', { name: 'D07 races owner', userId: owner.userId }, 201);
    const account = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'D07 races account', members: [{ memberId: self._id }] }, 201);
    const category = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'D07 races category' }, 201);
    const accountId = new ObjectId(account._id);
    const path = `/api/_test/recurrences/${account._id}/ensure-current`;
    const timestamp = new Date('2026-12-01T05:00:00.000Z');
    const currentMonth = '2026-12';
    const addRoot = async (startMonth = currentMonth) => {
        const id = new ObjectId();
        const revisionId = new ObjectId();
        await s.db.collection('recurrence_roots').insertOne({ _id: id, accountId, isActive: true, mutationVersion: 1, nextRevisionOrdinal: 2, currentRevisionId: revisionId, createdAt: timestamp, updatedAt: timestamp });
        await s.db.collection('recurrence_revisions').insertOne({
            _id: revisionId,
            accountId,
            recurrenceId: id,
            ordinal: 1,
            config: { title: 'Race bill', type: 'expense', expectedAmountMinor: 100, categoryId: new ObjectId(category._id), source: 'shared', paidByMemberId: null, startMonth, intervalMonths: 1, dayOfMonth: null, notes: null },
            actorUserId: new ObjectId(owner.userId),
            createdAt: timestamp,
            discardedAt: null
        });
        return { id, revisionId };
    };
    const runBlocked = async (command, mutate) => {
        const configured = await s.db.admin().command({
            configureFailPoint: 'failCommand',
            mode: { times: 1 },
            data: { failCommands: [command], appName, blockConnection: true, blockTimeMS: 2500 }
        });
        const request = s.call(owner.token, 'POST', path, {});
        try {
            await s.db.admin().command({ waitForFailPoint: 'failCommand', timesEntered: configured.count + 1, maxTimeMS: 5000 });
            await mutate();
            return await request;
        } finally {
            await s.db.admin().command({ configureFailPoint: 'failCommand', mode: 'off' });
        }
    };

    // A concurrent P04 account-calendar plan changes the same account document while D07 is in flight.
    const calendarRoot = await addRoot();
    // Seed a valid prior P04 plan; the frozen clock is exactly its effective boundary.
    await s.db.collection('accounts').updateOne({ _id: accountId }, { $set: { effectiveZone: 'Europe/Berlin', pendingZone: 'America/New_York', effectiveAtUTC: timestamp } });
    const calendarResponse = await runBlocked('update', async () => {
        const current = await s.expectCall(owner, 'GET', `/api/accounts/${account._id}`);
        const planned = await s.call(owner.token, 'POST', `/api/accounts/${account._id}/time-zone`, {
            timeZone: 'Pacific/Auckland',
            expectedVersion: current.calendar.zone.accountVersion,
            commandId: randomUUID()
        });
        assert.equal(planned.status, 200, planned.text);
        assert.equal(planned.json.currentMonth, currentMonth, 'P04 applies the existing plan at the effective boundary');
    });
    assert.equal(calendarResponse.status, 200, calendarResponse.text);
    assert.equal(calendarResponse.json.currentMonth, currentMonth);
    assert.equal(calendarResponse.json.outcomes.find((item) => item.recurrenceId === calendarRoot.id.toHexString()).result, 'created');
    assert.equal((await s.db.collection('transactions').findOne({ accountId, 'provenance.currentAssignment.recurrenceId': calendarRoot.id })).month.toISOString(), '2026-12-01T00:00:00.000Z');

    // A concurrent root/revision command changes both its CAS state and the shared account revision.
    const staleRoot = await addRoot();
    const staleResponse = await runBlocked('update', async () => {
        const nextRevisionId = new ObjectId();
        const session = s.client.startSession();
        try {
            await session.withTransaction(async () => {
                await s.db.collection('recurrence_revisions').insertOne(
                    {
                        _id: nextRevisionId,
                        accountId,
                        recurrenceId: staleRoot.id,
                        ordinal: 2,
                        config: {
                            title: 'Revised future bill',
                            type: 'expense',
                            expectedAmountMinor: 100,
                            categoryId: new ObjectId(category._id),
                            source: 'shared',
                            paidByMemberId: null,
                            startMonth: '2027-01',
                            intervalMonths: 1,
                            dayOfMonth: null,
                            notes: null
                        },
                        actorUserId: new ObjectId(owner.userId),
                        createdAt: timestamp,
                        discardedAt: null
                    },
                    { session }
                );
                await s.db.collection('recurrence_roots').updateOne({ _id: staleRoot.id }, { $set: { currentRevisionId: nextRevisionId, mutationVersion: 2, nextRevisionOrdinal: 3 } }, { session });
                await s.db.collection('accounts').updateOne({ _id: accountId }, { $inc: { __v: 1 } }, { session });
            });
        } finally {
            await session.endSession();
        }
    });
    assert.equal(staleResponse.status, 200, staleResponse.text);
    assert.equal(staleResponse.json.outcomes.find((item) => item.recurrenceId === staleRoot.id.toHexString()).code, 'VERSION_STALE');
    assert.equal(await s.db.collection('recurrence_occurrences').countDocuments({ accountId, recurrenceId: staleRoot.id }), 0);

    // A skip that commits while Ensure is paused wins the unique occurrence slot; retry reads it as a no-op.
    const skippedRoot = await addRoot();
    const skipResponse = await runBlocked('insert', async () => {
        await s.db
            .collection('recurrence_occurrences')
            .insertOne({ _id: new ObjectId(), accountId, recurrenceId: skippedRoot.id, occurrenceKey: currentMonth, sourceRevisionId: skippedRoot.revisionId, resolution: 'skipped', parentTransactionId: null });
        await s.db.collection('accounts').updateOne({ _id: accountId }, { $inc: { __v: 1 } });
    });
    assert.equal(skipResponse.status, 200, skipResponse.text);
    assert.equal(skipResponse.json.outcomes.find((item) => item.recurrenceId === skippedRoot.id.toHexString()).result, 'skipped');
    assert.equal(await s.db.collection('transactions').countDocuments({ accountId, 'provenance.currentAssignment.recurrenceId': skippedRoot.id }), 0);

    // Intentionally released slots have the same race behavior and can never be regenerated.
    const releasedRoot = await addRoot();
    const releaseResponse = await runBlocked('insert', async () => {
        await s.db
            .collection('recurrence_occurrences')
            .insertOne({ _id: new ObjectId(), accountId, recurrenceId: releasedRoot.id, occurrenceKey: currentMonth, sourceRevisionId: releasedRoot.revisionId, resolution: 'intentionallyReleased', parentTransactionId: null });
        await s.db.collection('accounts').updateOne({ _id: accountId }, { $inc: { __v: 1 } });
    });
    assert.equal(releaseResponse.status, 200, releaseResponse.text);
    assert.equal(releaseResponse.json.outcomes.find((item) => item.recurrenceId === releasedRoot.id.toHexString()).result, 'released');
    assert.equal(await s.db.collection('transactions').countDocuments({ accountId, 'provenance.currentAssignment.recurrenceId': releasedRoot.id }), 0);
});
