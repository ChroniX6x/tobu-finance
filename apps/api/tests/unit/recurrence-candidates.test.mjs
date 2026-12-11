import assert from 'node:assert/strict';
import { test } from 'node:test';
import { candidateSuggestionSignals } from '../../dist/src/services/recurrence-candidates.js';

test('V19 suggestions use a literal case-insensitive title, a bounded amount range and calendar months', () => {
    const signals = candidateSuggestionSignals({ title: 'Power (A+B)', expectedAmountMinor: 8000, occurrenceKey: '2026-01' });
    assert.ok(signals.title.test('prepaid POWER (a+b)'));
    assert.equal(signals.title.test('Power aaab'), false);
    assert.equal(signals.minAmount, 6400);
    assert.equal(signals.maxAmount, 9600);
    assert.equal(signals.from.toISOString(), '2025-12-01T00:00:00.000Z');
    assert.equal(signals.until.toISOString(), '2026-03-01T00:00:00.000Z');
    assert.equal(candidateSuggestionSignals({ title: 'Energy', expectedAmountMinor: 0, occurrenceKey: '2026-11' }).minAmount, null);
});
