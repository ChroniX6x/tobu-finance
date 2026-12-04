import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import { monthKeyToAnchor } from '@tobu/contracts/calendar';
import { activityStack } from '../fixtures/activity-stack.mjs';

test('V24 restores the previous revision atomically and protects finance and concurrent changes', { timeout: 360000 }, async (t) => {
    const apiAppName = 'v24-discard';
    const s = await activityStack(t, {
        instant: '2026-10-15T12:00:00.000Z',
        enableV08: true,
        enableD07: true,
        enableV09AutoEnsure: true,
        enableV11Detail: true,
        enableV19Candidates: true,
        enableV20Link: true,
        enableV21Assignment: true,
        enableV23Delete: true,
        enableV24Discard: true,
        apiAppName
    });
    const owner = await s.register('v24-owner');
    const member = await s.register('v24-member');
    const outsider = await s.register('v24-outsider');
    const account = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'V24 account' }, 201);
    const accountId = new ObjectId(account._id);
    const membership = await s.expectCall(member, 'POST', '/api/members', { name: 'V24 member', userId: member.userId }, 201);
    await s.db.collection('accounts').updateOne({ _id: accountId }, { $push: { members: { memberId: new ObjectId(membership._id), role: 'member' } } });
    const category = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'V24 rent category' }, 201);
    const base = `/api/accounts/${account._id}/recurrences`;
    const month = '2026-10';
    const older = '2026-08';
    const config = { type: 'expense', expectedAmountMinor: 8000, categoryId: category._id, source: 'shared', paidByMemberId: null, startMonth: '2026-11', intervalMonths: 1, dayOfMonth: 10, notes: null };
    const path = (row) => `${base}/${row.recurrence.id}`;
    const create = (title) => s.expectCall(owner, 'POST', base, { config: { ...config, title }, commandId: randomUUID() }, 201);
    const edit = (row, configPatch, choice) =>
        s.expectCall(owner, 'PATCH', path(row), {
            expectedVersion: row.recurrence.mutationVersion,
            commandId: randomUUID(),
            confirmPendingConflicts: true,
            config: configPatch,
            ...(choice ? { currentChoice: choice } : {})
        });
    const previewPath = (row) => `${path(row)}/revisions/latest/discard-preview`;
    const preview = (row) => s.expectCall(owner, 'GET', previewPath(row));
    const command = (state, choice) => ({
        commandId: randomUUID(),
        expectedVersion: state.expectedVersion,
        proof: state.proof,
        confirmPendingRemoval: state.generatedPendingCount > 0,
        ...(choice ? { currentChoice: choice } : {})
    });
    const discard = (row, payload, who = owner) => s.call(who.token, 'POST', `${path(row)}/revisions/latest/discard`, payload);
    const roots = s.db.collection('recurrence_roots');
    const revisions = s.db.collection('recurrence_revisions');
    const slots = s.db.collection('recurrence_occurrences');
    const txs = s.db.collection('transactions');
    const events = s.db.collection('events');
    const rawId = (row) => new ObjectId(row.recurrence.id);
    const receipt = (row) => ({ accountId, code: 'recurrence.revision.discarded', 'subject.id': row.recurrence.id });
    const transaction = (title, overrides = {}) =>
        s.expectCall(
            owner,
            'POST',
            '/api/transactions',
            {
                accountId: account._id,
                title,
                amountMinor: 150,
                type: 'expense',
                status: 'pending',
                isFromSharedAccount: true,
                month,
                categoryId: category._id,
                ...overrides
            },
            201
        );
    const booked = (id, day = '2026-10-10') => s.call(member.token, 'PATCH', `/api/transactions/${id}`, { status: 'booked', bookDate: day + 'T00:00:00.000Z' });
    const seedHistorical = async (row, occurrenceKey, overrides = {}) => {
        const source = await txs.findOne({ _id: new ObjectId(row.occurrence.parent.id) });
        const occurrence = await slots.findOne({ recurrenceId: rawId(row), occurrenceKey: month });
        const id = new ObjectId();
        const ref = { ...source.provenance.generatedFrom, occurrenceKey };
        await txs.insertOne({ ...source, _id: id, month: monthKeyToAnchor(occurrenceKey), provenance: { origin: 'generated', generatedFrom: ref, currentAssignment: ref }, ...overrides });
        await slots.insertOne({ ...occurrence, _id: new ObjectId(), occurrenceKey, parentTransactionId: id });
        return id;
    };
    const v2 = async (name) => {
        const first = await create(name);
        const latest = await edit(first, { startMonth: older }, 'create');
        return { first, latest };
    };

    const { first, latest: second } = await v2('V24 restore');
    const original = first.recurrence.currentRevision;
    const firstPreview = await preview(await create('V24 only one version'));
    assert.equal(firstPreview.canDiscard, false);
    assert.equal(firstPreview.previousRevisionId, null);
    const oldBookingId = await seedHistorical(second, older, { status: 'booked', bookDate: new Date('2026-08-10T00:00:00.000Z') });
    const oldBooking = await txs.findOne({ _id: oldBookingId });
    await slots.deleteOne({ recurrenceId: rawId(second), occurrenceKey: month });
    await txs.deleteOne({ _id: new ObjectId(second.occurrence.parent.id) });
    const latest = await edit(second, { title: 'V24 latest revised' }, 'create');
    const historicalId = await seedHistorical(latest, '2026-09');
    const pendingId = latest.occurrence.parent.id;
    const child = await transaction('V24 split', { parentTransactionId: pendingId });
    await s.expectCall(owner, 'PATCH', `/api/transactions/${pendingId}`, { title: 'V24 edited pending' });
    await s.expectCall(owner, 'POST', `${path(latest)}/occurrences/2026-11/skip`, { expectedVersion: latest.recurrence.mutationVersion, commandId: randomUUID(), confirmPendingRemoval: false });
    const skip = await slots.findOne({ recurrenceId: rawId(latest), occurrenceKey: '2026-11' });
    const state = await preview(latest);
    assert.equal(state.previousRevisionId, second.recurrence.currentRevision.id);
    assert.equal(state.generatedPendingCount, 2);
    assert.equal(state.childCount, 1);
    assert.equal(state.skipCount, 1);
    assert.equal(state.requiresCurrentChoice, true);
    assert.deepEqual(state.editedPending, [{ id: pendingId, title: 'V24 edited pending' }]);
    const unchanged = await s.snapshot();
    assert.equal((await s.expectCall(owner, 'GET', `${path(latest)}/revisions`)).discardAvailable, true);
    assert.equal((await s.expectCall(member, 'GET', `${path(latest)}/revisions`)).discardAvailable, undefined);
    assert.equal((await s.call(member.token, 'GET', previewPath(latest))).status, 403);
    assert.equal((await s.call(outsider.token, 'GET', previewPath(latest))).status, 404);
    assert.equal((await discard(latest, command(state, 'create'), member)).status, 403);
    assert.equal((await discard(latest, command(state, 'create'), outsider)).status, 404);
    assert.equal((await discard(latest, command(state))).status, 422);
    assert.equal((await discard(latest, { ...command(state, 'create'), confirmPendingRemoval: false })).status, 422);
    assert.equal((await discard(latest, { ...command(state, 'create'), proof: 'a'.repeat(64) })).status, 409);
    assert.deepEqual(await s.snapshot(), unchanged);
    const request = command(state, 'create');
    const admin = s.client.db('admin');
    for (const failedCommand of ['insert', 'commitTransaction']) {
        // Skip the read-only commit or the two domain inserts so the fault
        // reaches the writer's commit or its first Activity insert.
        await admin.command({ configureFailPoint: 'failCommand', mode: { skip: failedCommand === 'commitTransaction' ? 1 : 2 }, data: { appName: apiAppName, failCommands: [failedCommand], errorCode: 8 } });
        try {
            const result = await discard(latest, request);
            assert.equal(result.status, 500, failedCommand + ': ' + result.text);
        } finally {
            await admin.command({ configureFailPoint: 'failCommand', mode: 'off' });
        }
        assert.deepEqual(await s.snapshot(), unchanged);
    }
    const both = await Promise.all([discard(latest, request), discard(latest, request)]);
    assert.ok(
        both.every((result) => result.status === 200),
        both.map((result) => result.text).join('\n')
    );
    assert.deepEqual(both.map((result) => result.json.changed).sort(), [false, true]);
    assert.ok(both.find((result) => result.json.changed).json.occurrence);
    assert.equal(both.find((result) => !result.json.changed).json.occurrence, null);
    assert.equal(both[0].json.recurrence.currentRevision.id, second.recurrence.currentRevision.id);
    const event = await events.findOne(receipt(latest));
    assert.equal(await events.countDocuments(receipt(latest)), 1);
    assert.equal(String(event.actor.userId), owner.userId);
    assert.deepEqual(event.params, { recurrenceId: latest.recurrence.id, revisionId: state.discardedRevisionId, restoredRevisionId: state.previousRevisionId });
    const writes = await events.find({ accountId, commandId: event.commandId }).toArray();
    assert.deepEqual(writes.map((row) => row.code).sort(), ['occurrence.generated', 'recurrence.revision.discarded']);
    assert.equal(await txs.countDocuments({ _id: { $in: [new ObjectId(pendingId), new ObjectId(child._id), historicalId] } }), 0);
    assert.deepEqual(await slots.findOne({ _id: skip._id }), skip);
    assert.deepEqual(await txs.findOne({ _id: oldBookingId }), oldBooking);
    assert.equal(await revisions.countDocuments({ recurrenceId: rawId(latest) }), 3);
    const tombstone = await revisions.findOne({ _id: new ObjectId(state.discardedRevisionId) });
    assert.ok(tombstone.discardedAt);
    assert.equal(tombstone.config.title, 'V24 latest revised');
    assert.equal((await slots.findOne({ accountId, recurrenceId: rawId(latest), occurrenceKey: month })).sourceRevisionId.toString(), state.previousRevisionId);
    assert.equal((await discard(latest, { ...request, currentChoice: 'skip' })).status, 409);
    const afterEdit = await edit(both[0].json, { title: 'V24 next version' });
    assert.equal(afterEdit.recurrence.currentRevision.ordinal, 4);
    assert.notEqual(afterEdit.recurrence.currentRevision.id, state.discardedRevisionId);
    assert.equal((await discard(latest, request)).json.changed, false);
    assert.equal((await roots.findOne({ _id: rawId(latest) })).currentRevisionId.toString(), afterEdit.recurrence.currentRevision.id);
    assert.equal(original.ordinal, 1);

    const { latest: noChoice, first: future } = await v2('V24 future original');
    const noChoiceState = await preview(noChoice);
    assert.equal(noChoiceState.requiresCurrentChoice, false);
    assert.equal((await discard(noChoice, command(noChoiceState))).json.recurrence.currentRevision.id, future.recurrence.currentRevision.id);
    const skipCase = await edit(await create('V24 skip current'), { startMonth: older }, 'create');
    await slots.deleteOne({ recurrenceId: rawId(skipCase), occurrenceKey: month });
    await txs.deleteOne({ _id: new ObjectId(skipCase.occurrence.parent.id) });
    const skipLatest = await edit(skipCase, { title: 'V24 skip revised' }, 'create');
    const skipState = await preview(skipLatest);
    assert.equal(skipState.requiresCurrentChoice, true);
    const skipped = await discard(skipLatest, command(skipState, 'skip'));
    assert.equal(skipped.status, 200);
    assert.equal((await slots.findOne({ recurrenceId: rawId(skipLatest), occurrenceKey: month })).resolution, 'skipped');

    const preservedLatest = await edit(skipped.json, { title: 'V24 skip retained at current' });
    const olderSkip = await slots.findOne({ recurrenceId: rawId(preservedLatest), occurrenceKey: month });
    // The existing skip fixture belongs to the restored revision. Seed another
    // current skip authored by the version which will be discarded.
    await slots.deleteOne({ _id: olderSkip._id });
    const retainedSkip = { ...olderSkip, _id: new ObjectId(), sourceRevisionId: new ObjectId(preservedLatest.recurrence.currentRevision.id) };
    await slots.insertOne(retainedSkip);
    const keptState = await preview(preservedLatest);
    assert.equal(keptState.requiresCurrentChoice, false);
    const restoredAgain = await discard(preservedLatest, command(keptState));
    assert.equal(restoredAgain.status, 200);
    assert.deepEqual(await slots.findOne({ _id: retainedSkip._id }), retainedSkip);
    const unskipPath = `${path(preservedLatest)}/occurrences/${month}/unskip`;
    const unskip = {
        expectedVersion: restoredAgain.json.recurrence.mutationVersion,
        commandId: randomUUID(),
        currentChoice: 'generate'
    };
    const generatedAfterUnskip = await s.expectCall(owner, 'POST', unskipPath, unskip);
    assert.equal(generatedAfterUnskip.occurrence.sourceRevisionId, keptState.previousRevisionId);
    assert.equal(await slots.countDocuments({ _id: retainedSkip._id }), 0);
    const unskippedEvent = await events.findOne({ accountId, code: 'occurrence.unskipped', 'subject.id': String(retainedSkip._id) });
    assert.ok(unskippedEvent);
    const unskipEvents = { accountId, commandId: unskippedEvent.commandId };
    assert.equal(await events.countDocuments({ ...unskipEvents, code: 'occurrence.generated', 'subject.id': generatedAfterUnskip.occurrence.id }), 1);
    assert.equal((await s.expectCall(owner, 'POST', unskipPath, unskip)).changed, false);
    assert.equal(await events.countDocuments(unskipEvents), 2);

    const bookedCase = (await v2('V24 booked blocker')).latest;
    assert.equal((await booked(bookedCase.occurrence.parent.id)).status, 200);
    assert.equal((await preview(bookedCase)).bookedCount, 1);
    await slots.deleteOne({ recurrenceId: rawId(bookedCase), occurrenceKey: month });
    await txs.updateOne({ _id: new ObjectId(bookedCase.occurrence.parent.id) }, { $set: { 'provenance.currentAssignment': null } });
    assert.equal((await preview(bookedCase)).bookedCount, 1, 'immutable origin continues protecting a detached booked parent');

    const linkPath = (row) => `${path(row)}/occurrences/${month}`;
    const prepareLink = async (row, target) => {
        const state = await s.expectCall(owner, 'GET', `${linkPath(row)}/link-preview?transactionId=${target._id}`);
        return { expectedVersion: state.expectedVersion, commandId: randomUUID(), transactionId: target._id, confirmPendingRemoval: Boolean(state.pending), proof: state.proof };
    };
    const linkedCase = (await v2('V24 linked blocker')).latest;
    const manual = await transaction('V24 manually linked');
    await s.expectCall(owner, 'POST', `${linkPath(linkedCase)}/link`, await prepareLink(linkedCase, manual));
    assert.equal((await preview(linkedCase)).manualLinkedCount, 1);
    const beforeBlocked = await s.snapshot();
    for (const row of [bookedCase, linkedCase]) assert.equal((await discard(row, command(await preview(row)))).status, 409);
    assert.deepEqual(await s.snapshot(), beforeBlocked);

    const race = async (title, competing) => {
        const row = (await v2(title)).latest;
        const state = await preview(row);
        const action = await competing(row);
        const [result, rival] = await Promise.all([discard(row, command(state)), action()]);
        const scopeFailure =
            s.apiOutput
                .match(/\[ERROR\] RecurrenceActivityScopeError: ACTIVITY_E07_[A-Z_]+/g)
                ?.slice(-1)
                .join(' ') ?? '';
        assert.ok([200, 404, 409].includes(result.status), title + ': ' + result.text + ' ' + scopeFailure);
        assert.equal(Number(result.status === 200) + Number([200, 204].includes(rival.status)), 1, result.text + rival.text);
        assert.equal(await events.countDocuments(receipt(row)), Number(result.status === 200));
    };
    await race('V24 versus booking', async (row) => () => booked(row.occurrence.parent.id));
    await race('V24 versus link', async (row) => {
        const payload = await prepareLink(row, await transaction('V24 race candidate'));
        return () => s.call(member.token, 'POST', `${linkPath(row)}/link`, payload);
    });
    await race(
        'V24 versus edit',
        async (row) => () =>
            s.call(member.token, 'PATCH', path(row), {
                expectedVersion: row.recurrence.mutationVersion,
                commandId: randomUUID(),
                confirmPendingConflicts: true,
                config: { title: 'Won concurrent edit' }
            })
    );
    await race('V24 versus full delete', async (row) => {
        const data = await s.expectCall(owner, 'GET', `${path(row)}/delete-preview`);
        return () => s.call(owner.token, 'DELETE', path(row), { expectedVersion: data.expectedVersion, confirmedTitle: data.title, confirm: true, proof: data.proof });
    });
    const ensureRow = (await v2('V24 versus Ensure')).latest;
    await slots.deleteOne({ recurrenceId: rawId(ensureRow), occurrenceKey: month });
    await txs.deleteOne({ _id: new ObjectId(ensureRow.occurrence.parent.id) });
    const ensureState = await preview(ensureRow);
    const [restore] = await Promise.all([discard(ensureRow, command(ensureState)), s.expectCall(member, 'POST', `${base}/ensure-current`, {})]);
    assert.ok([200, 409].includes(restore.status), restore.text);
    assert.equal(await slots.countDocuments({ recurrenceId: rawId(ensureRow), occurrenceKey: month }), Number(restore.status === 409));

    const changeTitle = (row) =>
        s.call(member.token, 'PATCH', path(row), {
            config: { title: `${row.recurrence.currentRevision.config.title} edited` },
            expectedVersion: row.recurrence.mutationVersion,
            commandId: randomUUID(),
            confirmPendingConflicts: true
        });
    const prepareDelete = async (row) => {
        const state = await s.expectCall(owner, 'GET', `${path(row)}/delete-preview`);
        return () => s.call(owner.token, 'DELETE', path(row), { expectedVersion: state.expectedVersion, confirmedTitle: state.title, confirm: true, proof: state.proof });
    };
    const prepareReassign = async (from, target) => {
        const assignment = await s.expectCall(member, 'GET', `${linkPath(from)}/assignment-preview?targetRecurrenceId=${target.recurrence.id}&targetOccurrenceKey=${month}`);
        return () =>
            s.call(member.token, 'POST', `${linkPath(from)}/reassign`, {
                commandId: randomUUID(),
                expectedVersion: assignment.source.expectedVersion,
                proof: assignment.proof,
                currentChoice: 'release',
                target: { recurrenceId: assignment.target.recurrenceId, occurrenceKey: assignment.target.occurrenceKey, expectedVersion: assignment.target.expectedVersion },
                confirmPendingRemoval: true
            });
    };
    const revisionEvents = (row) => events.countDocuments({ accountId, code: 'recurrence.config.updated', 'subject.id': row.recurrence.id });
    const deletionEvents = (row) => events.countDocuments({ accountId, code: 'recurrence.deleted', 'subject.id': row.recurrence.id });
    const assertOneWinner = (a, b) => {
        for (const result of [a, b]) assert.ok([200, 204, 404, 409].includes(result.status), result.text);
        assert.equal(Number(a.status < 300) + Number(b.status < 300), 1, a.text + b.text);
    };
    for (const contender of ['discard', 'edit', 'delete'])
        await t.test(`V27 Reassign versus ${contender} on the same target`, async () => {
            const from = (await v2(`V27 ${contender} reassign source`)).latest;
            const target = (await v2(`V27 ${contender} reassign target`)).latest;
            const manual = await transaction(`V27 ${contender} manual payment`, { status: 'booked', bookDate: '2026-10-10T00:00:00.000Z' });
            await s.expectCall(owner, 'POST', `${linkPath(from)}/link`, await prepareLink(from, manual));
            const move = await prepareReassign(from, target);
            const initialRevisions = await revisionEvents(target);
            const toDiscard = contender === 'discard' ? await preview(target) : null;
            const remove = contender === 'delete' ? await prepareDelete(target) : null;
            const [other, moved] = await Promise.all([toDiscard ? discard(target, command(toDiscard)) : remove ? remove() : changeTitle(target), move()]);
            assertOneWinner(other, moved);
            const stored = await txs.findOne({ accountId, _id: new ObjectId(manual._id) });
            assert.equal(stored.amountMinor, manual.amountMinor);
            assert.equal(stored.bookDate.toISOString(), manual.bookDate);
            const expectedRoot = moved.status === 200 ? target : from;
            const assignedSlot = await slots.findOne({ accountId, parentTransactionId: stored._id });
            assert.equal(String(assignedSlot.recurrenceId), expectedRoot.recurrence.id);
            assert.equal(String(stored.provenance.currentAssignment.recurrenceId), expectedRoot.recurrence.id);
            assert.equal(await events.countDocuments(receipt(target)), Number(contender === 'discard' && other.status === 200));
            assert.equal(await deletionEvents(target), Number(contender === 'delete' && other.status === 204));
            assert.equal(await revisionEvents(target), initialRevisions + Number(contender === 'edit' && other.status === 200));
            assert.equal(await events.countDocuments({ accountId, code: 'occurrence.reassigned', 'params.transactionId': manual._id }), Number(moved.status === 200));
        });

    await t.test('V27 Edit versus Link on the same template', async () => {
        const target = (await v2('V27 edit and link')).latest;
        const manual = await transaction('V27 edit/link manual');
        const link = await prepareLink(target, manual);
        const initialRevisions = await revisionEvents(target);
        const [edited, linked] = await Promise.all([changeTitle(target), s.call(owner.token, 'POST', `${linkPath(target)}/link`, link)]);
        assertOneWinner(edited, linked);
        const stored = await txs.findOne({ accountId, _id: new ObjectId(manual._id) });
        assert.equal(stored.amountMinor, manual.amountMinor);
        assert.equal(await slots.countDocuments({ accountId, parentTransactionId: stored._id }), Number(linked.status === 200));
        assert.equal(await events.countDocuments({ accountId, code: 'occurrence.linked', 'params.transactionId': manual._id }), Number(linked.status === 200));
        assert.equal(await revisionEvents(target), initialRevisions + Number(edited.status === 200));
    });
    await t.test('V27 Edit versus Delete on the same template', async () => {
        const target = (await v2('V27 edit and delete')).latest;
        const remove = await prepareDelete(target);
        const initialRevisions = await revisionEvents(target);
        const [edited, deleted] = await Promise.all([changeTitle(target), remove()]);
        assertOneWinner(edited, deleted);
        assert.equal(await roots.countDocuments({ accountId, _id: rawId(target) }), Number(edited.status === 200));
        assert.equal(await deletionEvents(target), Number(deleted.status === 204));
        assert.equal(await revisionEvents(target), initialRevisions + Number(edited.status === 200));
    });
});
