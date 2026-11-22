import assert from 'node:assert/strict';
import { test } from 'node:test';
import { recurrenceFeatures } from '../../dist/src/config/recurrence-features.js';
test('P03 readiness is fixed off, immutable, and has no environment-enable escape hatch', () => {
    const original = process.env.TOBU_RECURRENCE_ENABLED;
    try {
        process.env.TOBU_RECURRENCE_ENABLED = 'true';
        assert.deepEqual(recurrenceFeatures, { implemented: false, enabled: false, accountEntryEnabled: false, autoEnsureEnabled: false, listEnabled: false });
        assert.throws(() => {
            recurrenceFeatures.enabled = true;
        }, TypeError);
    } finally {
        if (original === undefined) delete process.env.TOBU_RECURRENCE_ENABLED;
        else process.env.TOBU_RECURRENCE_ENABLED = original;
    }
});
