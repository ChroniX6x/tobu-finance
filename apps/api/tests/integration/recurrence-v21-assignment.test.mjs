import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import { activityStack } from '../fixtures/activity-stack.mjs';

test('V21 reassigns and unlinks booked generated and manual parents without changing finance', { timeout: 360000 }, async (t) => {
    const apiAppName = 'v21-assignment-test';
    const s = await activityStack(t, {
        instant: '2026-10-15T12:00:00.000Z',
        enableV08: true,
        enableD07: true,
        enableV09AutoEnsure: true,
        enableV11Detail: true,
        enableV19Candidates: true,
        enableV20Link: true,
        enableV21Assignment: true,
        apiAppName
    });
    const owner = await s.register('v21-owner');
    const member = await s.register('v21-member');
    const outsider = await s.register('v21-outsider');
    const account = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'V21 account' }, 201);
    const foreign = await s.expectCall(outsider, 'POST', '/api/accounts', { name: 'V21 foreign' }, 201);
    const accountId = new ObjectId(account._id);
    const membership = await s.expectCall(member, 'POST', '/api/members', { name: 'V21 member', userId: member.userId }, 201);
    await s.db.collection('accounts').updateOne({ _id: accountId }, { $push: { members: { memberId: new ObjectId(membership._id), role: 'member' } } });
    const category = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'V21 energy' }, 201);
    const foreignCategory = await s.expectCall(outsider, 'POST', '/api/categories', { accountId: foreign._id, name: 'V21 foreign energy' }, 201);
    const base = `/api/accounts/${account._id}/recurrences`;
    const config = { title: 'V21 source', type: 'expense', expectedAmountMinor: 8000, categoryId: category._id, source: 'shared', paidByMemberId: null, startMonth: '2026-08', intervalMonths: 1, dayOfMonth: 14, notes: null };
    const create = (title, accountId = account._id, categoryId = category._id, who = owner) =>
        s.expectCall(who, 'POST', `/api/accounts/${accountId}/recurrences`, { config: { ...config, title, categoryId }, currentChoice: 'create', commandId: randomUUID() }, 201);
    const slot = (created, occurrenceKey = '2026-10') => ({ recurrenceId: created.recurrence.id, occurrenceKey });
    const path = ({ recurrenceId, occurrenceKey }) => `${base}/${recurrenceId}/occurrences/${occurrenceKey}`;
    const previewPath = (source, target) => `${path(source)}/assignment-preview${target ? `?targetRecurrenceId=${target.recurrenceId}&targetOccurrenceKey=${target.occurrenceKey}` : ''}`;
    const preview = (source, target, who = owner) => s.expectCall(who, 'GET', previewPath(source, target));
    const command = (before, currentChoice) => ({
        commandId: randomUUID(),
        expectedVersion: before.source.expectedVersion,
        proof: before.proof,
        ...(currentChoice ? { currentChoice } : {}),
        ...(before.target ? { target: { recurrenceId: before.target.recurrenceId, occurrenceKey: before.target.occurrenceKey, expectedVersion: before.target.expectedVersion }, confirmPendingRemoval: !!before.pending } : {})
    });
    const source = slot(await create('V21 source'));
    const targetTemplate = await create('V21 destination');
    const target = slot(targetTemplate, '2026-09');
    const foreignSlot = slot(await create('V21 external', foreign._id, foreignCategory._id, outsider));
    const transactions = s.db.collection('transactions');
    const events = s.db.collection('events');
    const slots = s.db.collection('recurrence_occurrences');
    await slots.insertOne({
        accountId,
        recurrenceId: new ObjectId(target.recurrenceId),
        occurrenceKey: target.occurrenceKey,
        sourceRevisionId: new ObjectId(targetTemplate.recurrence.currentRevision.id),
        resolution: 'intentionallyReleased',
        parentTransactionId: null
    });
    const sourceId = (await slots.findOne({ recurrenceId: new ObjectId(source.recurrenceId), occurrenceKey: source.occurrenceKey })).parentTransactionId;
    const protectedPath = `/api/transactions/${sourceId}`;
    const make = (extra = {}) =>
        s.expectCall(
            owner,
            'POST',
            '/api/transactions',
            {
                accountId: account._id,
                title: 'V21 actual payment',
                amountMinor: 9400,
                type: 'expense',
                status: 'pending',
                isFromSharedAccount: true,
                month: '2026-10',
                ...extra
            },
            201
        );
    const split = await make({ parentTransactionId: String(sourceId), amountMinor: 300, categoryId: category._id });
    await s.expectCall(owner, 'PATCH', protectedPath, { status: 'booked', amountMinor: 9450, bookDate: '2026-11-03T00:00:00.000Z', isFromSharedAccount: false, paidByMemberId: membership._id });
    const finance = async () => {
        const { account: summary, members, quickStats, charts, insights } = await s.expectCall(owner, 'GET', `/api/accounts/${account._id}/overview`);
        return {
            parent: await transactions.findOne({ _id: sourceId }, { projection: { mutationVersion: 0, 'provenance.currentAssignment': 0 } }),
            child: await transactions.findOne({ _id: new ObjectId(split._id) }),
            overview: { summary, members, quickStats, charts, insights },
            actualMonth: await s.expectCall(owner, 'GET', `/api/accounts/${account._id}/month-view?month=2026-11`),
            booked: await events.find({ accountId, code: 'transaction.booked' }).toArray()
        };
    };
    const initial = await finance();
    const before = await s.snapshot();
    const state = await preview(source, target, member);
    assert.equal(state.current, true);
    assert.equal(state.parent.provenance.origin, 'generated');
    assert.equal((await s.call(outsider.token, 'GET', previewPath(source, target))).status, 404);
    assert.equal((await s.call(owner.token, 'GET', previewPath(source, foreignSlot))).status, 404);
    assert.equal((await s.call(owner.token, 'GET', previewPath(source, source))).status, 409);
    assert.equal((await s.call(member.token, 'POST', `${path(source)}/reassign`, command(state))).status, 422);
    assert.deepEqual(await s.snapshot(), before);

    const request = command(state, 'release');
    const admin = s.client.db('admin');
    await admin.command({ configureFailPoint: 'failCommand', mode: { times: 1 }, data: { appName: apiAppName, failCommands: ['insert'], errorCode: 8 } });
    try {
        assert.equal((await s.call(member.token, 'POST', `${path(source)}/reassign`, request)).status, 500);
    } finally {
        await admin.command({ configureFailPoint: 'failCommand', mode: 'off' });
    }
    assert.deepEqual(await s.snapshot(), before);
    const [first, second, ensureRace] = await Promise.all([
        s.expectCall(member, 'POST', `${path(source)}/reassign`, request),
        s.expectCall(member, 'POST', `${path(source)}/reassign`, request),
        s.expectCall(owner, 'POST', `${base}/ensure-current`, {})
    ]);
    assert.ok(['existing', 'released'].includes(ensureRace.outcomes.find((result) => result.recurrenceId === source.recurrenceId).result));
    assert.equal([first, second].filter((result) => result.changed).length, 1);
    assert.equal([first, second].find((result) => result.changed).occurrence.parent.id, String(sourceId));
    assert.equal([first, second].find((result) => !result.changed).occurrence, null);
    let ensured = await s.expectCall(owner, 'POST', `${base}/ensure-current`, {});
    assert.equal(ensured.outcomes.find((result) => result.recurrenceId === source.recurrenceId).result, 'released');
    assert.equal((await s.call(member.token, 'PATCH', protectedPath, { status: 'pending' })).status, 422);
    assert.deepEqual(await finance(), initial);

    const unlink = await preview(target, null);
    assert.equal(unlink.current, false);
    const removed = await s.expectCall(owner, 'POST', `${path(target)}/unlink`, command(unlink));
    assert.equal(removed.occurrence, null);
    assert.equal((await transactions.findOne({ _id: sourceId })).provenance.currentAssignment, null);
    assert.equal(await slots.countDocuments({ parentTransactionId: sourceId }), 0);
    assert.equal((await s.expectCall(member, 'POST', `${path(source)}/reassign`, request)).occurrence, null);
    assert.deepEqual(await finance(), initial);
    const activity = await events.find({ accountId, code: { $in: ['occurrence.reassigned', 'occurrence.unlinked'] } }).toArray();
    const reassigned = activity.find((event) => event.code === 'occurrence.reassigned');
    assert.equal(String(reassigned.actor.userId), member.userId);
    assert.equal(reassigned.params.previousOccurrenceKey, source.occurrenceKey);
    assert.equal(reassigned.params.occurrenceKey, target.occurrenceKey);
    assert.equal(activity.length, 2);

    const manual = await make();
    const currentTarget = slot(targetTemplate);
    const linkedPreview = await s.expectCall(owner, 'GET', `${path(currentTarget)}/link-preview?transactionId=${manual._id}`);
    await s.expectCall(owner, 'POST', `${path(currentTarget)}/link`, {
        commandId: randomUUID(),
        expectedVersion: linkedPreview.expectedVersion,
        proof: linkedPreview.proof,
        transactionId: manual._id,
        confirmPendingRemoval: true
    });
    const generate = await preview(currentTarget, null);
    assert.equal(generate.canGenerate, true);
    const generateCommand = command(generate, 'generate');
    const [replacement, generationRetry] = await Promise.all([s.expectCall(owner, 'POST', `${path(currentTarget)}/unlink`, generateCommand), s.expectCall(owner, 'POST', `${path(currentTarget)}/unlink`, generateCommand)]);
    assert.equal([replacement, generationRetry].filter((result) => result.changed).length, 1);
    const generated = [replacement, generationRetry].find((result) => result.changed).occurrence;
    assert.equal(generated.resolution, 'generated');
    assert.notEqual(generated.parent.id, manual._id);
    assert.equal((await transactions.findOne({ _id: new ObjectId(manual._id) })).provenance.currentAssignment, null);
    ensured = await s.expectCall(owner, 'POST', `${base}/ensure-current`, {});
    assert.equal(ensured.outcomes.find((result) => result.recurrenceId === currentTarget.recurrenceId).result, 'existing');

    const rival = await make({ title: 'V21 competing payment' });
    const vacant = slot(targetTemplate, '2026-08');
    const linkInput = (state, id) => ({ commandId: randomUUID(), expectedVersion: state.expectedVersion, proof: state.proof, transactionId: id, confirmPendingRemoval: !!state.pending });
    const oldManual = await s.expectCall(owner, 'GET', `${path(target)}/link-preview?transactionId=${manual._id}`);
    await s.expectCall(owner, 'POST', `${path(target)}/link`, linkInput(oldManual, manual._id));
    const move = await preview(target, vacant);
    const join = await s.expectCall(owner, 'GET', `${path(vacant)}/link-preview?transactionId=${rival._id}`);
    const competing = await Promise.all([s.call(owner.token, 'POST', `${path(target)}/reassign`, command(move)), s.call(owner.token, 'POST', `${path(vacant)}/link`, linkInput(join, rival._id))]);
    assert.deepEqual(competing.map((result) => result.status).sort(), [200, 409], JSON.stringify(competing));
    assert.equal(await slots.countDocuments({ recurrenceId: new ObjectId(vacant.recurrenceId), occurrenceKey: vacant.occurrenceKey }), 1);
});
