import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import { activityStack } from '../fixtures/activity-stack.mjs';

test('V15 explicitly releases, regenerates and skips individual occurrence slots', { timeout: 300000 }, async (t) => {
    const apiAppName = 'v15-occurrence-test';
    const s = await activityStack(t, { instant: '2026-10-15T12:00:00.000Z', enableV08: true, enableD07: true, enableV09AutoEnsure: true, enableV11Detail: true, apiAppName });
    const owner = await s.register('v15-owner');
    const outsider = await s.register('v15-outsider');
    const member = await s.expectCall(owner, 'POST', '/api/members', { name: 'V15 Owner', userId: owner.userId }, 201);
    const account = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'V15 account', members: [{ memberId: member._id }] }, 201);
    const category = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'V15 category' }, 201);
    const base = `/api/accounts/${account._id}/recurrences`;
    const config = { title: 'V15 skip bill', type: 'expense', expectedAmountMinor: 1600, categoryId: category._id, source: 'shared', paidByMemberId: null, startMonth: '2026-10', intervalMonths: 1, dayOfMonth: null, notes: null };
    const create = (title = config.title) => s.expectCall(owner, 'POST', base, { config: { ...config, title }, currentChoice: 'create', commandId: randomUUID() }, 201);
    const created = await create();
    const root = `${base}/${created.recurrence.id}`;
    const action = (key, name) => `${root}/occurrences/${key}/${name}`;
    const ensure = () => s.expectCall(owner, 'POST', `${base}/ensure-current`, {});
    const parent = created.occurrence.parent.id;
    const txPath = `/api/transactions/${parent}`;
    const id = new ObjectId(parent);
    const count = () => s.db.collection('transactions').countDocuments({ accountId: new ObjectId(account._id) });
    const current = '2026-10';
    const future = '2026-11';
    const body = (version, rest = {}) => ({ expectedVersion: version, commandId: randomUUID(), ...rest });
    const skip = (version, pending) => body(version, { confirmPendingRemoval: !!pending, ...(pending ? { pending } : {}) });
    const detail = () => s.expectCall(owner, 'GET', root);
    const changedBefore = await s.snapshot();
    assert.equal((await s.call(outsider.token, 'POST', action(current, 'skip'), skip(1))).status, 404);
    assert.equal((await s.call(owner.token, 'DELETE', txPath)).status, 422);
    assert.deepEqual(await s.snapshot(), changedBefore);

    const futureSkip = await s.expectCall(owner, 'POST', action(future, 'skip'), skip(1));
    assert.equal(futureSkip.occurrence.resolution, 'skipped');
    assert.equal(await count(), 1);
    const futureUnskip = await s.expectCall(owner, 'POST', action(future, 'unskip'), body(2));
    assert.equal(futureUnskip.occurrence, null);
    assert.equal(await count(), 1);

    await s.expectCall(
        owner,
        'POST',
        '/api/transactions',
        {
            accountId: account._id,
            parentTransactionId: parent,
            title: 'Skip split child',
            categoryId: category._id,
            type: 'expense',
            status: 'pending',
            amountMinor: 100,
            isFromSharedAccount: true,
            month: current
        },
        201
    );
    const changed = await detail();
    const parentVersion = changed.recent.find((item) => item.occurrenceKey === current).parent.mutationVersion;
    assert.ok(parentVersion > 0);
    const beforeStale = await s.snapshot();
    assert.equal((await s.call(owner.token, 'POST', action(current, 'skip'), skip(3, { id: parent, version: 0 }))).status, 409);
    assert.deepEqual(await s.snapshot(), beforeStale);
    const command = skip(3, { id: parent, version: parentVersion });
    const adminDb = s.client.db('admin');
    await adminDb.command({ configureFailPoint: 'failCommand', mode: { times: 1 }, data: { failCommands: ['commitTransaction'], errorCode: 8, appName: apiAppName } });
    try {
        assert.equal((await s.call(owner.token, 'POST', action(current, 'skip'), command)).status, 500);
    } finally {
        await adminDb.command({ configureFailPoint: 'failCommand', mode: 'off' });
    }
    assert.deepEqual(await s.snapshot(), beforeStale);
    const [first, duplicate, concurrentEnsure] = await Promise.all([s.expectCall(owner, 'POST', action(current, 'skip'), command), s.expectCall(owner, 'POST', action(current, 'skip'), command), ensure()]);
    const responses = [first, duplicate];
    assert.ok(['existing', 'skipped'].includes(concurrentEnsure.outcomes.find((item) => item.recurrenceId === created.recurrence.id).result));
    assert.equal(responses.filter((item) => item.changed).length, 1);
    const removed = responses[0];
    assert.equal(removed.occurrence.resolution, 'skipped');
    assert.equal(await count(), 0);
    assert.equal((await ensure()).outcomes.find((item) => item.recurrenceId === created.recurrence.id).result, 'skipped');
    assert.equal(await s.db.collection('transactions').countDocuments({ $or: [{ _id: id }, { parentTransactionId: id }] }), 0);
    const replay = await s.expectCall(owner, 'POST', action(current, 'skip'), command);
    assert.equal(replay.changed, false);
    assert.equal((await s.call(owner.token, 'POST', action(current, 'unskip'), body(4))).status, 422);
    const currentRelease = await s.expectCall(owner, 'POST', action(current, 'unskip'), body(4, { currentChoice: 'release' }));
    assert.equal(currentRelease.occurrence.resolution, 'intentionallyReleased');
    assert.equal((await ensure()).outcomes.find((item) => item.recurrenceId === created.recurrence.id).result, 'released');
    assert.equal(await count(), 0);

    const second = await create('V15 concurrency and generation');
    const secondRoot = `${base}/${second.recurrence.id}/occurrences/${current}`;
    const secondParent = second.occurrence.parent.id;
    await s.expectCall(owner, 'POST', `${secondRoot}/skip`, skip(1, { id: secondParent, version: 0 }));
    const generated = await s.expectCall(owner, 'POST', `${secondRoot}/unskip`, body(2, { currentChoice: 'generate' }));
    assert.equal(generated.occurrence.resolution, 'generated');
    assert.notEqual(generated.occurrence.parent.id, secondParent);
    const newParent = generated.occurrence.parent.id;
    const [booking, skipping] = await Promise.all([
        s.call(owner.token, 'PATCH', `/api/transactions/${newParent}`, { status: 'booked', bookDate: '2026-10-20T00:00:00.000Z' }),
        s.call(owner.token, 'POST', `${secondRoot}/skip`, skip(3, { id: newParent, version: 0 }))
    ]);
    assert.equal([booking, skipping].filter((result) => result.status === 200).length, 1);
    if (booking.status === 200) assert.equal(skipping.status, 422);
    else assert.equal(booking.status, 404);
    const finalSlot = await s.db.collection('recurrence_occurrences').findOne({ recurrenceId: new ObjectId(second.recurrence.id), occurrenceKey: current });
    const finalTx = await s.db.collection('transactions').findOne({ _id: new ObjectId(newParent) });
    assert.equal(booking.status === 200 ? finalTx?.status : finalTx, booking.status === 200 ? 'booked' : null);
    assert.equal(finalSlot.resolution, booking.status === 200 ? 'generated' : 'skipped');
    const events = await s.db
        .collection('events')
        .find({ accountId: new ObjectId(account._id), code: 'occurrence.skipped', 'params.recurrenceId': created.recurrence.id, 'params.occurrenceKey': current })
        .toArray();
    assert.equal(events.length, 1);
    assert.equal(String(events[0].actor.userId), owner.userId);

    const past = '2026-09';
    await s.db.collection('recurrence_occurrences').insertOne({
        accountId: new ObjectId(account._id),
        recurrenceId: new ObjectId(created.recurrence.id),
        occurrenceKey: past,
        sourceRevisionId: new ObjectId(created.recurrence.currentRevision.id),
        resolution: 'skipped',
        parentTransactionId: null
    });
    const countBeforePast = await count();
    const pastResult = await s.expectCall(owner, 'POST', action(past, 'unskip'), body(5));
    assert.equal(pastResult.occurrence, null);
    assert.equal(await count(), countBeforePast);

    const third = await create('V15 confirmed booking');
    const thirdParent = third.occurrence.parent.id;
    await s.expectCall(owner, 'PATCH', `/api/transactions/${thirdParent}`, { status: 'booked', bookDate: '2026-10-20T00:00:00.000Z' });
    const beforeBooked = await s.snapshot();
    const blocked = await s.call(owner.token, 'POST', `${base}/${third.recurrence.id}/occurrences/${current}/skip`, skip(1, { id: thirdParent, version: 1 }));
    assert.equal(blocked.status, 422);
    assert.deepEqual(await s.snapshot(), beforeBooked);
});
