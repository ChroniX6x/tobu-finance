import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import { monthKeyToAnchor } from '@tobu/contracts/calendar';
import { activityStack } from '../fixtures/activity-stack.mjs';

test('V23 owner deletion checks protected references, commits one Activity event and serializes with account writers', { timeout: 360000 }, async (t) => {
    const apiAppName = 'v23-recurrence-delete';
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
        apiAppName
    });
    const owner = await s.register('v23-owner');
    const member = await s.register('v23-member');
    const outsider = await s.register('v23-outsider');
    const account = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'V23 account' }, 201);
    const other = await s.expectCall(outsider, 'POST', '/api/accounts', { name: 'V23 other account' }, 201);
    const accountId = new ObjectId(account._id);
    const membership = await s.expectCall(member, 'POST', '/api/members', { name: 'V23 member', userId: member.userId }, 201);
    await s.db.collection('accounts').updateOne({ _id: accountId }, { $push: { members: { memberId: new ObjectId(membership._id), role: 'member' } } });
    const category = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'V23 Category' }, 201);
    const accountPath = `/api/accounts/${account._id}`;
    const base = `${accountPath}/recurrences`;
    const current = '2026-10';
    const config = { type: 'expense', expectedAmountMinor: 8000, categoryId: category._id, source: 'shared', paidByMemberId: null, startMonth: '2026-08', intervalMonths: 1, dayOfMonth: 14, notes: null };
    const create = (title, startMonth = config.startMonth) => s.expectCall(owner, 'POST', base, { config: { ...config, title, startMonth }, ...(startMonth <= current ? { currentChoice: 'create' } : {}), commandId: randomUUID() }, 201);
    const path = (template) => `${base}/${template.recurrence.id}`;
    const previewPath = (template, proof) => `${path(template)}/delete-preview${proof ? '?proof=' + proof : ''}`;
    const preview = (template) => s.expectCall(owner, 'GET', previewPath(template));
    const remove = (template, state, who = owner, overrides = {}) => s.call(who.token, 'DELETE', path(template), { confirm: true, confirmedTitle: state.title, expectedVersion: state.expectedVersion, proof: state.proof, ...overrides });
    const transaction = (title, extra = {}) =>
        s.expectCall(owner, 'POST', '/api/transactions', { accountId: account._id, title, amountMinor: 150, type: 'expense', status: 'pending', isFromSharedAccount: true, month: current, categoryId: category._id, ...extra }, 201);
    const linkPath = (template) => `${path(template)}/occurrences/${current}`;
    const linkCommand = async (template, tx) => {
        const state = await s.expectCall(owner, 'GET', `${linkPath(template)}/link-preview?transactionId=${tx._id}`);
        return { commandId: randomUUID(), expectedVersion: state.expectedVersion, transactionId: tx._id, confirmPendingRemoval: Boolean(state.pending), proof: state.proof };
    };
    const rawId = (template) => new ObjectId(template.recurrence.id);
    const roots = s.db.collection('recurrence_roots');
    const revisions = s.db.collection('recurrence_revisions');
    const slots = s.db.collection('recurrence_occurrences');
    const txs = s.db.collection('transactions');
    const events = s.db.collection('events');
    const eventsFor = (template) => ({ accountId, 'subject.kind': 'recurrence', 'subject.id': template.recurrence.id });
    const deletion = (template) => ({ ...eventsFor(template), code: 'recurrence.deleted' });
    const empty = await create('V23 never used', '2026-11');
    const emptyPreview = await preview(empty);
    assert.equal(emptyPreview.canDelete, true);
    assert.equal(emptyPreview.generatedPendingCount, 0);
    const unchanged = await s.snapshot();
    assert.equal((await s.expectCall(owner, 'GET', path(empty))).deleteAvailable, true);
    assert.equal((await s.expectCall(member, 'GET', path(empty))).deleteAvailable, undefined);
    assert.equal((await s.call(member.token, 'GET', previewPath(empty))).status, 403);
    assert.equal((await remove(empty, emptyPreview, member)).status, 403);
    assert.equal((await s.call(outsider.token, 'GET', previewPath(empty))).status, 404);
    assert.equal((await remove(empty, emptyPreview, outsider)).status, 404);
    assert.equal((await s.call(outsider.token, 'GET', previewPath(empty).replace(account._id, other._id))).status, 404);
    assert.equal((await remove(empty, emptyPreview, owner, { confirmedTitle: emptyPreview.title + ' ' })).status, 422);
    assert.deepEqual(await s.snapshot(), unchanged);
    assert.equal((await remove(empty, emptyPreview)).status, 204);
    assert.equal((await remove(empty, emptyPreview)).status, 404);

    const template = await create('V23 multi-month');
    const parentId = new ObjectId(template.occurrence.parent.id);
    const parent = await txs.findOne({ _id: parentId });
    const currentSlot = await slots.findOne({ recurrenceId: rawId(template), occurrenceKey: current });
    // The local fixture's clock is fixed. Seed one prior generated slot in its persisted shape.
    const historicalId = new ObjectId();
    const historicalMonth = '2026-09';
    const historicalRef = { ...parent.provenance.generatedFrom, occurrenceKey: historicalMonth };
    await txs.insertOne({ ...parent, _id: historicalId, month: monthKeyToAnchor(historicalMonth), provenance: { origin: 'generated', generatedFrom: historicalRef, currentAssignment: historicalRef } });
    await slots.insertOne({ ...currentSlot, _id: new ObjectId(), occurrenceKey: historicalMonth, parentTransactionId: historicalId });
    const currentRevision = await revisions.findOne({ _id: currentSlot.sourceRevisionId });
    await revisions.insertOne({ ...currentRevision, _id: new ObjectId(), ordinal: currentRevision.ordinal + 1, discardedAt: currentRevision.createdAt });
    await s.expectCall(owner, 'POST', `${path(template)}/occurrences/2026-11/skip`, { expectedVersion: template.recurrence.mutationVersion, commandId: randomUUID(), confirmPendingRemoval: false });
    const stale = await preview(template);
    const child = await transaction('V23 split', { parentTransactionId: String(parentId) });
    await s.expectCall(owner, 'PATCH', `/api/transactions/${parentId}`, { title: 'V23 edited pending' });
    const fresh = await preview(template);
    assert.equal(fresh.generatedPendingCount, 2);
    assert.equal(fresh.skipCount, 1);
    assert.equal(fresh.childCount, 1);
    assert.deepEqual(fresh.editedPending, [{ id: String(parentId), title: 'V23 edited pending' }]);
    const inverseRoot = await create('V23 inverse reference', '2026-11');
    const inverseId = new ObjectId();
    await slots.insertOne({
        ...currentSlot,
        _id: inverseId,
        recurrenceId: rawId(inverseRoot),
        sourceRevisionId: new ObjectId(inverseRoot.recurrence.currentRevision.id),
        parentTransactionId: new ObjectId(child._id)
    });
    const blockedByInverse = await preview(template);
    assert.equal(blockedByInverse.protectedReferenceCount, 1);
    assert.equal((await remove(template, blockedByInverse)).status, 409);
    await slots.deleteOne({ _id: inverseId });
    const beforeDelete = await s.snapshot();
    assert.equal((await remove(template, stale)).status, 409);
    const admin = s.client.db('admin');
    for (const command of ['insert', 'commitTransaction']) {
        await admin.command({ configureFailPoint: 'failCommand', mode: { times: 1 }, data: { appName: apiAppName, failCommands: [command], errorCode: 8 } });
        try {
            const failed = await remove(template, fresh);
            assert.equal(failed.status, 500, command + ': ' + failed.text);
        } finally {
            await admin.command({ configureFailPoint: 'failCommand', mode: 'off' });
        }
        assert.deepEqual(await s.snapshot(), beforeDelete);
        assert.deepEqual(await s.expectCall(owner, 'GET', previewPath(template, fresh.proof)), { state: 'unconfirmed' });
    }
    const priorEvents = await events.find({ accountId }).toArray();
    assert.ok(priorEvents.length > 0);
    assert.equal((await remove(template, fresh)).status, 204);
    assert.equal(await roots.countDocuments({ _id: rawId(template) }), 0);
    for (const collection of [revisions, slots]) assert.equal(await collection.countDocuments({ recurrenceId: rawId(template) }), 0);
    assert.equal(await txs.countDocuments({ _id: { $in: [parentId, historicalId, new ObjectId(child._id)] } }), 0);
    for (const event of priorEvents) assert.deepEqual(await events.findOne({ _id: event._id }), event);
    const deletionEvents = await events.find(deletion(template)).toArray();
    assert.equal(deletionEvents.length, 1);
    assert.equal(String(deletionEvents[0].actor.userId), owner.userId);
    assert.deepEqual(deletionEvents[0].params, { recurrenceId: template.recurrence.id });
    assert.equal(await events.countDocuments({ accountId }), priorEvents.length + 1);
    const activity = await s.expectCall(owner, 'GET', `${accountPath}/activity?limit=100`);
    const priorCreation = priorEvents.find((event) => event.code === 'recurrence.created' && event.subject.id === template.recurrence.id);
    assert.ok(priorCreation);
    for (const stored of [priorCreation, deletionEvents[0]]) {
        const row = activity.items.find((item) => item.id === String(stored._id));
        assert.ok(row);
        assert.equal(row.code, stored.code);
        assert.equal(row.subject, null);
        assert.equal(row.params, null);
        assert.equal(row.detailsUnavailable, true);
    }
    assert.deepEqual(await s.expectCall(owner, 'GET', previewPath(template, fresh.proof)), { state: 'deleted' });
    assert.deepEqual(await s.expectCall(owner, 'GET', previewPath(template, 'f'.repeat(64))), { state: 'unconfirmed' });
    assert.equal((await s.call(member.token, 'GET', previewPath(template, fresh.proof))).status, 403);
    assert.equal((await s.call(outsider.token, 'GET', previewPath(template, fresh.proof))).status, 404);

    const booked = await create('V23 booked blocker');
    const book = (row) => s.call(member.token, 'PATCH', `/api/transactions/${row.occurrence.parent.id}`, { status: 'booked', bookDate: '2026-10-15T00:00:00.000Z' });
    assert.equal((await book(booked)).status, 200);
    const bookedPreview = await preview(booked);
    assert.equal(bookedPreview.bookedCount, 1);
    // Simulate the detached generated history from V21, keeping its immutable origin.
    await slots.deleteOne({ recurrenceId: rawId(booked), occurrenceKey: current });
    await txs.updateOne({ _id: new ObjectId(booked.occurrence.parent.id) }, { $set: { 'provenance.currentAssignment': null } });
    assert.equal((await preview(booked)).bookedCount, 1);
    const linked = await create('V23 manual pending blocker');
    const manual = await transaction('V23 linked manually');
    await s.expectCall(owner, 'POST', `${linkPath(linked)}/link`, await linkCommand(linked, manual));
    assert.equal((await preview(linked)).manualLinkedCount, 1);
    const protectedTemplate = await create('V23 protected reference');
    await txs.updateOne({ _id: new ObjectId(protectedTemplate.occurrence.parent.id) }, { $set: { 'provenance.currentAssignment': null } });
    assert.equal((await preview(protectedTemplate)).protectedReferenceCount, 1);
    const beforeBlocked = await s.snapshot();
    for (const row of [booked, linked, protectedTemplate]) {
        const state = await preview(row);
        assert.equal(state.canDelete, false);
        assert.equal((await remove(row, state)).status, 409);
    }
    assert.deepEqual(await s.snapshot(), beforeBlocked);

    const bookRace = await create('V23 concurrent booking');
    const bookState = await preview(bookRace);
    const [deleteBook, bookedRace] = await Promise.all([remove(bookRace, bookState), book(bookRace)]);
    assert.equal(Number(deleteBook.status === 204) + Number(bookedRace.status === 200), 1, deleteBook.text + bookedRace.text);
    assert.equal(await events.countDocuments(deletion(bookRace)), Number(deleteBook.status === 204));
    assert.equal(await txs.countDocuments({ _id: new ObjectId(bookRace.occurrence.parent.id), status: 'booked' }), Number(bookedRace.status === 200));

    const linkRace = await create('V23 concurrent link');
    const linkState = await preview(linkRace);
    const candidate = await transaction('V23 candidate');
    const command = await linkCommand(linkRace, candidate);
    const [deleteLink, linkedRace] = await Promise.all([remove(linkRace, linkState), s.call(member.token, 'POST', `${linkPath(linkRace)}/link`, command)]);
    assert.equal(Number(deleteLink.status === 204) + Number(linkedRace.status === 200), 1, deleteLink.text + linkedRace.text);
    assert.equal(await events.countDocuments(deletion(linkRace)), Number(deleteLink.status === 204));
    assert.equal(await txs.countDocuments({ _id: new ObjectId(candidate._id) }), 1);
    assert.equal(await txs.countDocuments({ _id: new ObjectId(candidate._id), 'provenance.currentAssignment.recurrenceId': rawId(linkRace) }), Number(linkedRace.status === 200));

    const ensureRace = await create('V23 concurrent ensure');
    // Restore the pre-materialization state for this slot to exercise Ensure's write path.
    await slots.deleteOne({ recurrenceId: rawId(ensureRace), occurrenceKey: current });
    await txs.deleteOne({ _id: new ObjectId(ensureRace.occurrence.parent.id) });
    const ensureState = await preview(ensureRace);
    const [deleteEnsure] = await Promise.all([remove(ensureRace, ensureState), s.expectCall(member, 'POST', `${base}/ensure-current`, {})]);
    assert.ok([204, 409].includes(deleteEnsure.status), deleteEnsure.text);
    assert.equal(await events.countDocuments(deletion(ensureRace)), Number(deleteEnsure.status === 204));
    assert.equal(await slots.countDocuments({ recurrenceId: rawId(ensureRace) }), Number(deleteEnsure.status === 409));
    assert.equal(await txs.countDocuments({ 'provenance.generatedFrom.recurrenceId': rawId(ensureRace) }), Number(deleteEnsure.status === 409));
});
