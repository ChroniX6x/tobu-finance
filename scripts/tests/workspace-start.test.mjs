import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { access, mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { apiRequire, root } from '../lib/config.mjs';
import { capture, start, stop } from '../lib/processes.mjs';
import { waitForStartup } from '../lib/startup.mjs';

test('contracts watcher signals readiness only after a successful initial emit', async (t) => {
    const parent = resolve(tmpdir());
    const scratch = await mkdtemp(resolve(parent, 'tobu-contract-watch-'));
    t.after(async () => {
        assert.equal(dirname(scratch), parent);
        await rm(scratch, { recursive: true, force: true });
    });
    const config = resolve(scratch, 'tsconfig.json');
    await writeFile(
        config,
        JSON.stringify({
            compilerOptions: { outDir: 'out', declaration: true, noEmitOnError: true, types: [] },
            files: ['contract.ts']
        })
    );
    const watch = () =>
        start(process.execPath, [resolve(root, 'scripts/watch-contracts.mjs'), config], {
            cwd: root,
            stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
            detached: process.platform !== 'win32'
        });
    const input = resolve(scratch, 'contract.ts');
    await writeFile(input, 'export const value: number = "invalid";');
    const invalid = watch();
    try {
        await assert.rejects(waitForStartup(invalid, 'Fixture watcher', 15000), /failed to start/);
        await assert.rejects(access(resolve(scratch, 'out/contract.js')), { code: 'ENOENT' });
    } finally {
        await stop(invalid);
    }
    await writeFile(input, 'export const value: number = 17;');
    const valid = watch();
    try {
        await waitForStartup(valid, 'Fixture watcher', 15000);
        assert.match(await readFile(resolve(scratch, 'out/contract.js'), 'utf8'), /= 17/);
        assert.match(await readFile(resolve(scratch, 'out/contract.d.ts'), 'utf8'), /value: number/);
        await writeFile(input, 'export const value: number = 42;');
        const deadline = Date.now() + 10000;
        let updated;
        do {
            updated = await readFile(resolve(scratch, 'out/contract.js'), 'utf8');
            if (/= 42/.test(updated)) break;
            await delay(100);
        } while (Date.now() < deadline);
        assert.match(updated, /= 42/, 'watcher continues emitting after initial readiness');
    } finally {
        await stop(valid);
    }

    const service = resolve(scratch, 'service.ts');
    const output = resolve(scratch, 'out/contract.js');
    await writeFile(service, 'console.log("fixture-ready", process.execArgv.includes("--inspect=127.0.0.1:0")); setInterval(() => {}, 1000);');
    const timestamp = new Date(Math.floor(Date.now() / 1000) * 1000);
    await utimes(output, timestamp, timestamp);
    const contractOutputs = dirname(output).replaceAll('\\', '/') + '/**/*.js';
    const api = start(process.execPath, [apiRequire.resolve('tsx/cli'), 'watch', '--clear-screen=false', '--include', contractOutputs, '--inspect=127.0.0.1:0', service], {
        cwd: scratch,
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: process.platform !== 'win32'
    });
    let log = '';
    api.stdout.on('data', (chunk) => {
        log += chunk;
    });
    api.stderr.on('data', (chunk) => {
        log += chunk;
    });
    const readyCount = () => [...log.matchAll(/fixture-ready true/g)].length;
    const waitReady = async (count) => {
        const deadline = Date.now() + 15000;
        while (readyCount() < count && api.exitCode === null && Date.now() < deadline) await delay(100);
        assert.equal(readyCount(), count, log);
    };
    try {
        await waitReady(1);
        await utimes(output, new Date(timestamp.getTime() + 5000), timestamp);
        await delay(750);
        assert.equal(readyCount(), 1, 'access time alone must not restart the API watcher');
        await writeFile(output, 'module.exports = 43;');
        await waitReady(2);
    } finally {
        await stop(api);
    }
});

async function contractOutputs() {
    const directory = resolve(root, 'packages/contracts/dist');
    const entries = await readdir(directory, { recursive: true, withFileTypes: true });
    const result = {};
    for (const entry of entries.filter((entry) => entry.isFile())) {
        const path = resolve(entry.parentPath, entry.name);
        const metadata = await stat(path, { bigint: true });
        result[path] = metadata.mtimeNs;
    }
    assert.ok(Object.keys(result).length, 'Build contracts before running tooling tests');
    return result;
}

test('occupied dev ports are rejected without rewriting watched contracts', async () => {
    const server = createServer().listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
        const port = server.address().port;
        const spare = createServer().listen(0, '127.0.0.1');
        await once(spare, 'listening');
        const freePort = spare.address().port;
        await new Promise((resolve) => spare.close(resolve));
        for (const occupied of ['api', 'web']) {
            const before = await contractOutputs();
            await assert.rejects(
                () =>
                    capture(process.execPath, [resolve(root, 'scripts/workspace.mjs'), 'dev'], {
                        cwd: root,
                        env: {
                            ...process.env,
                            NODE_ENV: 'development',
                            DB_MODE: 'external',
                            MONGODB_URI: 'mongodb://127.0.0.1:27017/tobu_unused_port_check',
                            API_PORT: String(occupied === 'api' ? port : freePort),
                            WEB_PORT: String(occupied === 'web' ? port : freePort)
                        }
                    }),
                /occupied/
            );
            assert.deepEqual(await contractOutputs(), before, 'Rejected start must not trigger the running watchers');
        }
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
});
