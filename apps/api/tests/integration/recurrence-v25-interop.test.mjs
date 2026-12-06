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
        enableV10List: true,
        enableV11Detail: true,
        enableV19Candidates: true,
        enableV20Link: true,
        enableV21Assignment: true,
        enableV22LinkedDelete: true,
        enableV23Delete: true,
        enableV24Discard: true,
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
    const unresolved = await transactionRow(august);
    assert.equal(unresolved.recurrenceOccurrenceLink, null);
    assert.equal(unresolved.recurrenceAssignment, undefined);
    assert.equal(unresolved.generatedBooking?.recurrenceId, undefined);
    assert.equal(unresolved.generatedBooking?.sourceRevisionId, undefined);
    assert.equal(unresolved.provenance, undefined);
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

    await t.test('V27 detached generated booking retains the historical source', async () => {
        await slots.updateOne({ accountId, recurrenceId, occurrenceKey: '2026-08' }, { $set: { resolution: 'intentionallyReleased', parentTransactionId: null } });
        await txs.updateOne({ _id: august, accountId }, { $set: { 'provenance.currentAssignment': null } });
        const row = await transactionRow(august);
        assert.equal(row.recurrenceOccurrenceLink, null);
        assert.equal(row.recurrenceAssignment, undefined);
        assert.equal(row.generatedBooking.recurrenceId, String(recurrenceId));
        assert.equal(row.generatedBooking.sourceRevisionId, template.recurrence.currentRevision.id);
        await s.expectCall(owner, 'GET', `${root}/revisions?revisionId=${row.generatedBooking.sourceRevisionId}`);
    });

    await t.test('V27 HTTP Edit and Ensure keep one pending booking and event under concurrency', async () => {
        const raceId = new ObjectId();
        const revisionId = new ObjectId();
        const createdAt = new Date('2026-10-15T12:00:00.000Z');
        await s.db.collection('recurrence_roots').insertOne({
            _id: raceId,
            accountId,
            currentRevisionId: revisionId,
            isActive: true,
            mutationVersion: 1,
            nextRevisionOrdinal: 2,
            createdAt,
            updatedAt: createdAt
        });
        await s.db.collection('recurrence_revisions').insertOne({
            _id: revisionId,
            accountId,
            recurrenceId: raceId,
            ordinal: 1,
            actorUserId: new ObjectId(owner.userId),
            createdAt,
            discardedAt: null,
            config: { ...config, title: 'V27 ensure/edit', categoryId: new ObjectId(category._id), startMonth: '2026-10' }
        });
        const apiOutputStart = s.apiOutput.length;
        const [edit, ensure] = await Promise.all([
            s.call(owner.token, 'PATCH', `${base}/recurrences/${raceId}`, {
                config: { title: 'V27 changed title' },
                expectedVersion: 1,
                commandId: randomUUID(),
                confirmPendingConflicts: true,
                currentChoice: 'create'
            }),
            s.call(owner.token, 'POST', `${base}/recurrences/ensure-current`, {})
        ]);
        assert.equal(ensure.status, 200, ensure.text);
        const diagnostic = s.apiOutput.slice(apiOutputStart).slice(-6000);
        assert.ok([200, 409].includes(edit.status), `Edit HTTP ${edit.status}: ${edit.text}\n${diagnostic}`);
        const persisted = await slots.find({ accountId, recurrenceId: raceId, occurrenceKey: '2026-10' }).toArray();
        assert.equal(persisted.length, 1);
        assert.equal(persisted[0].resolution, 'generated');
        assert.equal(await txs.countDocuments({ accountId, 'provenance.currentAssignment.recurrenceId': raceId }), 1);
        const generatedParent = await txs.findOne({ accountId, _id: persisted[0].parentTransactionId });
        assert.equal(generatedParent.status, 'pending');
        assert.equal(generatedParent.amountMinor, config.expectedAmountMinor);
        assert.equal(await events.countDocuments({ accountId, code: 'occurrence.generated', 'params.recurrenceId': String(raceId) }), 1);
        const edited = edit.status === 200;
        const persistedRoot = await s.db.collection('recurrence_roots').findOne({ accountId, _id: raceId });
        const revisions = await s.db.collection('recurrence_revisions').find({ accountId, recurrenceId: raceId }).sort({ ordinal: 1 }).toArray();
        assert.equal(revisions.length, edited ? 2 : 1);
        const head = revisions.at(-1);
        assert.equal(String(persistedRoot.currentRevisionId), String(head._id));
        assert.equal(String(persisted[0].sourceRevisionId), String(head._id));
        assert.equal(String(head.actorUserId), owner.userId);
        assert.equal(await events.countDocuments({ accountId, code: 'recurrence.config.updated', 'subject.id': String(raceId) }), Number(edited));
    });

    await t.test('V27 account role boundaries cover normal HTTP routes without side effects', async () => {
        const administrator = await s.register('v27-administrator');
        await s.db.collection('users').updateOne({ _id: new ObjectId(administrator.userId) }, { $set: { roles: ['admin', 'user'] } });
        const { accessToken } = await s.expectCall(undefined, 'POST', '/api/auth/login', { email: administrator.email, password: administrator.password });
        const occurrence = `${root}/occurrences/2026-10`;
        const noOpTarget = `/api/transactions/${august}`;
        const routes = [
            ['GET', `${base}/recurrences`],
            ['POST', `${base}/recurrences`, { config, commandId: randomUUID() }],
            ['POST', `${base}/recurrences/ensure-current`, {}],
            ['GET', root],
            ['PATCH', root, {}],
            ['DELETE', root],
            ['GET', `${root}/history`],
            ['GET', `${root}/revisions`],
            ['GET', `${root}/delete-preview`],
            ['GET', `${root}/revisions/latest/discard-preview`],
            ['POST', `${root}/revisions/latest/discard`, {}],
            ...['activate', 'deactivate'].map((action) => ['POST', `${root}/${action}`, {}]),
            ...['link', 'reassign', 'unlink', 'skip', 'unskip'].map((action) => ['POST', `${occurrence}/${action}`, {}]),
            ...['link-candidates', 'link-preview', 'assignment-preview'].map((action) => ['GET', `${occurrence}/${action}`]),
            ['GET', `${base}/activity`],
            ['GET', `${base}/overview`],
            ['GET', `${base}/month-view?month=2026-10`],
            ['GET', `/api/transactions?accountId=${account._id}`],
            ['POST', '/api/transactions', { accountId: account._id, title: 'V27 normal booking', amountMinor: 100, type: 'expense', status: 'pending', isFromSharedAccount: true, month: '2026-10', categoryId: category._id }],
            ['GET', `${base}/master-data`],
            ['GET', `${base}/recurrence-availability`],
            ['GET', `${noOpTarget}/linked-delete-preview?accountId=${account._id}`],
            ['PATCH', noOpTarget, {}],
            ['DELETE', noOpTarget]
        ];
        const beforeRoles = await s.snapshot();
        for (const [method, path, body] of routes) {
            for (const actor of [undefined, outsider.token, accessToken]) {
                const result = await s.call(actor, method, path, body);
                assert.equal(result.status, actor ? 404 : 401, `${method} ${path}`);
            }
        }
        assert.equal((await s.expectCall(owner, 'PATCH', noOpTarget, {}))._id, String(august));
        assert.deepEqual(await s.snapshot(), beforeRoles);
    });

    await t.test('V27 protects a category with a current template and releases the historical category', async () => {
        const futureCategory = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'V27 current template category' }, 201);
        const future = await s.expectCall(
            owner,
            'POST',
            `${base}/recurrences`,
            {
                config: { ...config, title: 'V27 future template', categoryId: futureCategory._id, startMonth: '2028-01' },
                commandId: randomUUID()
            },
            201
        );
        const categoryUrl = `/api/categories/${futureCategory._id}`;
        const master = await s.expectCall(owner, 'GET', `${base}/master-data`);
        const option = master.categories.find((entry) => entry.categoryId === futureCategory._id);
        assert.equal(option.recurrenceCount, 1);
        assert.equal(option.transactionCount, 0);
        assert.equal(option.canDelete, false);
        const beforeDelete = await s.snapshot();
        const rejected = await s.call(owner.token, 'DELETE', categoryUrl);
        assert.equal(rejected.status, 409);
        assert.equal(rejected.json.error, 'CATEGORY_REFERENCED');
        assert.deepEqual(await s.snapshot(), beforeDelete);
        const existing = `${base}/recurrences/${future.recurrence.id}`;
        await s.expectCall(owner, 'PATCH', existing, {
            config: { categoryId: category._id },
            expectedVersion: future.recurrence.mutationVersion,
            commandId: randomUUID(),
            confirmPendingConflicts: false
        });
        const updatedMaster = await s.expectCall(owner, 'GET', `${base}/master-data`);
        assert.equal(updatedMaster.categories.find((entry) => entry.categoryId === futureCategory._id).canDelete, true);
        await s.expectCall(owner, 'DELETE', categoryUrl, undefined, 204);
        const versions = await s.expectCall(owner, 'GET', `${existing}/revisions`);
        assert.equal(versions.items.length, 2);
    });
});
