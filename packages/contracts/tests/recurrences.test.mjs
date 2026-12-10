import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import { recurrenceSchemas as schemas, recurrenceOperations as operations, RecurrenceAvailabilitySchema, isRecurrenceDue } from '../dist/recurrences.js';
import { endpoints } from '../dist/endpoints.js';
import { recurrenceExamples as examples, config, ids, parent, provenance, occurrence, root } from './recurrences-examples.mjs';

test('P03 every planned request/response schema has an independent JSON example and exports to OpenAPI', () => {
    assert.deepEqual(Object.keys(examples).sort(), Object.keys(schemas).sort());
    for (const [name, schema] of Object.entries(schemas)) {
        assert.doesNotThrow(() => schema.parse(JSON.parse(JSON.stringify(examples[name]))), name);
        assert.doesNotThrow(() => z.toJSONSchema(schema), name);
    }
});
test('P03 config: shared/private/guest, safe cents, interval 1..600, optional day, explicit nulls', () => {
    for (const intervalMonths of [1, 2, 3, 5, 6, 12, 600]) for (const dayOfMonth of [null, 1, 29, 30, 31]) assert.equal(schemas.RecurrenceConfig.safeParse({ ...config, intervalMonths, dayOfMonth }).success, true);
    for (const intervalMonths of [0, -1, 1.5, 601, '1', null, true, Infinity, NaN]) assert.equal(schemas.RecurrenceConfig.safeParse({ ...config, intervalMonths }).success, false);
    for (const amount of [-1, 0.1, '100', Infinity, Number.MAX_SAFE_INTEGER + 1]) assert.equal(schemas.RecurrenceConfig.safeParse({ ...config, expectedAmountMinor: amount }).success, false);
    assert.equal(schemas.RecurrenceConfig.safeParse({ ...config, source: 'private', paidByMemberId: ids.member }).success, true);
    assert.equal(schemas.RecurrenceConfig.safeParse({ ...config, source: 'private', paidByMemberId: null }).success, false);
    assert.equal(schemas.RecurrenceConfig.safeParse({ ...config, paidByMemberId: ids.member }).success, false);
    assert.equal(schemas.RecurrenceConfig.safeParse({ ...config, dayOfMonth: 32 }).success, false);
});
test('recurrence due month calculation is shared, inclusive at start, and interval-bound', () => {
    assert.equal(isRecurrenceDue('2026-11', '2026-11', 1), true);
    assert.equal(isRecurrenceDue('2027-02', '2026-11', 3), true);
    assert.equal(isRecurrenceDue('2027-01', '2026-11', 3), false);
    assert.equal(isRecurrenceDue('2026-10', '2026-11', 1), false);
    assert.equal(isRecurrenceDue('2026-12', '2026-11', 2), false);
    assert.throws(() => isRecurrenceDue('2026-13', '2026-11', 1));
    assert.throws(() => isRecurrenceDue('2026-11', '2026-11', 0));
});
test('P03 strict writes reject actor/account/provenance/clock/version spoofing at every command boundary', () => {
    for (const operation of operations.filter((op) => op.request)) {
        const schema = schemas[operation.request];
        for (const key of ['accountId', 'actor', 'trigger', 'sourceRevisionId', 'occurrenceKey', 'origin', 'now', 'effectiveAtUTC'])
            assert.equal(schema.safeParse({ ...examples[operation.request], [key]: null }).success, false, `${operation.request}.${key}`);
    }
    for (const value of [0, -1, 1.5, '1', Number.MAX_SAFE_INTEGER + 1]) assert.equal(schemas.RecurrenceUpdate.safeParse({ ...examples.RecurrenceUpdate, expectedVersion: value }).success, false);
    assert.equal(schemas.RecurrenceUpdate.safeParse({ ...examples.RecurrenceUpdate, config: {} }).success, false);
    assert.deepEqual(schemas.RecurrenceUpdate.parse(examples.RecurrenceUpdate).config, { expectedAmountMinor: 12500 }, 'partial patch must not inject defaults that clear a stored private payer/day/notes');
    assert.equal(schemas.RecurrenceUnlink.safeParse({ ...examples.RecurrenceUnlink, currentChoice: 'automatic' }).success, false);
    assert.equal(schemas.RecurrenceDelete.safeParse({ ...examples.RecurrenceDelete, confirm: false }).success, false);
    assert.equal(schemas.RecurrenceDelete.safeParse({ ...examples.RecurrenceDelete, proof: '' }).success, false);
});
test('D07 ensure response records truthful per-root partial failure without weakening slot uniqueness', () => {
    const result = schemas.RecurrenceEnsureResult.parse(examples.RecurrenceEnsureResult);
    assert.equal(result.outcomes.length, 2);
    assert.deepEqual(result.outcomes[1], { recurrenceId: ids.occurrence, occurrenceKey: '2026-10', result: 'error', transactionId: null, code: 'ROOT_FAILED' });
    assert.equal(schemas.RecurrenceEnsureResult.safeParse({ ...examples.RecurrenceEnsureResult, outcomes: [{ ...result.outcomes[1], code: 'DATABASE_ERROR' }] }).success, false);
    assert.equal(schemas.RecurrenceEnsureResult.safeParse({ ...examples.RecurrenceEnsureResult, outcomes: [result.outcomes[0], { ...result.outcomes[0], result: 'existing' }] }).success, false);
});
test('P03 BankDate is a carrier; late payment keeps October provenance and November financial month', () => {
    const booked = { ...parent, status: 'booked', amountMinor: 123, bookDate: '2026-11-01T00:00:00.000Z', month: '2026-11-01T00:00:00.000Z' };
    assert.equal(schemas.RecurrenceParent.parse(booked).provenance.generatedFrom.occurrenceKey, '2026-10');
    assert.equal(schemas.RecurrenceParent.safeParse({ ...booked, month: '2026-10-01T00:00:00.000Z' }).success, false);
    for (const bookDate of ['2026-11-01', '2026-11-01T23:00:00.000Z', '2026-02-30T00:00:00.000Z']) assert.equal(schemas.RecurrenceParent.safeParse({ ...booked, bookDate }).success, false);
    assert.equal(schemas.RecurrenceParent.safeParse({ ...booked, month: 'invalid' }).success, false);
    assert.equal(schemas.RecurrenceParent.safeParse({ ...parent, bookDate: booked.bookDate, month: booked.month }).success, true, 'pending with date remains compatible');
});
test('P03 sparse slots, immutable generator and active assignment remain distinct; discarded IDs cannot be current', () => {
    for (const resolution of ['skipped', 'intentionallyReleased']) assert.equal(schemas.RecurrenceOccurrence.safeParse({ ...occurrence, resolution, parent: null }).success, true);
    assert.equal(schemas.RecurrenceOccurrence.safeParse({ ...occurrence, parent: { ...parent, accountId: ids.user } }).success, false);
    assert.equal(schemas.RecurrenceOccurrence.safeParse({ ...occurrence, resolution: 'skipped' }).success, false);
    const changedLink = { ...provenance, currentAssignment: { ...provenance.currentAssignment, occurrenceKey: '2026-11' } };
    assert.equal(schemas.RecurrenceProvenance.parse(changedLink).generatedFrom.occurrenceKey, '2026-10');
    assert.equal(schemas.RecurrenceRoot.safeParse({ ...root, currentRevision: { ...root.currentRevision, discardedAt: '2026-11-01T12:00:00.000Z' } }).success, false);
    assert.equal(schemas.RecurrenceRoot.safeParse({ ...root, nextRevisionOrdinal: 1 }).success, false);
    assert.equal(schemas.RecurrenceDeletePreview.safeParse({ ...examples.RecurrenceDeletePreview, manualLinkedCount: 1 }).success, false, 'manual pending also blocks delete');
    assert.equal(schemas.RecurrenceDeletePreview.safeParse({ ...examples.RecurrenceDeletePreview, editedPendingIds: [examples.RecurrenceDeletePreview.recurrenceId] }).success, false);
});
test('P03 IANA boundary projection is paired', () => {
    assert.equal(schemas.RecurrenceAccountZone.safeParse({ ...examples.RecurrenceAccountZone, pendingZone: null }).success, false);
    assert.equal(schemas.RecurrenceZoneUpdate.safeParse({ ...examples.RecurrenceZoneUpdate, timeZone: '+01:00' }).success, false);
});
test('availability accepts activated writers and keeps isolated capability combinations valid', () => {
    assert.equal(RecurrenceAvailabilitySchema.safeParse({ implemented: false, enabled: false, accountEntryEnabled: false, autoEnsureEnabled: false, listEnabled: false }).success, true);
    assert.equal(RecurrenceAvailabilitySchema.safeParse({ implemented: false, enabled: false, accountEntryEnabled: true, autoEnsureEnabled: true, listEnabled: true }).success, true);
    assert.equal(RecurrenceAvailabilitySchema.safeParse({ implemented: true, enabled: true, accountEntryEnabled: true, autoEnsureEnabled: true, listEnabled: true }).success, true);
    assert.equal(RecurrenceAvailabilitySchema.safeParse({ implemented: false, enabled: true, accountEntryEnabled: true, autoEnsureEnabled: true, listEnabled: true }).success, false);
    assert.equal(RecurrenceAvailabilitySchema.safeParse({ implemented: true, enabled: false, accountEntryEnabled: true, autoEnsureEnabled: true, listEnabled: true }).success, false);
});
test('the list exposes a nullable execution date as a canonical BankDate carrier', () => {
    assert.equal(schemas.RecurrenceListItem.safeParse(examples.RecurrenceListItem).success, true);
    assert.equal(schemas.RecurrenceListItem.safeParse({ ...examples.RecurrenceListItem, lastExecutionDate: '2026-11-18T00:00:00.000Z' }).success, true);
    assert.equal(schemas.RecurrenceListItem.safeParse({ ...examples.RecurrenceListItem, lastExecutionDate: '2026-11-18T11:00:00.000Z' }).success, false);
});

