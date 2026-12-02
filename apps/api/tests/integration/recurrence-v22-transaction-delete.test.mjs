import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import { activityStack } from '../fixtures/activity-stack.mjs';

test('V22 deletes only confirmed manual linked parents with their splits and occurrence decision', { timeout: 360000 }, async (t) => {
    const apiAppName = 'v22-linked-delete-test';
    const s = await activityStack(t, {
        instant: '2026-10-15T12:00:00.000Z',
        enableV08: true,
        enableD07: true,
        enableV09AutoEnsure: true,
        enableV11Detail: true,
        enableV19Candidates: true,
        enableV20Link: true,
        enableV21Assignment: true,
        enableV22LinkedDelete: true,
        apiAppName
    });
    const owner = await s.register('v22-owner');
    const member = await s.register('v22-member');
    const outsider = await s.register('v22-outsider');
    const account = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'V22 account' }, 201);
    const accountId = new ObjectId(account._id);
    const membership = await s.expectCall(member, 'POST', '/api/members', { name: 'V22 member', userId: member.userId }, 201);
    await s.db.collection('accounts').updateOne({ _id: accountId }, { $push: { members: { memberId: new ObjectId(membership._id), role: 'member' } } });
    const category = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'V22 energy' }, 201);
    const base = `/api/accounts/${account._id}/recurrences`;
    const current = '2026-10';
    const config = { title: 'V22 template', type: 'expense', expectedAmountMinor: 8000, categoryId: category._id, source: 'shared', paidByMemberId: null, startMonth: '2026-08', intervalMonths: 1, dayOfMonth: 14, notes: null };
    const create = (title) => s.expectCall(owner, 'POST', base, { config: { ...config, title }, currentChoice: 'create', commandId: randomUUID() }, 201);
    const make = (extra = {}) =>
        s.expectCall(
            owner,
            'POST',
            '/api/transactions',
            {
                accountId: account._id,
                title: 'V22 actual payment',
                amountMinor: 9450,
                type: 'expense',
                status: 'booked',
                isFromSharedAccount: true,
                bookDate: '2026-11-03T00:00:00.000Z',
                categoryId: category._id,
                ...extra
            },
            201
        );
    const txPath = (id) => `/api/transactions/${id}`;
    const proofQuery = (proof, choice) => new URLSearchParams({ ...(proof ? { proof } : {}), ...(choice ? { currentChoice: choice } : {}) }).toString();
    const viewPath = (id, proof, choice) => `${txPath(id)}/linked-delete-preview?accountId=${account._id}${proof ? '&' + proofQuery(proof, choice) : ''}`;
    const remove = (who, id, proof, choice) => s.call(who.token, 'DELETE', txPath(id) + (proof ? '?' + proofQuery(proof, choice) : ''));
    const preview = (id, who = owner) => s.expectCall(who, 'GET', viewPath(id));
    const occurs = (root, month) => `${base}/${root.recurrence.id}/occurrences/${month}`;
    const link = async (tx, root, month = current) => {
        const path = occurs(root, month);
        const state = await s.expectCall(owner, 'GET', `${path}/link-preview?transactionId=${tx._id}`);
        await s.expectCall(owner, 'POST', `${path}/link`, {
            commandId: randomUUID(),
            expectedVersion: state.expectedVersion,
            transactionId: tx._id,
            confirmPendingRemoval: Boolean(state.pending),
            proof: state.proof
        });
    };
    const events = s.db.collection('events');
    const slots = s.db.collection('recurrence_occurrences');
    const txs = s.db.collection('transactions');
    const template = await create(config.title);
    const generated = template.occurrence.parent.id;
    const first = await make();
    const split = await make({ parentTransactionId: first._id, title: 'V22 split', amountMinor: 450 });
    const protectedState = await s.snapshot();
    assert.equal((await remove(owner, generated)).status, 422);
    assert.equal((await s.call(owner.token, 'GET', viewPath(generated))).status, 422);
    assert.deepEqual(await s.snapshot(), protectedState);
    await link(first, template);
    const untouched = await s.snapshot();
    const old = await preview(first._id, member);
    assert.equal(old.isCurrent, true);
    assert.equal(old.childCount, 1);
    assert.equal(old.bookDate, '2026-11-03T00:00:00.000Z');
    assert.equal((await s.call(outsider.token, 'GET', viewPath(first._id))).status, 404);
    assert.equal((await remove(outsider, first._id, old.proof, 'release')).status, 404);
    assert.equal((await remove(member, first._id)).status, 422);
    assert.equal((await remove(member, first._id, old.proof)).status, 422);
    assert.deepEqual(await s.snapshot(), untouched);

    await s.expectCall(owner, 'PATCH', txPath(split._id), { amountMinor: 550 });
    const guarded = await s.snapshot();
    assert.equal((await remove(member, first._id, old.proof, 'release')).status, 409);
    const snapshot = await preview(first._id, member);
    assert.notEqual(snapshot.proof, old.proof);
    const admin = s.client.db('admin');
    await admin.command({ configureFailPoint: 'failCommand', mode: { times: 1 }, data: { appName: apiAppName, failCommands: ['insert'], errorCode: 8 } });
    try {
        assert.equal((await remove(member, first._id, snapshot.proof, 'release')).status, 500);
    } finally {
        await admin.command({ configureFailPoint: 'failCommand', mode: 'off' });
    }
    assert.deepEqual(await s.snapshot(), guarded);
    assert.deepEqual(await s.expectCall(member, 'GET', viewPath(first._id, snapshot.proof, 'release')), { state: 'unconfirmed' });
    const finance = () => s.expectCall(owner, 'GET', `/api/accounts/${account._id}/month-view?month=2026-11`);
    const before = await finance();
    const [deleted] = await Promise.all([remove(member, first._id, snapshot.proof, 'release'), s.expectCall(owner, 'POST', `${base}/ensure-current`, {})]);
    assert.equal(deleted.status, 204, deleted.text);
    assert.equal(await txs.countDocuments({ _id: { $in: [new ObjectId(first._id), new ObjectId(split._id)] } }), 0);
    const after = await finance();
    assert.equal(before.kpis.totalSpentMinor - after.kpis.totalSpentMinor, 9450);
    assert.deepEqual(await s.expectCall(member, 'GET', viewPath(first._id, snapshot.proof, 'release')), { state: 'deleted' });
    assert.deepEqual(await s.expectCall(member, 'GET', viewPath(first._id, snapshot.proof, 'skip')), { state: 'unconfirmed' });
    assert.deepEqual(await s.expectCall(owner, 'GET', viewPath(first._id, snapshot.proof, 'release')), { state: 'unconfirmed' });
    assert.equal((await s.call(outsider.token, 'GET', viewPath(first._id, snapshot.proof, 'release'))).status, 404);
    assert.equal((await remove(member, first._id, snapshot.proof, 'release')).status, 404);
    const didDelete = await events.find({ accountId, code: 'transaction.deleted', 'subject.id': first._id }).toArray();
    assert.equal(didDelete.length, 1);
    assert.equal(String(didDelete[0].actor.userId), member.userId);
    assert.equal(didDelete[0].params.childCount, 1);
    assert.equal(await events.countDocuments({ accountId, code: 'occurrence.unlinked', 'params.transactionId': first._id }), 0);
    assert.equal(await events.countDocuments({ accountId, code: 'occurrence.linked', 'params.transactionId': first._id }), 1);
    const resolveSlot = (root, occurrenceKey = current) => slots.findOne({ accountId, recurrenceId: new ObjectId(root.recurrence.id), occurrenceKey });
    assert.equal((await resolveSlot(template)).resolution, 'intentionallyReleased');

    const skip = await make({ title: 'V22 skipped payment' });
    await link(skip, template);
    const skipPreview = await preview(skip._id);
    assert.equal((await remove(owner, skip._id, skipPreview.proof, 'skip')).status, 204);
    assert.equal((await resolveSlot(template)).resolution, 'skipped');
    assert.equal((await s.expectCall(owner, 'POST', `${base}/ensure-current`, {})).outcomes.find((item) => item.recurrenceId === template.recurrence.id).result, 'skipped');

    const oldMonth = '2026-09';
    const past = await make({ title: 'V22 past slot' });
    await link(past, template, oldMonth);
    const historical = await preview(past._id);
    assert.equal(historical.isCurrent, false);
    assert.equal((await remove(owner, past._id, historical.proof)).status, 204);
    assert.equal(await resolveSlot(template, oldMonth), null);

    const rival = await make({ title: 'V22 competing payment' });
    await link(rival, template, oldMonth);
    const rivalPreview = await preview(rival._id);
    const unlink = await s.expectCall(owner, 'GET', `${occurs(template, oldMonth)}/assignment-preview`);
    const [vsDelete, vsUnlink] = await Promise.all([
        remove(owner, rival._id, rivalPreview.proof),
        s.call(member.token, 'POST', `${occurs(template, oldMonth)}/unlink`, { commandId: randomUUID(), expectedVersion: unlink.source.expectedVersion, proof: unlink.proof })
    ]);
    assert.equal(Number(vsDelete.status === 204) + Number(vsUnlink.status === 200), 1, vsDelete.text + vsUnlink.text);
    assert.equal(await resolveSlot(template, oldMonth), null);
    assert.equal(await txs.countDocuments({ _id: new ObjectId(rival._id) }), vsDelete.status === 204 ? 0 : 1);
    const ordinary = await make({ title: 'V22 ordinary payment' });
    assert.equal((await remove(owner, ordinary._id)).status, 204);
});
