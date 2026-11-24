import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { RecurrenceMutationResultSchema } from '@tobu/contracts/recurrence-mvp';
import { activityStack } from '../fixtures/activity-stack.mjs';
import { test } from 'node:test';

test('V13 real HTTP/ReplicaSet: lifecycle is CAS guarded, evented once, and preserves configuration history', { timeout: 300000 }, async (t) => {
    const s = await activityStack(t, { instant: '2026-11-23T12:00:00.000Z', enableV08: true, enableD07: true });
    const owner = await s.register('v13-lifecycle-owner');
    const memberUser = await s.register('v13-lifecycle-member');
    const outsider = await s.register('v13-lifecycle-outsider');
    const member = await s.expectCall(owner, 'POST', '/api/members', { name: 'V13 owner', userId: owner.userId }, 201);
    const account = await s.expectCall(owner, 'POST', '/api/accounts', { name: 'V13 account', members: [{ memberId: member._id }] }, 201);
    const linkedMember = await s.expectCall(memberUser, 'POST', '/api/members', { name: 'V13 linked member', userId: memberUser.userId }, 201);
    await s.db.collection('accounts').updateOne({ _id: new ObjectId(account._id) }, { $push: { members: { memberId: new ObjectId(linkedMember._id), role: 'member' } } });
    const admin = await s.register('v13-lifecycle-admin');
    await s.db.collection('users').updateOne({ _id: new ObjectId(admin.userId) }, { $set: { roles: ['admin', 'user'] } });
    const adminLogin = await s.call(undefined, 'POST', '/api/auth/login', { email: admin.email, password: admin.password });
    assert.equal(adminLogin.status, 200);
    admin.token = adminLogin.json.accessToken;
    const category = await s.expectCall(owner, 'POST', '/api/categories', { accountId: account._id, name: 'V13 category' }, 201);
    const base = `/api/accounts/${account._id}/recurrences`;
    const created = RecurrenceMutationResultSchema.parse(
        await s.expectCall(
            owner,
            'POST',
            base,
            {
                config: { title: 'Lifecycle template', type: 'expense', expectedAmountMinor: 12345, categoryId: category._id, source: 'shared', paidByMemberId: null, startMonth: '2027-01', intervalMonths: 1, dayOfMonth: 5, notes: null },
                commandId: randomUUID()
            },
            201
        )
    );
    const id = created.recurrence.id;
    const recurrenceId = new ObjectId(id);
    const accountId = new ObjectId(account._id);
    const root = await s.db.collection('recurrence_roots').findOne({ _id: recurrenceId });
    const revisionId = new ObjectId(created.recurrence.currentRevision.id);
    const pendingId = new ObjectId();
    const bookedId = new ObjectId();
    const splitId = new ObjectId();
    const assignment = (occurrenceKey) => ({ recurrenceId, occurrenceKey, sourceRevisionId: revisionId });
    await s.db.collection('transactions').insertMany([
        {
            _id: pendingId,
            accountId,
            title: 'Pending to retain',
            categoryId: new ObjectId(category._id),
            type: 'expense',
            amountMinor: 12345,
            month: new Date('2027-01-01T00:00:00.000Z'),
            bookDate: null,
            status: 'pending',
            isFromSharedAccount: true,
            paidByMemberId: null,
            parentTransactionId: null,
            provenance: { origin: 'generated', generatedFrom: assignment('2027-01'), currentAssignment: assignment('2027-01') }
        },
        {
            _id: bookedId,
            accountId,
            title: 'Booked to retain',
            categoryId: new ObjectId(category._id),
            type: 'expense',
            amountMinor: 12345,
            month: new Date('2027-02-01T00:00:00.000Z'),
            bookDate: new Date('2027-02-05T00:00:00.000Z'),
            status: 'booked',
            isFromSharedAccount: true,
            paidByMemberId: null,
            parentTransactionId: null,
            provenance: { origin: 'generated', generatedFrom: assignment('2027-02'), currentAssignment: assignment('2027-02') }
        },
        {
            _id: splitId,
            accountId,
            title: 'Split child to retain',
            categoryId: new ObjectId(category._id),
            type: 'expense',
            amountMinor: 12345,
            month: new Date('2027-02-01T00:00:00.000Z'),
            bookDate: new Date('2027-02-05T00:00:00.000Z'),
            status: 'booked',
            isFromSharedAccount: true,
            paidByMemberId: null,
            parentTransactionId: bookedId
        }
    ]);
    await s.db.collection('recurrence_occurrences').insertMany([
        { _id: new ObjectId(), accountId, recurrenceId, occurrenceKey: '2027-01', sourceRevisionId: revisionId, resolution: 'generated', parentTransactionId: pendingId },
        { _id: new ObjectId(), accountId, recurrenceId, occurrenceKey: '2027-02', sourceRevisionId: revisionId, resolution: 'generated', parentTransactionId: bookedId }
    ]);
    const existingTransactions = await s.db
        .collection('transactions')
        .find({ accountId, _id: { $in: [pendingId, bookedId, splitId] } })
        .sort({ _id: 1 })
        .toArray();
    const existingOccurrences = await s.db.collection('recurrence_occurrences').find({ accountId, recurrenceId }).sort({ _id: 1 }).toArray();
    const rejectedBefore = await s.snapshot();
    assert.equal((await s.call(outsider.token, 'POST', `${base}/${id}/deactivate`, { expectedVersion: 1, commandId: randomUUID() })).status, 404);
    assert.deepEqual(await s.snapshot(), rejectedBefore, 'an outsider cannot create domain or activity writes');
    const adminBefore = await s.snapshot();
    assert.equal((await s.call(admin.token, 'POST', `${base}/${id}/deactivate`, { expectedVersion: 1, commandId: randomUUID() })).status, 404);
    assert.deepEqual(await s.snapshot(), adminBefore, 'a global admin without account membership cannot mutate this recurrence');
    const deactivateBody = { expectedVersion: 1, commandId: randomUUID() };
    const deactivated = RecurrenceMutationResultSchema.parse(await s.expectCall(memberUser, 'POST', `${base}/${id}/deactivate`, deactivateBody, 200));
    assert.equal(deactivated.changed, true);
    assert.equal(deactivated.recurrence.isActive, false);
    assert.equal(deactivated.recurrence.mutationVersion, 2);
    const replay = RecurrenceMutationResultSchema.parse(await s.expectCall(memberUser, 'POST', `${base}/${id}/deactivate`, deactivateBody, 200));
    assert.equal(replay.changed, false);
    assert.equal(await s.db.collection('events').countDocuments({ 'params.recurrenceId': id, code: 'recurrence.deactivated' }), 1);
    assert.deepEqual(
        await s.db
            .collection('transactions')
            .find({ accountId, _id: { $in: [pendingId, bookedId, splitId] } })
            .sort({ _id: 1 })
            .toArray(),
        existingTransactions
    );
    assert.deepEqual(await s.db.collection('recurrence_occurrences').find({ accountId, recurrenceId }).sort({ _id: 1 }).toArray(), existingOccurrences);
    const noOpBefore = await s.snapshot();
    const noOp = RecurrenceMutationResultSchema.parse(await s.expectCall(memberUser, 'POST', `${base}/${id}/deactivate`, { expectedVersion: 2, commandId: randomUUID() }, 200));
    assert.equal(noOp.changed, false);
    assert.deepEqual(await s.snapshot(), noOpBefore, 'a no-op lifecycle command creates no event or write');
    const stale = await s.call(owner.token, 'POST', `${base}/${id}/activate`, { expectedVersion: 1, commandId: randomUUID() });
    assert.equal(stale.status, 409);
    assert.deepEqual(await s.snapshot(), noOpBefore, 'a stale lifecycle command is write-free');
    const activated = RecurrenceMutationResultSchema.parse(await s.expectCall(owner, 'POST', `${base}/${id}/activate`, { expectedVersion: 2, commandId: randomUUID() }, 200));
    assert.equal(activated.recurrence.isActive, true);
    assert.equal(activated.recurrence.mutationVersion, 3);
    assert.equal(await s.db.collection('events').countDocuments({ 'params.recurrenceId': id, code: 'recurrence.activated' }), 1);
    const finalRoot = await s.db.collection('recurrence_roots').findOne({ _id: recurrenceId });
    assert.equal(finalRoot.currentRevisionId.toString(), root.currentRevisionId.toString());
    assert.equal(finalRoot.nextRevisionOrdinal, root.nextRevisionOrdinal);
    assert.equal(await s.db.collection('recurrence_revisions').countDocuments({ recurrenceId }), 1);
    assert.equal(await s.db.collection('transactions').countDocuments({ accountId, 'provenance.generatedFrom.recurrenceId': recurrenceId }), 2);

    // Model a template that becomes due while inactive and has no current slot yet.
    await s.db.collection('recurrence_revisions').updateOne({ recurrenceId, ordinal: 1 }, { $set: { 'config.startMonth': '2026-11' } });
    await s.expectCall(owner, 'POST', `${base}/${id}/deactivate`, { expectedVersion: 3, commandId: randomUUID() }, 200);
    const choiceRequiredBefore = await s.snapshot();
    const choiceRequired = await s.call(owner.token, 'POST', `${base}/${id}/activate`, { expectedVersion: 4, commandId: randomUUID() });
    assert.equal(choiceRequired.status, 422);
    assert.equal(choiceRequired.json.code, 'CURRENT_CHOICE_REQUIRED');
    assert.deepEqual(await s.snapshot(), choiceRequiredBefore);
    const activation = { expectedVersion: 4, commandId: randomUUID(), currentChoice: 'create' };
    const activationResponse = await s.call(owner.token, 'POST', `${base}/${id}/activate`, activation);
    assert.equal(activationResponse.status, 200, `${activationResponse.text}\n${s.apiOutput}`);
    const activatedWithCurrent = RecurrenceMutationResultSchema.parse(activationResponse.json);
    assert.equal(activatedWithCurrent.changed, true);
    assert.equal(activatedWithCurrent.occurrence?.parent?.status, 'pending');
    const activationReplay = RecurrenceMutationResultSchema.parse(await s.expectCall(owner, 'POST', `${base}/${id}/activate`, activation, 200));
    assert.equal(activationReplay.changed, false);
    assert.equal(activationReplay.occurrence?.id, activatedWithCurrent.occurrence?.id);
    assert.equal(await s.db.collection('events').countDocuments({ 'params.recurrenceId': id, code: 'recurrence.activated' }), 2);
    assert.equal(await s.db.collection('events').countDocuments({ 'params.recurrenceId': id, code: 'occurrence.generated' }), 1);
    assert.equal(await s.db.collection('transactions').countDocuments({ accountId, 'provenance.generatedFrom.recurrenceId': recurrenceId }), 3);
    const exactLink = await s.call(owner.token, 'GET', `/api/transactions?accountId=${account._id}&parentTransactionId=null&transactionId=${pendingId}`);
    assert.equal(exactLink.status, 200, exactLink.text);
    assert.deepEqual(
        exactLink.json.items.map((item) => item._id),
        [pendingId.toHexString()]
    );

    // A current month becoming due while inactive uses exactly one explicit skip and is replay safe.
    const skipRootId = new ObjectId();
    const skipRevisionId = new ObjectId();
    const at = new Date('2026-11-23T12:00:00.000Z');
    const skipConfig = {
        title: 'Skip on activation',
        type: 'expense',
        expectedAmountMinor: 5000,
        categoryId: new ObjectId(category._id),
        source: 'shared',
        paidByMemberId: null,
        startMonth: '2026-11',
        intervalMonths: 1,
        dayOfMonth: null,
        notes: null
    };
    await s.db.collection('recurrence_roots').insertOne({ _id: skipRootId, accountId, isActive: false, mutationVersion: 1, nextRevisionOrdinal: 2, currentRevisionId: skipRevisionId, createdAt: at, updatedAt: at });
    await s.db.collection('recurrence_revisions').insertOne({ _id: skipRevisionId, accountId, recurrenceId: skipRootId, ordinal: 1, config: skipConfig, actorUserId: new ObjectId(owner.userId), createdAt: at, discardedAt: null });
    const skipBody = { expectedVersion: 1, commandId: randomUUID(), currentChoice: 'skip' };
    const skipResult = await s.expectCall(memberUser, 'POST', `${base}/${skipRootId}/activate`, skipBody, 200);
    assert.equal(skipResult.occurrence.resolution, 'skipped');
    const skipReplay = await s.expectCall(memberUser, 'POST', `${base}/${skipRootId}/activate`, skipBody, 200);
    assert.equal(skipReplay.changed, false);
    assert.equal(await s.db.collection('events').countDocuments({ 'params.recurrenceId': skipRootId.toHexString(), code: 'occurrence.skipped' }), 1);
    const mismatchedReplayBefore = await s.snapshot();
    const mismatchedReplay = await s.call(memberUser.token, 'POST', `${base}/${skipRootId}/activate`, { ...skipBody, currentChoice: 'create' });
    assert.equal(mismatchedReplay.status, 409, 'reusing a command ID with a different current-month choice conflicts');
    assert.deepEqual(await s.snapshot(), mismatchedReplayBefore, 'a mismatched replay cannot change the original skip result');

    // The account-open ensure and lifecycle CAS race may keep a committed occurrence, but cannot write after deactivation or duplicate it.
    const raceRootId = new ObjectId();
    const raceRevisionId = new ObjectId();
    await s.db.collection('recurrence_roots').insertOne({ _id: raceRootId, accountId, isActive: true, mutationVersion: 1, nextRevisionOrdinal: 2, currentRevisionId: raceRevisionId, createdAt: at, updatedAt: at });
    await s.db
        .collection('recurrence_revisions')
        .insertOne({ _id: raceRevisionId, accountId, recurrenceId: raceRootId, ordinal: 1, config: { ...skipConfig, title: 'Ensure race' }, actorUserId: new ObjectId(owner.userId), createdAt: at, discardedAt: null });
    const ensurePath = `/api/_test/recurrences/${account._id}/ensure-current`;
    const [ensureRace, deactivateRace] = await Promise.all([s.call(owner.token, 'POST', ensurePath, {}), s.call(memberUser.token, 'POST', `${base}/${raceRootId}/deactivate`, { expectedVersion: 1, commandId: randomUUID() })]);
    assert.equal(ensureRace.status, 200, ensureRace.text);
    assert.equal(deactivateRace.status, 200, deactivateRace.text);
    const raceSlots = await s.db.collection('recurrence_occurrences').find({ accountId, recurrenceId: raceRootId }).toArray();
    assert.ok(raceSlots.length <= 1);
    const raceTransactions = await s.db.collection('transactions').countDocuments({ accountId, 'provenance.currentAssignment.recurrenceId': raceRootId });
    assert.ok(raceTransactions <= 1);
    const postDeactivateEnsure = await s.call(owner.token, 'POST', ensurePath, {});
    assert.equal(postDeactivateEnsure.status, 200, postDeactivateEnsure.text);
    assert.equal(await s.db.collection('recurrence_occurrences').countDocuments({ accountId, recurrenceId: raceRootId }), raceSlots.length);
    assert.equal(await s.db.collection('transactions').countDocuments({ accountId, 'provenance.currentAssignment.recurrenceId': raceRootId }), raceTransactions);

    // Re-activation of an inactive recurrence with an existing skipped slot races with ensure.
    // Either the ensure sees it inactive or sees the existing slot after activation; neither may materialize a booking.
    const reactivateRaceRootId = new ObjectId();
    const reactivateRaceRevisionId = new ObjectId();
    const reactivateRaceOccurrenceId = new ObjectId();
    await s.db.collection('recurrence_roots').insertOne({ _id: reactivateRaceRootId, accountId, isActive: false, mutationVersion: 1, nextRevisionOrdinal: 2, currentRevisionId: reactivateRaceRevisionId, createdAt: at, updatedAt: at });
    await s.db
        .collection('recurrence_revisions')
        .insertOne({ _id: reactivateRaceRevisionId, accountId, recurrenceId: reactivateRaceRootId, ordinal: 1, config: { ...skipConfig, title: 'Ensure reactivation race' }, actorUserId: new ObjectId(owner.userId), createdAt: at, discardedAt: null });
    await s.db
        .collection('recurrence_occurrences')
        .insertOne({ _id: reactivateRaceOccurrenceId, accountId, recurrenceId: reactivateRaceRootId, occurrenceKey: '2026-11', sourceRevisionId: reactivateRaceRevisionId, resolution: 'skipped', parentTransactionId: null });
    const [reactivateEnsure, reactivateCommand] = await Promise.all([s.call(owner.token, 'POST', ensurePath, {}), s.call(memberUser.token, 'POST', `${base}/${reactivateRaceRootId}/activate`, { expectedVersion: 1, commandId: randomUUID() })]);
    assert.equal(reactivateEnsure.status, 200, reactivateEnsure.text);
    assert.equal(reactivateCommand.status, 200, reactivateCommand.text);
    assert.equal(reactivateCommand.json.recurrence.isActive, true);
    assert.equal(await s.db.collection('recurrence_occurrences').countDocuments({ accountId, recurrenceId: reactivateRaceRootId }), 1);
    assert.equal(await s.db.collection('recurrence_occurrences').countDocuments({ accountId, recurrenceId: reactivateRaceRootId, resolution: 'skipped' }), 1);
    assert.equal(await s.db.collection('transactions').countDocuments({ accountId, 'provenance.currentAssignment.recurrenceId': reactivateRaceRootId }), 0);
    assert.equal(await s.db.collection('events').countDocuments({ accountId, 'params.recurrenceId': reactivateRaceRootId.toHexString(), code: 'occurrence.generated' }), 0);

    await s.db.collection('users').updateOne({ _id: new ObjectId(memberUser.userId) }, { $set: { isActive: false } });
    const inactiveBefore = await s.snapshot();
    assert.equal((await s.call(memberUser.token, 'POST', `${base}/${skipRootId}/deactivate`, { expectedVersion: 2, commandId: randomUUID() })).status, 401);
    assert.deepEqual(await s.snapshot(), inactiveBefore, 'a disabled user cannot create lifecycle or activity writes');
});
