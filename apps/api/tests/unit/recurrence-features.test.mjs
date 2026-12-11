import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
const configUrl = new URL('../../dist/src/config/recurrence-features.js', import.meta.url);

function configuredFeatures(runtime, switches = {}) {
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('TOBU_TEST_ENABLE_')));
    const source = `import * as config from ${JSON.stringify(configUrl.href)};
        const { recurrenceFeatures, ...capabilities } = config;
        console.log(JSON.stringify({ recurrenceFeatures, capabilities, frozen: Object.isFrozen(recurrenceFeatures) }));`;
    return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', source], { encoding: 'utf8', env: { ...env, NODE_ENV: runtime, ...switches } }));
}

test('ordinary development and built app startup expose the complete immutable feature', () => {
    for (const runtime of ['development', 'production']) {
        const { recurrenceFeatures, capabilities, frozen } = configuredFeatures(runtime);
        assert.deepEqual(recurrenceFeatures, { implemented: true, enabled: true, accountEntryEnabled: true, autoEnsureEnabled: true, listEnabled: true });
        assert.ok(Object.values(capabilities).every((enabled) => enabled === true));
        assert.equal(frozen, true);
    }
});

test('isolated tests can retain disabled defaults or enable selected capabilities', () => {
    const defaults = configuredFeatures('test');
    assert.deepEqual(defaults.recurrenceFeatures, { implemented: false, enabled: false, accountEntryEnabled: false, autoEnsureEnabled: false, listEnabled: false });
    assert.ok(Object.values(defaults.capabilities).every((enabled) => enabled === false));

    const selected = configuredFeatures('test', { TOBU_TEST_ENABLE_V08: '1', TOBU_TEST_ENABLE_V09_AUTOENSURE: '1', TOBU_TEST_ENABLE_V20_LINK: '1' });
    assert.deepEqual(selected.recurrenceFeatures, { ...defaults.recurrenceFeatures, autoEnsureEnabled: true });
    assert.equal(selected.capabilities.recurrenceWriteEnabled, true);
    assert.equal(selected.capabilities.recurrenceLinkEnabled, false);
});
