import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RecurrenceConfigSchema } from '@tobu/contracts/recurrence-mvp';
import { buildUpcoming } from '../../dist/src/services/recurrence-detail.js';

const config = RecurrenceConfigSchema.parse({
    title: 'Monthly expense',
    type: 'expense',
    expectedAmountMinor: 12500,
    categoryId: '500000000000000000000001',
    source: 'shared',
    paidByMemberId: null,
    startMonth: '2026-01',
    intervalMonths: 1,
    dayOfMonth: null,
    notes: null
});

test('V11 future preview overlays skips and omits persisted real occurrences without writes', () => {
    const rows = [
        { occurrenceKey: '2026-11', resolution: 'skipped' },
        { occurrenceKey: '2026-12', resolution: 'generated' },
        { occurrenceKey: '2027-01', resolution: 'manualLinked' }
    ];
    assert.deepEqual(buildUpcoming(config, rows, '2026-11'), [
        { occurrenceKey: '2026-11', dayOfMonth: null, expectedAmountMinor: 12500, state: 'skipped' },
        { occurrenceKey: '2027-02', dayOfMonth: null, expectedAmountMinor: 12500, state: 'planned' },
        { occurrenceKey: '2027-03', dayOfMonth: null, expectedAmountMinor: 12500, state: 'planned' }
    ]);
});

test('V11 future preview keeps the schedule day clamped to the target month', () => {
    const day31 = RecurrenceConfigSchema.parse({ ...config, dayOfMonth: 31 });
    assert.deepEqual(buildUpcoming(day31, [], '2026-02').slice(0, 1), [{ occurrenceKey: '2026-02', dayOfMonth: 28, expectedAmountMinor: 12500, state: 'planned' }]);
});
