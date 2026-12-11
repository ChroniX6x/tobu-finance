import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import { AccountCalendarSchema, ChangeAccountTimeZoneSchema } from '../dist/account-time-zone.js';
import { CreateAccount, UpdateAccount } from '../dist/accounts.js';
import { usesMutationProof } from '../dist/creation-proof.js';
import { AccountResponse, ExpandedAccountResponse } from '../dist/resources.js';
import { AccountMasterDataResponseSchema } from '../dist/master-data.js';
import { AccountPlanningResponseSchema } from '../dist/planning.js';
import { ActivityWriteEventSchema, ActivityItemSchema } from '../dist/activity.js';
import { zoneAccount, zoneMasterData, zonePlanning } from './account-time-zone-examples.mjs';
test('P04 zone contracts: version zero, IANA, paired plan and strict command/proof recognition', () => {
    const body = { timeZone: 'Europe/Berlin', expectedVersion: 0, commandId: '11111111-1111-4111-8111-111111111111' };
    assert.deepEqual(ChangeAccountTimeZoneSchema.parse(body), body);
    for (const timeZone of ['+01:00', 'Not/AZone', '', ' Europe/Berlin']) assert.equal(ChangeAccountTimeZoneSchema.safeParse({ ...body, timeZone }).success, false);
    for (const key of ['actor', 'accountId', 'effectiveAtUTC', 'now', 'pendingZone', '__v']) assert.equal(ChangeAccountTimeZoneSchema.safeParse({ ...body, [key]: null }).success, false);
    assert.equal(CreateAccount.safeParse({ timeZone: 'Asia/Tokyo' }).success, true);
    assert.equal(UpdateAccount.safeParse({ timeZone: 'Asia/Tokyo' }).success, false);
    assert.equal(usesMutationProof('POST', '/api/accounts/111111111111111111111111/time-zone'), true);
    assert.equal(usesMutationProof('POST', '/api/accounts/111111111111111111111111/time-zone/unexpected'), false);
    const response = { currentMonth: '2026-11', zone: { effectiveZone: 'Europe/Berlin', pendingZone: 'America/New_York', effectiveAtUTC: '2026-11-01T04:00:00.000Z', accountVersion: 0 } };
    assert.deepEqual(AccountCalendarSchema.parse(JSON.parse(JSON.stringify(response))), response);
    assert.equal(AccountCalendarSchema.safeParse({ ...response, zone: { ...response.zone, pendingZone: null } }).success, false);
    assert.doesNotThrow(() => z.toJSONSchema(AccountCalendarSchema));
});

test('P04 calendar is required on complete account, expanded, master-data and planning responses', () => {
    for (const [schema, sample, path] of [
        [AccountResponse, zoneAccount, []],
        [ExpandedAccountResponse, { account: zoneAccount }, ['account']],
        [AccountMasterDataResponseSchema, zoneMasterData, ['account']],
        [AccountPlanningResponseSchema, zonePlanning, []]
    ]) {
        assert.doesNotThrow(() => schema.parse(JSON.parse(JSON.stringify(sample))));
        const missing = structuredClone(sample);
        let target = missing;
        for (const key of path) target = target[key];
        delete target.calendar;
        assert.equal(schema.safeParse(missing).success, false, 'calendar must not become optional to accommodate old fixtures');
    }
    assert.equal(AccountPlanningResponseSchema.parse(zonePlanning).calendar.currentMonth, '2026-10');
    assert.equal(AccountPlanningResponseSchema.parse(zonePlanning).referenceMonth, '2026-09', 'explicit historical month is not CURRENT');
});

test('P04 central activity contracts require a genuine user action and paired zone parameters', () => {
    const event = {
        schemaVersion: 1,
        accountId: zoneAccount._id,
        date: '2026-10-15T12:00:00.000Z',
        code: 'account.timezone.changed',
        actor: { kind: 'user', userId: 'b'.repeat(24) },
        trigger: { kind: 'user_action' },
        subject: { kind: 'account', id: zoneAccount._id },
        params: { previousEffectiveZone: 'Europe/Berlin', previousPendingZone: null, selectedZone: 'America/New_York', pendingZone: 'America/New_York', effectiveAtUTC: '2026-11-01T04:00:00.000Z' }
    };
    assert.equal(ActivityWriteEventSchema.safeParse(event).success, true);
    assert.equal(ActivityWriteEventSchema.safeParse({ ...event, actor: { kind: 'system' }, trigger: { kind: 'automation' } }).success, false);
    assert.equal(ActivityWriteEventSchema.safeParse({ ...event, subject: { kind: 'account', id: 'c'.repeat(24) } }).success, false);
    assert.equal(ActivityWriteEventSchema.safeParse({ ...event, params: { ...event.params, pendingZone: null } }).success, false);
    assert.equal(ActivityWriteEventSchema.safeParse({ ...event, params: { ...event.params, actor: 'forged' } }).success, false);
    const item = {
        id: 'd'.repeat(24),
        accountId: event.accountId,
        occurredAt: event.date,
        schemaVersion: 1,
        code: event.code,
        actor: { kind: 'user', memberId: null, displayName: 'Owner' },
        trigger: { kind: 'user_action' },
        subject: { ...event.subject, deleted: false },
        params: event.params
    };
    assert.equal(ActivityItemSchema.safeParse(item).success, true, 'the same complete view is valid with its genuine user actor');
    assert.equal(ActivityItemSchema.safeParse({ ...item, actor: { kind: 'system' }, trigger: { kind: 'automation' } }).success, false, 'view cannot represent an impossible automatic zone action');
});
