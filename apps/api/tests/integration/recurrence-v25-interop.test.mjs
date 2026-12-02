import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import { monthKeyToAnchor } from '@tobu/contracts/calendar';
import { ApiAccountOverviewSchema, ApiMonthViewSchema } from '@tobu/contracts/views';
import { activityStack } from '../fixtures/activity-stack.mjs';

test('V25 groups unresolved bookings and resolves account-scoped month and Activity links', { timeout: 360000 }, async (t) => {
    const s = await activityStack(t, {
        instant: '2026-10-15T12:00:00.000Z',
        enableV08: true,
        enableD07: true,
        enableV09AutoEnsure: true,
        enableV11Detail: true,
        enableV19Candidates: true,
        enableV20Link: true,
        enableV23Delete: true,
        enableV25Interop: true
    });
    const owner = await s.register('v25-owner');
    const outsider = await s.register('v25-outsider');
    const account = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'V25 account' }, 201);
    const foreign = await s.expectCall(outsider, 'POST', '/api/accounts', { name: 'V25 other' }, 201);
    const accountId = new ObjectId(account._id);
    const base = `/api/accounts/${account._id}`;
    const category = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'V25 rent' }, 201);
    const config = { title: 'V25 Rent', type: 'expense', expectedAmountMinor: 9100, categoryId: category._id, source: 'shared', paidByMemberId: null, startMonth: '2026-08', intervalMonths: 1, dayOfMonth: 10, notes: null };
    const create = (title, startMonth = config.startMonth) =>
        s.expectCall(
            owner,
            'POST',
            `${base}/recurrences`,
            {
                config: { ...config, title, startMonth },
                ...(startMonth <= '2026-10' ? { currentChoice: 'create' } : {}),
                commandId: randomUUID()
            },
            201
        );
    const template = await create(config.title);
    const recurrenceId = new ObjectId(template.recurrence.id);
    const root = `${base}/recurrences/${recurrenceId}`;
    const txs = s.db.collection('transactions');
    const slots = s.db.collection('recurrence_occurrences');
    const events = s.db.collection('events');
    const currentId = new ObjectId(template.occurrence.parent.id);
    const parent = await txs.findOne({ _id: currentId, accountId });
    const currentSlot = await slots.findOne({ recurrenceId, occurrenceKey: '2026-10' });
    const historical = async (occurrenceKey, title, source = parent, slot = currentSlot) => {
        const _id = new ObjectId();
        const ref = { ...source.provenance.generatedFrom, occurrenceKey };
        await txs.insertOne({ ...source, _id, title, month: monthKeyToAnchor(occurrenceKey), provenance: { origin: 'generated', generatedFrom: ref, currentAssignment: ref } });
        await slots.insertOne({ ...slot, _id: new ObjectId(), occurrenceKey, parentTransactionId: _id });
        return _id;
    };
    const august = await historical('2026-08', 'V25 August');
    const september = await historical('2026-09', 'V25 September');
    await s.expectCall(
        owner,
        'POST',
        '/api/transactions',
        {
            accountId: account._id,
            parentTransactionId: String(august),
            title: 'Split excluded',
            amountMinor: 100,
            type: 'expense',
            month: '2026-08',
            status: 'pending',
            isFromSharedAccount: true,
            categoryId: category._id
        },
        201
    );
    const overview = async () => ApiAccountOverviewSchema.parse(await s.expectCall(owner, 'GET', `${base}/overview`));
    const month = async (key) => ApiMonthViewSchema.parse(await s.expectCall(owner, 'GET', `${base}/month-view?month=${key}`));
    const transactionRow = async (id) => (await s.expectCall(owner, 'GET', `/api/transactions?accountId=${account._id}&transactionId=${id}`)).items[0];
    const attention = (data) => data.insights.flatMap((item) => (item.recurrenceAttention ? [item.recurrenceAttention] : []));
    const before = await s.snapshot();
    const initial = await overview();
    const groups = attention(initial);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].recurrenceId, String(recurrenceId));
    assert.deepEqual(
        groups[0].bookings.map((item) => [item.transactionId, item.occurrenceKey]),
        [
            [String(august), '2026-08'],
            [String(september), '2026-09']
        ]
    );
    assert.equal(initial.quickStats.pendingRecurringCount, 1);
    const augustMonth = await month('2026-08');
    assert.deepEqual((await transactionRow(august)).recurrenceOccurrenceLink, { recurrenceId: String(recurrenceId), occurrenceKey: '2026-08' });
    assert.deepEqual(
        augustMonth.recurrenceBookings.map((item) => item.transactionId),
        [String(august)]
    );
    const october = await month('2026-10');
    assert.deepEqual(
        october.recurrenceBookings.map((item) => item.transactionId),
        [String(currentId)]
    );
    assert.equal((await s.expectCall(owner, 'GET', `${root}/history?fromMonth=2026-08&toMonth=2026-08`)).items[0].parent.id, String(august));
    const created = await s.expectCall(owner, 'GET', `${base}/activity?code=recurrence.created&subjectKind=recurrence&subjectId=${recurrenceId}`);
    assert.equal(created.items.length, 1);
    assert.equal(created.items[0].actor.kind, 'user');
    assert.equal(created.items[0].trigger.kind, 'user_action');
    assert.equal(created.items[0].recurrenceTarget.recurrenceId, String(recurrenceId));
    assert.equal(created.items[0].recurrenceTarget.revisionId, template.recurrence.currentRevision.id);
    const generated = await s.expectCall(owner, 'GET', `${base}/activity?code=occurrence.generated`);
    assert.equal(generated.items[0].recurrenceTarget.occurrenceKey, '2026-10');
    const page = await s.expectCall(owner, 'GET', `${base}/activity?limit=1`);
    assert.ok(page.nextCursor);
    const next = await s.expectCall(owner, 'GET', `${base}/activity?limit=1&cursor=${encodeURIComponent(page.nextCursor)}`);
    assert.notEqual(page.items[0].id, next.items[0].id);
    assert.equal((await s.call(outsider.token, 'GET', `${base}/activity`)).status, 404);
    assert.equal((await s.call(outsider.token, 'GET', `${base}/overview`)).status, 404);
    assert.equal((await s.call(outsider.token, 'GET', `${base}/month-view?month=2026-08`)).status, 404);
    const foreignGroup = await s.expectCall(outsider, 'GET', `/api/accounts/${foreign._id}/activity?subjectKind=recurrence&subjectId=${recurrenceId}`);
    assert.deepEqual(foreignGroup.items, []);
    await s.expectCall(owner, 'POST', `${base}/recurrences/ensure-current`, {});
    assert.deepEqual(await s.snapshot(), before);

    await txs.updateOne({ _id: august, accountId }, { $set: { 'provenance.generatedFrom.occurrenceKey': '2026-09' } });
    assert.deepEqual(
        attention(await overview())[0].bookings.map((item) => item.transactionId),
        [String(september)]
    );
    assert.deepEqual((await month('2026-08')).recurrenceBookings, []);
    assert.equal((await transactionRow(august)).recurrenceOccurrenceLink, null);
    await txs.updateOne({ _id: august, accountId }, { $set: { 'provenance.generatedFrom.occurrenceKey': '2026-08' } });

    await s.expectCall(owner, 'PATCH', `/api/transactions/${august}`, { status: 'booked', bookDate: '2026-10-10T00:00:00.000Z' });
    assert.deepEqual(
        attention(await overview())[0].bookings.map((item) => item.transactionId),
        [String(september)]
    );
    const moved = (await month('2026-10')).recurrenceBookings.find((item) => item.transactionId === String(august));
    assert.equal(moved.occurrenceKey, '2026-08');
    assert.equal(moved.financialMonth, '2026-10');
    assert.equal(moved.status, 'booked');
    assert.equal((await month('2026-08')).kpis.totalSpentMinor, augustMonth.kpis.totalSpentMinor);

    const detail = await s.expectCall(owner, 'GET', root);
    const deactivated = await s.expectCall(owner, 'POST', `${root}/deactivate`, { expectedVersion: detail.recurrence.mutationVersion, commandId: randomUUID() });
    assert.equal(attention(await overview())[0].bookings[0].transactionId, String(september));
    await s.expectCall(owner, 'POST', `${root}/occurrences/2026-09/skip`, {
        expectedVersion: deactivated.recurrence.mutationVersion,
        commandId: randomUUID(),
        confirmPendingRemoval: true,
        pending: { id: String(september), version: parent.mutationVersion ?? 0 }
    });
    assert.deepEqual(attention(await overview()), []);

    const linkedTemplate = await create('V25 manual resolution');
    const linkedRoot = `${base}/recurrences/${linkedTemplate.recurrence.id}`;
    const linkedRootId = new ObjectId(linkedTemplate.recurrence.id);
    const linkedCurrentId = new ObjectId(linkedTemplate.occurrence.parent.id);
    await historical('2026-09', 'V25 pending to replace', await txs.findOne({ _id: linkedCurrentId, accountId }), await slots.findOne({ recurrenceId: linkedRootId, occurrenceKey: '2026-10' }));
    assert.equal(attention(await overview()).length, 1);
    const manual = await s.expectCall(
        owner,
        'POST',
        '/api/transactions',
        {
            accountId: account._id,
            title: 'V25 manual paid booking',
            amountMinor: 9100,
            type: 'expense',
            status: 'booked',
            bookDate: '2026-09-10T00:00:00.000Z',
            isFromSharedAccount: true,
            categoryId: category._id
        },
        201
    );
    const linkPath = `${linkedRoot}/occurrences/2026-09`;
    const link = await s.expectCall(owner, 'GET', `${linkPath}/link-preview?transactionId=${manual._id}`);
    await s.expectCall(owner, 'POST', `${linkPath}/link`, { expectedVersion: link.expectedVersion, commandId: randomUUID(), transactionId: manual._id, confirmPendingRemoval: true, proof: link.proof });
    assert.deepEqual(attention(await overview()), []);
    assert.ok((await month('2026-09')).recurrenceBookings.some((item) => item.transactionId === manual._id));
    assert.deepEqual((await transactionRow(manual._id)).recurrenceOccurrenceLink, { recurrenceId: linkedTemplate.recurrence.id, occurrenceKey: '2026-09' });

    const systemTemplate = await create('V25 system generated');
    const systemRootId = new ObjectId(systemTemplate.recurrence.id);
    await slots.deleteOne({ accountId, recurrenceId: systemRootId, occurrenceKey: '2026-10' });
    await txs.deleteOne({ accountId, _id: new ObjectId(systemTemplate.occurrence.parent.id) });
    await s.expectCall(owner, 'POST', `${base}/recurrences/ensure-current`, {});
    const systemEvents = await s.expectCall(owner, 'GET', `${base}/activity?code=occurrence.generated&actorKind=system`);
    const systemEvent = systemEvents.items.find((item) => item.recurrenceTarget?.recurrenceId === String(systemRootId));
    assert.ok(systemEvent);
    assert.equal(systemEvent.trigger.kind, 'account_open');

    const retiredCategory = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'V25 retired' }, 201);
    const retired = await s.expectCall(
        owner,
        'POST',
        `${base}/recurrences`,
        {
            config: { ...config, title: 'V25 missing current category', categoryId: retiredCategory._id },
            currentChoice: 'skip',
            commandId: randomUUID()
        },
        201
    );
    const retiredRoot = retired.recurrence.id;
    await s.db.collection('categories').deleteOne({ accountId, _id: new ObjectId(retiredCategory._id) });
    const historicalEvent = await events.findOne({ accountId, code: 'occurrence.skipped', 'params.recurrenceId': retiredRoot });
    const masked = (await s.expectCall(owner, 'GET', `${base}/activity?code=occurrence.skipped`)).items.find((item) => item.id === String(historicalEvent._id));
    assert.equal(masked.detailsUnavailable, true);
    assert.equal(masked.recurrenceTarget, undefined);
    const revision = await s.expectCall(owner, 'GET', `${base}/activity?code=recurrence.created&subjectKind=recurrence&subjectId=${retiredRoot}`);
    assert.equal(revision.items[0].recurrenceTarget.revisionId, retired.recurrence.currentRevision.id);

    const unused = await create('V25 Deleted', '2026-11');
    const unusedPath = `${base}/recurrences/${unused.recurrence.id}`;
    const deletePreview = await s.expectCall(owner, 'GET', `${unusedPath}/delete-preview`);
    await s.expectCall(owner, 'DELETE', unusedPath, { expectedVersion: deletePreview.expectedVersion, proof: deletePreview.proof, confirmedTitle: deletePreview.title, confirm: true }, 204);
    const deleteEvents = await s.expectCall(owner, 'GET', `${base}/activity?code=recurrence.deleted`);
    assert.equal(deleteEvents.items.length, 1);
    assert.equal(deleteEvents.items[0].subject, null);
    assert.equal(deleteEvents.items[0].recurrenceTarget, undefined);
    assert.equal(deleteEvents.items[0].detailsUnavailable, true);

    for (let i = 0; i < 10; i++) await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: `V25 timeline ${i}` }, 201);
    const timeline = (await overview()).timeline;
    assert.equal(timeline.length, 20);
    assert.ok(timeline.every((entry) => entry.text && entry.user && entry.trigger));
    assert.equal(await events.countDocuments({ accountId, code: 'recurrence.deleted' }), 1);
});
