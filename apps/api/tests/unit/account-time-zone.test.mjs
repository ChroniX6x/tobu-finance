import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accountCalendar, planAccountTimeZone } from '../../dist/src/services/account-time-zone-policy.js';

test('TZ-01/02/03/04: account CURRENT uses explicit IANA, default Berlin, independent clocks', () => {
    const instant = new Date('2026-10-31T23:30:00.000Z');
    assert.equal(accountCalendar({}, instant).currentMonth, '2026-11');
    for (const [zone, month] of [
        ['Europe/Berlin', '2026-11'],
        ['America/New_York', '2026-10'],
        ['Asia/Tokyo', '2026-11'],
        ['Pacific/Auckland', '2026-11'],
        ['UTC', '2026-10']
    ])
        assert.equal(accountCalendar({ effectiveZone: zone }, instant).currentMonth, month);
    for (const zone of ['+01:00', 'Fake/Zone', ' Europe/Berlin']) assert.throws(() => planAccountTimeZone({}, instant, zone));
    assert.equal(accountCalendar({}, instant).zone.accountVersion, 0);
});
test('TZ-06/11/12/13: future-only max boundary, replacements, cancellation, expired projection without writes', () => {
    const account = { effectiveZone: 'Europe/Berlin', __v: 0 };
    const planned = planAccountTimeZone(account, new Date('2026-10-15T12:00:00Z'), 'America/New_York');
    assert.deepEqual(planned.next, { effectiveZone: 'Europe/Berlin', pendingZone: 'America/New_York', effectiveAtUTC: '2026-11-01T04:00:00.000Z' });
    const stored = { ...planned.next, __v: 2 };
    const before = structuredClone(stored);
    assert.equal(accountCalendar(stored, new Date('2026-11-01T03:59:59.999Z')).zone.effectiveZone, 'Europe/Berlin');
    assert.equal(accountCalendar(stored, new Date('2026-11-01T04:00:00.000Z')).zone.effectiveZone, 'America/New_York');
    assert.equal(accountCalendar(stored, new Date('2026-11-01T04:00:00.001Z')).currentMonth, '2026-11');
    assert.deepEqual(stored, before);
    assert.equal(planAccountTimeZone(stored, new Date('2026-10-16T12:00:00Z'), 'America/New_York').changed, false);
    assert.equal(planAccountTimeZone(stored, new Date('2026-11-01T01:00:00Z'), 'America/New_York').next.effectiveAtUTC, '2026-12-01T05:00:00.000Z');
    assert.equal(planAccountTimeZone(stored, new Date('2026-10-16T12:00:00Z'), 'Europe/Berlin').next.pendingZone, null);
    assert.equal(planAccountTimeZone(account, new Date('2026-10-16T12:00:00Z'), 'Europe/Berlin').changed, false);
    assert.equal(planAccountTimeZone(stored, new Date('2026-11-02T12:00:00Z'), 'Asia/Tokyo').next.effectiveZone, 'America/New_York');
});
test('TZ-04/13: leap/year, DST fold/gap and extreme zones keep CURRENT monotone across activation', () => {
    assert.equal(planAccountTimeZone({ effectiveZone: 'UTC' }, new Date('2026-10-15T12:00:00Z'), 'America/Havana').next.effectiveAtUTC, '2026-11-01T04:00:00.000Z', 'midnight fold: earliest actual local month start');
    assert.equal(planAccountTimeZone({ effectiveZone: 'Asia/Tokyo' }, new Date('2011-03-15T12:00:00Z'), 'Asia/Amman').next.effectiveAtUTC, '2011-03-31T22:00:00.000Z', 'midnight gap: first actual local day instant');
    assert.throws(
        () => accountCalendar({ effectiveAtUTC: new Date(NaN), pendingZone: 'UTC' }, new Date()),
        (error) => error.code === 'ACCOUNT_TIME_ZONE_INVALID'
    );
    assert.equal(accountCalendar({ __v: Number.MAX_SAFE_INTEGER }, new Date('2026-10-15T12:00:00Z')).zone.accountVersion, Number.MAX_SAFE_INTEGER);
    for (const instant of ['2024-02-28T23:30:00Z', '2026-12-31T23:30:00Z', '2026-03-08T07:00:00Z', '2026-11-01T06:00:00Z']) {
        for (const old of ['UTC', 'Europe/Berlin', 'America/New_York', 'Pacific/Auckland', 'Asia/Tokyo']) {
            for (const selected of ['Europe/Berlin', 'America/New_York', 'Pacific/Auckland', 'Asia/Tokyo']) {
                const next = planAccountTimeZone({ effectiveZone: old }, new Date(instant), selected).next;
                if (!next.effectiveAtUTC) continue;
                const boundary = new Date(next.effectiveAtUTC).getTime();
                assert.ok(boundary > new Date(instant).getTime());
                assert.ok(accountCalendar(next, new Date(boundary)).currentMonth >= accountCalendar(next, new Date(boundary - 1)).currentMonth);
            }
        }
    }
});
