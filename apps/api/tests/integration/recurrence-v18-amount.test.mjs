import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import { activityStack } from '../fixtures/activity-stack.mjs';

test('V18 confirms an optional amount revision atomically and replays its committed result', { timeout: 300000 }, async (t) => {
    const s = await activityStack(t, { instant: '2026-10-15T12:00:00.000Z', enableV08: true, enableV11Detail: true, enableV18Amount: true });
    const owner = await s.register('v18-owner');
    const stranger = await s.register('v18-stranger');
    const account = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'V18 account' }, 201);
    await s.expectCall(stranger, 'POST', '/api/accounts', { name: 'Separate V18 account' }, 201);
    const member = await s.db.collection('members').findOne({ userId: new ObjectId(stranger.userId) });
    const accounts = s.db.collection('accounts');
    const category = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'Electricity' }, 201);
    const endpoint = `/api/accounts/${account._id}/recurrences`;
    const create = (title, expectedAmountMinor) =>
        s.expectCall(
            owner,
            'POST',
            endpoint,
            {
                config: { title, expectedAmountMinor, type: 'expense', categoryId: category._id, source: 'shared', paidByMemberId: null, startMonth: '2026-10', intervalMonths: 1, dayOfMonth: 3, notes: 'Keep this note' },
                currentChoice: 'create',
                commandId: randomUUID()
            },
            201
        );
    const tx = s.db.collection('transactions');
    const slots = s.db.collection('recurrence_occurrences');
    const revisions = s.db.collection('recurrence_revisions');
    const events = s.db.collection('events');
    const day = '2026-11-03T00:00:00.000Z';
    const readBooking = async (id) => (await s.expectCall(owner, 'GET', `/api/transactions?accountId=${account._id}&transactionId=${id}`)).items[0];
    const patch = (amountMinor, versions) => ({
        status: 'booked',
        amountMinor,
        bookDate: day,
        ...(versions ? { adoptTemplateAmount: { expectedVersion: versions.expectedVersion, transactionVersion: versions.transactionVersion, commandId: randomUUID() } } : {})
    });

    const ordinary = await create('Ordinary confirmation', 4500);
    await s.expectCall(owner, 'PATCH', `/api/transactions/${ordinary.occurrence.parent.id}`, patch(5000));
    assert.equal(await revisions.countDocuments({ recurrenceId: new ObjectId(ordinary.recurrence.id) }), 1);
    const equal = await create('Equal amount', 800);
    const equalId = equal.occurrence.parent.id;
    await s.expectCall(owner, 'PATCH', `/api/transactions/${equalId}`, patch(800, (await readBooking(equalId)).generatedBooking.amountAdoption));
    assert.equal(await revisions.countDocuments({ recurrenceId: new ObjectId(equal.recurrence.id) }), 1);
    assert.equal(await events.countDocuments({ code: 'recurrence.config.updated' }), 0);

    const created = await create('Electricity bill', 0);
    const parentId = created.occurrence.parent.id;
    const parentObjectId = new ObjectId(parentId);
    const recurrenceId = new ObjectId(created.recurrence.id);
    const path = `/api/transactions/${parentId}`;
    const original = await tx.findOne({ _id: parentObjectId });
    const slot = await slots.findOne({ recurrenceId });
    const source = await revisions.findOne({ recurrenceId });
    await s.expectCall(owner, 'PATCH', path, { amountMinor: 1600 });
    const split = await s.expectCall(
        owner,
        'POST',
        '/api/transactions',
        {
            accountId: account._id,
            parentTransactionId: parentId,
            title: 'Meter charges',
            type: 'expense',
            categoryId: category._id,
            status: 'pending',
            isFromSharedAccount: true,
            month: '2026-10',
            amountMinor: 700
        },
        201
    );
    const historicalIds = [];
    for (const [month, status] of [
        ['2026-08', 'pending'],
        ['2026-09', 'booked']
    ]) {
        const _id = new ObjectId();
        const generatedFrom = { ...original.provenance.generatedFrom, occurrenceKey: month };
        const historical = {
            ...original,
            _id,
            amountMinor: 777,
            month: new Date(`${month}-01T00:00:00.000Z`),
            status,
            bookDate: status === 'booked' ? new Date(`${month}-03T00:00:00.000Z`) : null,
            provenance: { origin: 'generated', generatedFrom, currentAssignment: generatedFrom }
        };
        await tx.insertOne(historical);
        await slots.insertOne({ ...slot, _id: new ObjectId(), occurrenceKey: month, parentTransactionId: _id });
        historicalIds.push(_id);
    }
    const readHistorical = () =>
        tx
            .find({ _id: { $in: historicalIds } })
            .sort({ _id: 1 })
            .toArray();
    const historical = await readHistorical();
    const previousVersions = (await readBooking(parentId)).generatedBooking.amountAdoption;
    await s.expectCall(owner, 'PATCH', `${endpoint}/${recurrenceId}`, { config: { notes: 'Latest template note' }, expectedVersion: previousVersions.expectedVersion, confirmPendingConflicts: true, commandId: randomUUID() });
    const priorRevision = await revisions.findOne({ recurrenceId, ordinal: 2 });
    const versions = (await readBooking(parentId)).generatedBooking.amountAdoption;
    const body = patch(9200, versions);
    const before = await s.snapshot();
    assert.equal((await s.call(stranger.token, 'PATCH', path, body)).status, 404);
    assert.equal((await s.call(owner.token, 'PATCH', `/api/transactions/${split._id}`, body)).json.error, 'TEMPLATE_AMOUNT_ADOPTION_REQUIRES_GENERATED_CONFIRM');
    assert.equal((await s.call(owner.token, 'PATCH', path, patch(0, versions))).json.error, 'GENERATED_BOOKING_REQUIRES_AMOUNT');
    assert.equal((await s.call(owner.token, 'PATCH', path, patch(9200, previousVersions))).json.error, 'VERSION_STALE');
    assert.equal((await s.call(owner.token, 'PATCH', path, { ...body, adoptTemplateAmount: { ...body.adoptTemplateAmount, transactionVersion: versions.transactionVersion + 1 } })).json.error, 'VERSION_STALE');
    assert.deepEqual(await s.snapshot(), before);

    const [{ options }] = await s.db.listCollections({ name: 'events' }).toArray();
    await s.db.command({ collMod: 'events', validator: { $and: [options.validator, { code: { $ne: 'recurrence.config.updated' } }] } });
    try {
        assert.equal((await s.call(owner.token, 'PATCH', path, body)).status, 500);
        assert.deepEqual(await s.snapshot(), before);
    } finally {
        await s.db.command({ collMod: 'events', validator: options.validator });
    }
    const send = (proof, user = owner) =>
        fetch(s.base + path, {
            method: 'PATCH',
            headers: { authorization: `Bearer ${user.token}`, 'content-type': 'application/json', ...(proof ? { 'x-tobu-mutation': proof } : {}) },
            body: JSON.stringify(body)
        });
    const accountId = new ObjectId(account._id);
    await accounts.updateOne({ _id: accountId }, { $push: { members: { memberId: member._id, role: 'member' } } });
    const memberChallenge = await send(undefined, stranger);
    assert.equal(memberChallenge.status, 428);
    const memberProof = (await memberChallenge.json()).mutationProof;
    await accounts.updateOne({ _id: accountId }, { $pull: { members: { memberId: member._id } } });
    const revoked = await send(memberProof, stranger);
    assert.equal(revoked.status, 404);
    await revoked.text();
    assert.deepEqual(await s.snapshot(), before);
    const challenge = await send();
    assert.equal(challenge.status, 428);
    const { mutationProof } = await challenge.json();
    assert.deepEqual(await s.snapshot(), before);
    const first = await send(mutationProof);
    assert.equal(first.status, 200, await first.clone().text());
    await first.body.cancel();
    const committed = await s.snapshot();
    const replay = await send(mutationProof);
    assert.equal(replay.status, 200);
    const booked = await replay.json();
    assert.deepEqual(await s.snapshot(), committed);
    assert.equal(booked.month, '2026-11-01T00:00:00.000Z');
    assert.equal(booked.amountMinor, 9200);
    assert.equal(booked.status, 'booked');
    const storedSplit = await tx.findOne({ _id: new ObjectId(split._id) });
    assert.equal(storedSplit.amountMinor, 700);
    assert.equal(storedSplit.bookDate.toISOString(), day);
    assert.equal(storedSplit.month.toISOString(), booked.month);
    assert.equal(storedSplit.status, 'booked');
    const monthView = (month) => s.expectCall(owner, 'GET', `/api/accounts/${account._id}/month-view?month=${month}`);
    assert.equal((await monthView('2026-10')).kpis.totalSpentMinor, 0);
    assert.equal((await monthView('2026-11')).kpis.totalSpentMinor, 15000);
    assert.equal(booked.provenance.generatedFrom.sourceRevisionId, String(source._id));
    assert.deepEqual(await slots.findOne({ _id: slot._id }), slot);
    assert.deepEqual(await readHistorical(), historical);
    assert.deepEqual(await revisions.findOne({ _id: source._id }), source);
    const revision = await revisions.findOne({ recurrenceId, ordinal: 3 });
    assert.deepEqual(revision.config, { ...priorRevision.config, expectedAmountMinor: 9200 });
    const storedBooking = await events.findOne({ code: 'transaction.booked', 'subject.id': parentId });
    assert.equal(await events.countDocuments({ code: 'transaction.booked', 'subject.id': parentId }), 1);
    const configAction = await events.findOne({ code: 'recurrence.config.updated', commandId: storedBooking.commandId });
    assert.equal(await events.countDocuments({ code: 'recurrence.config.updated', commandId: storedBooking.commandId }), 1);
    assert.deepEqual(configAction.params, { recurrenceId: String(recurrenceId), revisionId: String(revision._id), previousRevisionId: String(priorRevision._id), changedFields: ['expectedAmountMinor'] });
    assert.deepEqual(configAction.actor, storedBooking.actor);
    assert.equal((await readBooking(parentId)).generatedBooking.amountAdoption, undefined);

    const concurrent = await create('Concurrent confirmation', 555);
    const concurrentParent = concurrent.occurrence.parent.id;
    const concurrentVersions = (await readBooking(concurrentParent)).generatedBooking.amountAdoption;
    const attempts = await Promise.all([600, 700].map((amount) => s.call(owner.token, 'PATCH', `/api/transactions/${concurrentParent}`, patch(amount, concurrentVersions))));
    assert.deepEqual(attempts.map(({ status }) => status).sort(), [200, 409]);
    assert.equal(await revisions.countDocuments({ recurrenceId: new ObjectId(concurrent.recurrence.id) }), 2);
    assert.equal(await events.countDocuments({ code: 'transaction.booked', 'subject.id': concurrentParent }), 1);
});
