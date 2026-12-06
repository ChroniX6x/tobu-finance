import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, dirname } from 'node:path';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { apiRoot, webRoot, webRequire } from './lib/config.mjs';
import { temporaryDatabase } from './lib/docker.mjs';
import { startBrowserResponseProxy } from './lib/browser-response-proxy.mjs';
import { run, start, stop, waitHttp, ownedChildren } from './lib/processes.mjs';

async function freePort() {
    const s = createServer().listen(0, '127.0.0.1');
    await once(s, 'listening');
    const p = s.address().port;
    await new Promise((r) => s.close(r));
    return p;
}
let database, browserProxy, scratch, backupRoot, cleanupPromise;
const abort = new AbortController();
async function removeTemporary(path) {
    if (dirname(resolve(path)) !== resolve(tmpdir())) throw new Error('Invalid test temporary path');
    await rm(path, { recursive: true, force: true });
}
async function cleanup() {
    return (cleanupPromise ??= (async () => {
        await Promise.all([...ownedChildren].map(stop));
        try {
            if (browserProxy) await browserProxy.stop();
            if (database) await database.stop();
        } finally {
            if (scratch) await removeTemporary(scratch);
            if (backupRoot) await removeTemporary(backupRoot);
        }
    })());
}
// Abort startup, stop owned commands, then let the single finally block remove resources.
process.on('SIGINT', () => {
    process.exitCode = 130;
    abort.abort();
    void Promise.all([...ownedChildren].map(stop));
});
process.on('SIGTERM', () => {
    process.exitCode = 143;
    abort.abort();
    void Promise.all([...ownedChildren].map(stop));
});
try {
    const mode = process.argv[2];
    if (!['integration', 'browser'].includes(mode)) throw new Error('Use integration or browser');
    const selectedFiles = process.argv.slice(3);
    const filePattern = mode === 'browser' ? /^[a-z0-9-]+\.real\.spec\.ts$/ : /^[a-z0-9-]+\.test\.mjs$/;
    if (selectedFiles.some((file) => !filePattern.test(file))) throw new Error('Only explicit test filenames for the selected mode are supported');
    // All integration files share TEST_MONGODB_URI; several deliberately reset their database.
    // Run files serially by default to prevent cross-file data and DDL races. An explicit higher
    // concurrency override is diagnostic-only and can reintroduce shared-database races.
    const integrationConcurrency = process.env.TOBU_INTEGRATION_CONCURRENCY ?? '1';
    if (mode === 'integration' && (!/^[1-9]\d*$/.test(integrationConcurrency) || !Number.isSafeInteger(Number(integrationConcurrency)) || Number(integrationConcurrency) > 32))
        throw new Error('TOBU_INTEGRATION_CONCURRENCY must be an integer from 1 to 32');
    database = await temporaryDatabase(abort.signal);
    abort.signal.throwIfAborted();
    backupRoot = await mkdtemp(join(tmpdir(), 'tobu-stack-backups-'));
    const env = { ...process.env, NODE_ENV: 'test', TEST_MONGODB_URI: database.uri, MONGODB_URI: database.uri, TOBU_MIGRATION_BACKUP_DIR: backupRoot, TOBU_MIGRATION_BACKUP_MODE: 'docker-local' };
    delete env.MONGOD_BIN; // Tests never inherit a native or developer fallback.
    if (mode === 'integration') {
        await run(process.execPath, ['--test', `--test-concurrency=${integrationConcurrency}`, ...(selectedFiles.length ? selectedFiles.map((file) => `tests/integration/${file}`) : ['tests/integration/*.test.mjs'])], { cwd: apiRoot, env });
    } else {
        scratch = await mkdtemp(join(tmpdir(), 'tobu-e2e-'));
        env.TOBU_REAL_AUTH_STATE = resolve(scratch, 'auth.json');
        env.TOBU_E2E_OUTPUT_DIR = resolve(webRoot, 'test-results', basename(scratch));
        env.PORT = String(await freePort());
        do {
            env.WEB_PORT = String(await freePort());
        } while (env.WEB_PORT === env.PORT);
        env.HOST = '127.0.0.1';
        env.CORS_ORIGIN = `http://localhost:${env.WEB_PORT}`;
        // Real-browser suites run only against the fresh, isolated test DB above.
        // Keep both account-entry switches explicit and test-runtime-only.
        env.TOBU_TEST_ENABLE_V08 = '1';
        env.TOBU_TEST_ENABLE_V09_UI = '1';
        env.TOBU_TEST_ENABLE_V09_AUTOENSURE = '1';
        env.TOBU_TEST_ENABLE_V10_LIST = '1';
        env.TOBU_TEST_ENABLE_V11_DETAIL = '1';
        env.TOBU_TEST_ENABLE_V18_AMOUNT = '1';
        env.TOBU_TEST_ENABLE_V19_CANDIDATES = '1';
        env.TOBU_TEST_ENABLE_V20_LINK = '1';
        env.TOBU_TEST_ENABLE_V21_ASSIGNMENT = '1';
        env.TOBU_TEST_ENABLE_V22_LINKED_DELETE = '1';
        env.TOBU_TEST_ENABLE_V23_DELETE = '1';
        env.TOBU_TEST_ENABLE_V24_DISCARD = '1';
        env.TOBU_TEST_ENABLE_V25_INTEROP = '1';
        for (const kind of ['ACCESS', 'REFRESH']) {
            const keys = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
            env[`JWT_${kind}_PRIVATE_KEY_PEM`] = keys.privateKey;
            env[`JWT_${kind}_PUBLIC_KEY_PEM`] = keys.publicKey;
        }
        await run(process.execPath, [resolve(apiRoot, 'dist/src/database/cli.js'), 'init'], { cwd: scratch, env });
        abort.signal.throwIfAborted();
        const api = start(process.execPath, [resolve(apiRoot, 'dist/src/server.js')], { cwd: scratch, env, detached: process.platform !== 'win32' });
        await waitHttp(`http://127.0.0.1:${env.PORT}/ready`, api);
        abort.signal.throwIfAborted();
        env.E2E_EMAIL = 'integration@example.test';
        env.E2E_PASSWORD = 'Isolated-test-password';
        const apiOrigin = `http://127.0.0.1:${env.PORT}`;
        const response = await fetch(`${apiOrigin}/api/auth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: env.E2E_EMAIL, password: env.E2E_PASSWORD, name: 'Integration' }) });
        if (response.status !== 201) throw new Error('Isolated test registration failed');
        await response.body?.cancel();
        browserProxy = await startBrowserResponseProxy(apiOrigin);
        env.TOBU_API_TARGET = browserProxy.origin;
        env.TOBU_BROWSER_RESPONSE_LOOKUP = browserProxy.lookup;
        abort.signal.throwIfAborted();
        await run(process.execPath, [webRequire.resolve('@playwright/test/cli'), 'test', ...selectedFiles, '--project=chromium-real-api', '--workers=1'], { cwd: webRoot, env, detached: process.platform !== 'win32' });
    }
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
} finally {
    await cleanup();
}
