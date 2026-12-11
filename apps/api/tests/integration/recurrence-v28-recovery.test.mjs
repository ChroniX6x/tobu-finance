import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import { ToolsBackup, inventory } from '../../dist/src/database/migration-backup.js';
import { activityStack } from '../fixtures/activity-stack.mjs';

test('V28 preserves booking-template actions through API restart and a verified MongoDB Tools restore', { timeout: 600000 }, async (t) => {
    const s = await activityStack(t, {
        instant: '2026-10-15T12:00:00.000Z',
        enableV08: true,
        enableV10List: true,
        enableV11Detail: true,
        enableV19Candidates: true,
        enableV20Link: true,
        enableV21Assignment: true,
        enableV23Delete: true,
        enableV24Discard: true,
        enableV25Interop: true
    });
    const owner = await s.register('v28-recovery');
    const call = (method, path, body, status) => s.expectCall(owner, method, path, body, status);
    const account = await call('POST', '/api/accounts', { name: 'V28 recovery account' }, 201);
    const category = await call('POST', '/api/categories', { accountId: account._id, name: 'V28 recovery category' }, 201);
    const accountId = new ObjectId(account._id);
    const base = `/api/accounts/${account._id}`;
    const currentMonth = '2026-10';
    const bookDate = '2026-10-12T00:00:00.000Z';
    const create = (title, startMonth, currentChoice) =>
        call(
            'POST',
            `${base}/recurrences`,
            {
                config: { title, expectedAmountMinor: 8000, type: 'expense', categoryId: category._id, source: 'shared', paidByMemberId: null, startMonth, intervalMonths: 1, dayOfMonth: 10, notes: null },
                commandId: randomUUID(),
                ...(currentChoice ? { currentChoice } : {})
            },
            201
        );
    const path = (template) => `${base}/recurrences/${template.recurrence.id}`;
    const booking = (title, amountMinor, fields) => call('POST', '/api/transactions', { accountId: account._id, title, type: 'expense', amountMinor, categoryId: category._id, isFromSharedAccount: true, month: currentMonth, ...fields }, 201);

    const booked = await create('V28 booked with split', currentMonth, 'create');
    const parentId = booked.occurrence.parent.id;
    const split = await booking('V28 part of booked expense', 1000, { status: 'pending', parentTransactionId: parentId });
    await call('PATCH', `/api/transactions/${parentId}`, { status: 'booked', bookDate });

    const skipped = await create('V28 skipped', currentMonth, 'create');
    await call('POST', `${path(skipped)}/occurrences/${currentMonth}/skip`, {
        expectedVersion: skipped.recurrence.mutationVersion,
        commandId: randomUUID(),
        confirmPendingRemoval: true,
        pending: { id: skipped.occurrence.parent.id, version: 0 }
    });

    const linked = await create('V28 linked then released', currentMonth, 'create');
    const manual = await booking('V28 manual payment', 9100, { status: 'booked', bookDate });
    const slot = `${path(linked)}/occurrences/${currentMonth}`;
    const link = await call('GET', `${slot}/link-preview?transactionId=${manual._id}`);
    await call('POST', `${slot}/link`, { expectedVersion: link.expectedVersion, proof: link.proof, transactionId: manual._id, confirmPendingRemoval: true, commandId: randomUUID() });
    const unlink = await call('GET', `${slot}/assignment-preview`);
    await call('POST', `${slot}/unlink`, { expectedVersion: unlink.source.expectedVersion, proof: unlink.proof, currentChoice: 'release', commandId: randomUUID() });

    const deleted = await create('V28 deleted', '2026-11');
    const deletion = await call('GET', `${path(deleted)}/delete-preview`);
    await call('DELETE', path(deleted), { expectedVersion: deletion.expectedVersion, proof: deletion.proof, confirmedTitle: deletion.title, confirm: true }, 204);

    const reverted = await create('V28 original revision', '2026-11');
    await call('PATCH', path(reverted), { expectedVersion: reverted.recurrence.mutationVersion, commandId: randomUUID(), confirmPendingConflicts: true, config: { title: 'V28 discarded revision' } });
    const discard = await call('GET', `${path(reverted)}/revisions/latest/discard-preview`);
    await call('POST', `${path(reverted)}/revisions/latest/discard`, { expectedVersion: discard.expectedVersion, proof: discard.proof, confirmPendingRemoval: false, commandId: randomUUID() });

    const readState = async () => ({
        month: await call('GET', `${base}/month-view?month=${currentMonth}`),
        transactions: await call('GET', `/api/transactions?accountId=${account._id}`),
        history: await call('GET', `${path(booked)}/history`),
        detail: await call('GET', path(reverted)),
        activity: await call('GET', `${base}/activity`)
    });
    const verify = async () => {
        const txs = s.db.collection('transactions');
        const part = await txs.findOne({ accountId, _id: new ObjectId(split._id) });
        assert.equal(String(part.parentTransactionId), parentId);
        assert.equal(part.status, 'booked');
        assert.equal(part.bookDate.toISOString(), bookDate);
        assert.equal(part.amountMinor, 1000);
        assert.equal(await txs.countDocuments({ accountId, _id: new ObjectId(skipped.occurrence.parent.id) }), 0);
        const preserved = await txs.findOne({ accountId, _id: new ObjectId(manual._id) });
        assert.equal(preserved.amountMinor, 9100);
        assert.equal(preserved.provenance.currentAssignment, null);
        await call('GET', path(deleted), undefined, 404);
        const state = await readState();
        assert.equal(state.detail.recurrence.currentRevision.id, reverted.recurrence.currentRevision.id);
        const occurrences = s.db.collection('recurrence_occurrences');
        for (const [template, resolution] of [
            [skipped, 'skipped'],
            [linked, 'intentionallyReleased']
        ]) {
            const occurrence = await occurrences.findOne({ accountId, recurrenceId: new ObjectId(template.recurrence.id), occurrenceKey: currentMonth });
            assert.equal(occurrence.resolution, resolution);
            assert.equal(occurrence.parentTransactionId, null);
        }
        const events = s.db.collection('events');
        for (const code of ['transaction.booked', 'occurrence.skipped', 'occurrence.linked', 'occurrence.unlinked', 'recurrence.deleted', 'recurrence.revision.discarded']) {
            const records = await events.find({ accountId, code }).toArray();
            assert.equal(records.length, 1, code);
            assert.equal(String(records[0].actor.userId), owner.userId, code);
        }
        return state;
    };

    const before = await verify();
    const snapshot = await s.snapshot();
    await s.restart();
    assert.deepEqual(await verify(), before);
    assert.deepEqual(await s.snapshot(), snapshot);

    await s.restart(async ({ uri, backupRoot }) => {
        assert.match(s.db.databaseName, /^tobu_test_[a-f0-9]{32}$/);
        // This fixture owns one synthetic user. Leave the TTL guard enabled and the isolated TTL collection empty.
        await s.db.collection('auth_sessions').deleteMany({ userId: new ObjectId(owner.userId) });
        assert.equal(await s.db.collection('auth_sessions').countDocuments(), 0);
        const backup = new ToolsBackup(s.client, s.db, uri, backupRoot, 'docker-local');
        const runId = randomUUID();
        const target = s.db.databaseName;
        const saved = await inventory(s.db);
        await backup.prepare(runId, target);
        assert.deepEqual((await backup.inspect(runId, target)).inventory, saved);
        const removed = await s.db.collection('events').deleteOne({ accountId, code: 'recurrence.deleted' });
        assert.equal(removed.deletedCount, 1);
        await backup.restore(runId, target, []);
        assert.deepEqual(await inventory(s.db), saved);
    });

    const login = await s.expectCall(undefined, 'POST', '/api/auth/login', { email: owner.email, password: owner.password });
    owner.token = login.accessToken;
    assert.deepEqual(await verify(), before);
    assert.deepEqual(await s.snapshot(), snapshot);
});
