import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import { activityStack } from '../fixtures/activity-stack.mjs';

test('V20 links exactly one manual parent and protects finance data, confirmation and activity', { timeout: 360000 }, async (t) => {
    const apiAppName = 'v20-link-test';
    const s = await activityStack(t, {
        instant: '2026-10-15T12:00:00.000Z',
        enableV08: true,
        enableD07: true,
        enableV09AutoEnsure: true,
        enableV11Detail: true,
        enableV19Candidates: true,
        enableV20Link: true,
        apiAppName
    });
    const owner = await s.register('v20-owner');
    const member = await s.register('v20-member');
    const outsider = await s.register('v20-outsider');
    const account = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'V20 account' }, 201);
    const foreign = await s.expectCall(outsider, 'POST', '/api/accounts', { name: 'V20 other account' }, 201);
    const accountId = new ObjectId(account._id);
    const membership = await s.expectCall(member, 'POST', '/api/members', { name: 'V20 member', userId: member.userId }, 201);
    const memberId = new ObjectId(membership._id);
    await s.db.collection('accounts').updateOne({ _id: accountId }, { $push: { members: { memberId, role: 'member' } } });
    const category = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'V20 energy' }, 201);
    const secondCategory = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'V20 other category' }, 201);
    const base = `/api/accounts/${account._id}/recurrences`;
    const config = { title: 'Electricity estimate', type: 'expense', expectedAmountMinor: 8000, categoryId: category._id, source: 'shared', paidByMemberId: null, startMonth: '2026-09', intervalMonths: 1, dayOfMonth: 14, notes: null };
    const create = (title = config.title) => s.expectCall(owner, 'POST', base, { config: { ...config, title }, currentChoice: 'create', commandId: randomUUID() }, 201);
    const url = (root, key = '2026-10') => `${base}/${root.recurrence.id}/occurrences/${key}`;
    const make = (extra = {}, actor = owner) =>
        s.expectCall(
            actor,
            'POST',
            '/api/transactions',
            {
                accountId: account._id,
                title: 'Actual meter reconciliation',
                amountMinor: 9450,
                type: 'expense',
                isFromSharedAccount: true,
                status: 'booked',
                bookDate: '2026-11-03T00:00:00.000Z',
                ...extra
            },
            201
        );
    const preview = (path, transaction, actor = owner, status = 200) => s.expectCall(actor, 'GET', `${path}/link-preview?transactionId=${transaction._id}`, undefined, status);
    const command = (before, confirmPendingRemoval = !!before.pending) => ({
        commandId: randomUUID(),
        expectedVersion: before.expectedVersion,
        transactionId: before.transaction.id,
        proof: before.proof,
        confirmPendingRemoval
    });
    const post = (who, path, body) => s.call(who.token, 'POST', `${path}/link`, body);
    const events = s.db.collection('events');
    const transactions = s.db.collection('transactions');
    const linkedEvents = () => events.find({ accountId, code: 'occurrence.linked' }).toArray();
    const root = await create();
    const path = url(root);
    const duplicate = root.occurrence.parent.id;
    const manual = await make({ categoryId: category._id, isFromSharedAccount: false, paidByMemberId: String(memberId) });
    const split = await make({ parentTransactionId: manual._id, amountMinor: 150, categoryId: category._id });
    const foreignTx = await make({ accountId: foreign._id }, outsider);
    const other = await make({ title: 'Alternative payment' });
    const beforePreview = await s.snapshot();
    const old = await preview(path, manual);
    assert.deepEqual(old.pending.editedFields, []);
    assert.equal((await s.call(outsider.token, 'GET', `${path}/link-preview?transactionId=${manual._id}`)).status, 404);
    await preview(path, foreignTx, owner, 404);
    await preview(path, split, owner, 422);
    assert.deepEqual(await s.snapshot(), beforePreview);

    await s.expectCall(owner, 'PATCH', `/api/transactions/${duplicate}`, { amountMinor: 8500, categoryId: secondCategory._id, isFromSharedAccount: false, paidByMemberId: String(memberId), month: '2026-09' });
    await make({ parentTransactionId: duplicate, amountMinor: 120, categoryId: category._id, status: 'pending', bookDate: null, month: '2026-09' });
    const before = await s.snapshot();
    const edited = await preview(path, manual, member);
    assert.deepEqual(edited.pending.editedFields, ['Betrag', 'Kategorie', 'Zahlungsquelle', 'Finanzmonat', 'Teilbuchungen']);
    assert.equal(edited.pending.childCount, 1);
    assert.equal((await post(owner, path, command(old))).status, 409);
    assert.equal((await post(owner, path, command(edited, false))).status, 422);
    assert.equal((await post(outsider, path, command(edited))).status, 404);
    const admin = s.client.db('admin');
    for (const [failCommand, skip] of [
        ['delete', 0],
        ['update', 1],
        ['insert', 0]
    ]) {
        await admin.command({ configureFailPoint: 'failCommand', mode: skip ? { skip } : { times: 1 }, data: { failCommands: [failCommand], errorCode: 8, appName: apiAppName } });
        try {
            assert.equal((await post(member, path, command(edited))).status, 500, failCommand);
        } finally {
            await admin.command({ configureFailPoint: 'failCommand', mode: 'off' });
        }
        assert.deepEqual(await s.snapshot(), before, failCommand);
    }

    const financialState = async () => {
        const row = await transactions.findOne({ _id: new ObjectId(manual._id) }, { projection: { mutationVersion: 0, provenance: 0 } });
        const child = await transactions.findOne({ _id: new ObjectId(split._id) });
        return { row, child, bookings: await events.find({ accountId, code: 'transaction.booked' }).toArray() };
    };
    const finance = await financialState();
    const request = command(edited);
    const [linked, same, ensured] = await Promise.all([post(member, path, request), post(member, path, request), s.expectCall(owner, 'POST', `${base}/ensure-current`, {})]);
    assert.deepEqual([linked.status, same.status], [200, 200], linked.text + same.text);
    assert.equal([linked, same].filter((result) => result.json.changed).length, 1);
    assert.equal(linked.json.occurrence.resolution, 'manualLinked');
    assert.equal(linked.json.occurrence.parent.id, manual._id);
    assert.equal(linked.json.occurrence.sourceRevisionId, root.recurrence.currentRevision.id);
    assert.equal(ensured.outcomes.find((result) => result.recurrenceId === root.recurrence.id).result, 'existing');
    assert.equal(await transactions.countDocuments({ $or: [{ _id: new ObjectId(duplicate) }, { parentTransactionId: new ObjectId(duplicate) }] }), 0);
    assert.deepEqual(await financialState(), finance);
    const [activity] = await linkedEvents();
    assert.equal(String(activity.actor.userId), member.userId);
    assert.equal(activity.params.transactionId, manual._id);
    assert.equal(activity.params.occurrenceKey, '2026-10');
    const after = await s.snapshot();
    assert.equal((await post(member, path, request)).json.changed, false);
    assert.equal((await post(member, path, { ...request, transactionId: other._id })).status, 409);
    assert.equal((await post(member, path, command(edited))).status, 409);
    await preview(url(root, '2026-09'), manual, owner, 409);
    assert.equal((await s.call(owner.token, 'DELETE', `/api/transactions/${manual._id}`)).status, 422);
    assert.ok([400, 422].includes((await s.call(owner.token, 'PATCH', `/api/transactions/${manual._id}`, { recurrenceId: root.recurrence.id })).status));
    assert.deepEqual(await s.snapshot(), after);

    const second = await create('V20 race template');
    const pending = await make({ title: 'Manually entered pending', status: 'pending', bookDate: null, month: '2026-09' });
    const one = url(second, '2026-09');
    const two = url(root, '2026-09');
    const [openOne, openTwo, competitor] = await Promise.all([preview(one, pending), preview(two, pending), preview(one, other)]);
    const races = await Promise.all([post(owner, one, command(openOne)), post(member, two, command(openTwo)), post(member, one, command(competitor))]);
    assert.ok(
        races.every((result) => [200, 409].includes(result.status)),
        JSON.stringify(races)
    );
    const linkedRace = races.filter((result) => result.status === 200);
    assert.equal(new Set(linkedRace.map((result) => result.json.occurrence.parent.id)).size, linkedRace.length);
    assert.equal(new Set(linkedRace.map((result) => result.json.recurrence.id)).size, linkedRace.length);
    assert.ok(linkedRace.length > 0);
    assert.equal((await linkedEvents()).length, 1 + linkedRace.length);

    const deleteCandidate = await make({ title: 'Deleted concurrently' });
    const third = url(await create('V20 delete race'), '2026-09');
    const deletePreview = await preview(third, deleteCandidate);
    const [againstDelete, deletion] = await Promise.all([post(owner, third, command(deletePreview)), s.call(owner.token, 'DELETE', `/api/transactions/${deleteCandidate._id}`)]);
    assert.ok([200, 404, 409].includes(againstDelete.status), againstDelete.text);
    assert.ok([204, 409, 422].includes(deletion.status), deletion.text);
    assert.equal(Number(againstDelete.status === 200) + Number(deletion.status === 204), 1);
    assert.equal(await s.db.collection('recurrence_occurrences').countDocuments({ parentTransactionId: new ObjectId(deleteCandidate._id) }), againstDelete.status === 200 ? 1 : 0);

    // Model a template first entering its due month before the first Ensure.
    const sparse = await s.expectCall(
        owner,
        'POST',
        base,
        {
            config: { ...config, title: 'V20 first Ensure', startMonth: '2026-11' },
            commandId: randomUUID()
        },
        201
    );
    await s.db.collection('recurrence_revisions').updateOne({ _id: new ObjectId(sparse.recurrence.currentRevision.id) }, { $set: { 'config.startMonth': '2026-10' } });
    const sparseKey = { recurrenceId: new ObjectId(sparse.recurrence.id), occurrenceKey: '2026-10' };
    const slots = s.db.collection('recurrence_occurrences');
    assert.equal(await slots.countDocuments(sparseKey), 0);
    const raceCandidate = await make({ title: 'Payment before first Ensure' });
    const sparsePreview = await preview(url(sparse), raceCandidate);
    assert.equal(sparsePreview.pending, null);
    const [againstEnsure, ensureRun] = await Promise.all([post(owner, url(sparse), command(sparsePreview)), s.expectCall(owner, 'POST', `${base}/ensure-current`, {})]);
    assert.ok([200, 409].includes(againstEnsure.status), againstEnsure.text);
    assert.equal(await slots.countDocuments(sparseKey), 1);
    assert.equal((await slots.findOne(sparseKey)).resolution, againstEnsure.status === 200 ? 'manualLinked' : 'generated');
    const ensureResult = ensureRun.outcomes.find((result) => result.recurrenceId === sparse.recurrence.id);
    assert.ok(againstEnsure.status === 200 ? ['existing', 'blocked'].includes(ensureResult.result) : ensureResult.result === 'created');

    // Historical data may still contain a category reference missing from the account.
    const historical = await s.expectCall(
        owner,
        'POST',
        base,
        {
            config: { ...config, title: 'V20 historical category', categoryId: secondCategory._id, startMonth: '2026-11' },
            commandId: randomUUID()
        },
        201
    );
    await s.db.collection('recurrence_revisions').updateOne({ _id: new ObjectId(historical.recurrence.currentRevision.id) }, { $set: { 'config.startMonth': '2026-09' } });
    const past = url(historical, '2026-09');
    const source = await make({ title: 'Historical manual payment' });
    const historicalPreview = await preview(past, source);
    const categoryPath = `/api/categories/${secondCategory._id}`;
    const denied = await s.expectCall(owner, 'DELETE', categoryPath, undefined, 409);
    assert.equal(denied.error, 'CATEGORY_REFERENCED');
    const legacyCategory = await s.db.collection('categories').deleteOne({ accountId, _id: new ObjectId(secondCategory._id) });
    assert.equal(legacyCategory.deletedCount, 1);
    const historicalCommand = command(historicalPreview);
    const historicalLink = await post(owner, past, historicalCommand);
    assert.equal(historicalLink.status, 200, historicalLink.text);
    assert.equal(historicalLink.json.occurrence.parent.id, source._id);
    assert.equal((await post(owner, past, historicalCommand)).json.changed, false);
});