test('V28 booking-template operations match the active contract inventory', () => {
    assert.equal(new Set(operations.map((op) => op.method + op.path)).size, operations.length);
    assert.ok(endpoints.every(({ path }) => path !== '/api/recurrences' && !path.startsWith('/api/recurrences/')));
    for (const op of operations) {
        const endpoint = endpoints.find((live) => live.method === op.method && live.path === op.path);
        assert.ok(endpoint, `${op.method} ${op.path} is registered`);
        assert.equal(endpoint.body, op.request ? schemas[op.request] : undefined);
        assert.equal(endpoint.query, op.query ? schemas[op.query] : undefined);
        assert.equal(endpoint.response, op.response ? schemas[op.response] : undefined);
        assert.equal(endpoint.status, op.status);
        if (op.request) assert.ok(schemas[op.request]);
        if (op.query) assert.ok(schemas[op.query]);
        if (op.response) assert.ok(schemas[op.response]);
        const ownerOnly = op.method === 'delete' || /delete-preview|discard/.test(op.path);
        assert.equal(op.role, ownerOnly ? 'owner' : 'member');
    }
});

test('P03 actual candidate fields, provenance truth, CURRENT outcomes and inactive list are enforced', () => {
    const candidate = { ...parent, title: 'Andere Zahlung', categoryId: ids.occurrence, isFromSharedAccount: false, paidByMemberId: ids.member, amountMinor: 1799 };
    const example = examples.RecurrenceCandidates;
    assert.deepEqual(schemas.RecurrenceCandidates.parse(example), example);
    for (const query of [{ fromMonth: '2026-12', toMonth: '2026-10' }, { amountMinor: '' }, { amountMinor: '2.5' }, { bookDate: '2026-11-31' }]) {
        assert.equal(schemas.RecurrenceCandidatesQuery.safeParse(query).success, false);
    }
    for (const patch of [{ title: '' }, { isFromSharedAccount: 'false' }, { categoryId: 'foreign' }, { paidByMemberId: 7 }]) assert.equal(schemas.RecurrenceParent.safeParse({ ...candidate, ...patch }).success, false);
    const manual = { ...parent, provenance: { origin: 'manual', generatedFrom: null, currentAssignment: provenance.currentAssignment } };
    assert.equal(schemas.RecurrenceOccurrence.safeParse({ ...occurrence, parent: manual }).success, false);
    assert.equal(schemas.RecurrenceOccurrence.safeParse({ ...occurrence, resolution: 'manualLinked', parent: manual }).success, true);
    const reassigned = { ...parent, provenance: { ...provenance, generatedFrom: { ...provenance.generatedFrom, occurrenceKey: '2026-09' } } };
    assert.equal(schemas.RecurrenceOccurrence.safeParse({ ...occurrence, resolution: 'manualLinked', parent: reassigned }).success, true);
    assert.equal(schemas.RecurrenceOccurrence.safeParse({ ...occurrence, parent: reassigned }).success, false);
    const ensure = examples.RecurrenceEnsureResult;
    assert.equal(schemas.RecurrenceEnsureResult.safeParse({ ...ensure, currentMonth: '2026-11' }).success, false);
    assert.equal(schemas.RecurrenceEnsureResult.safeParse({ ...ensure, outcomes: [...ensure.outcomes, ...ensure.outcomes] }).success, false);
    assert.equal(schemas.RecurrenceEnsureResult.safeParse({ ...ensure, outcomes: [{ ...ensure.outcomes[0], result: 'skipped' }] }).success, false);
    assert.equal(schemas.RecurrenceListItem.safeParse({ ...examples.RecurrenceListItem, recurrence: { ...root, isActive: false } }).success, false);
    assert.equal(schemas.RecurrenceBook.safeParse({ ...examples.RecurrenceBook, expectedRecurrenceVersion: undefined }).success, false);
    assert.equal(schemas.RecurrenceBook.safeParse({ ...examples.RecurrenceBook, bookDate: '2026-11-01' }).success, false);
});
