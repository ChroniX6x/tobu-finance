import { temporaryDatabase } from '../../../../scripts/lib/docker.mjs';
import { creationFetch } from './creation-fetch.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { MongoClient } from 'mongodb';
import { mongoReplyProxy } from './mongo-reply-proxy.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
async function freePort() {
    const socket = createServer();
    socket.listen(0, '127.0.0.1');
    await once(socket, 'listening');
    const port = socket.address().port;
    await new Promise((resolve, reject) => socket.close((error) => (error ? reject(error) : resolve())));
    return port;
}
const stop = async (child) => {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, 'exit');
    child.kill('SIGTERM');
    await exited;
};

export async function activityStack(
    t,
    {
        instant,
        zone,
        apiEntry,
        enableD07 = false,
        enableV08 = false,
        enableV09Ui = false,
        enableV09AutoEnsure = false,
        enableV10List = false,
        enableV11Detail = false,
        enableV18Amount = false,
        enableV19Candidates = false,
        enableV20Link = false,
        enableV21Assignment = false,
        enableV22LinkedDelete = false,
        enableV23Delete = false,
        enableV24Discard = false,
        enableV25Interop = false,
        apiAppName,
        dropCommitReply = false,
        d07FailureMode,
        d07AuthRace = false
    } = {}
) {
    const isolated = await temporaryDatabase();
    let release = async () => {};
    t.after(async () => {
        try {
            await release();
        } finally {
            await isolated.stop();
        }
    });
    const endpoint = isolated.uri;
    const parsed = new URL(endpoint);
    assert.equal(parsed.protocol, 'mongodb:');
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname), 'Only local test servers are accepted');
    const dbName = `tobu_test_${randomUUID().replaceAll('-', '')}`;
    parsed.pathname = `/${dbName}`;
    const uri = parsed.toString();
    const scratch = await mkdtemp(join(resolve(tmpdir()), 'tobu-acl-test-'));
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 3000 });
    let api;
    let replyProxy;
    let apiOutput = '';
    release = async () => {
        try {
            await stop(api);
            await replyProxy?.close();
            await client
                .db(dbName)
                .dropDatabase()
                .catch(() => {});
        } finally {
            await client.close();
        }
        if (dirname(resolve(scratch)) !== resolve(tmpdir())) throw new Error('Unexpected scratch path');
        await rm(scratch, { recursive: true, force: true });
    };
    await client.connect();
    assert.ok((await client.db('admin').command({ hello: 1 })).setName, 'Transactions need a replica set');

    const init = spawn(process.execPath, [join(root, 'dist/src/database/cli.js'), 'init'], {
        cwd: scratch,
        env: { ...process.env, NODE_ENV: 'test', MONGODB_URI: uri, TOBU_MIGRATION_BACKUP_DIR: join(scratch, 'backups'), TOBU_MIGRATION_BACKUP_MODE: 'docker-local' },
        windowsHide: true,
        stdio: 'inherit'
    });
    assert.equal((await once(init, 'exit'))[0], 0, 'Baseline initialization');
    const env = { ...process.env, NODE_ENV: 'test', MONGODB_URI: uri, PORT: String(await freePort()), CORS_ORIGIN: 'http://localhost:4200' };
    delete env.TOBU_TEST_ENABLE_D07;
    if (enableD07) env.TOBU_TEST_ENABLE_D07 = '1';
    delete env.TOBU_TEST_ENABLE_V08;
    if (enableV08) env.TOBU_TEST_ENABLE_V08 = '1';
    delete env.TOBU_TEST_ENABLE_V09_UI;
    if (enableV09Ui) env.TOBU_TEST_ENABLE_V09_UI = '1';
    delete env.TOBU_TEST_ENABLE_V09_AUTOENSURE;
    if (enableV09AutoEnsure) env.TOBU_TEST_ENABLE_V09_AUTOENSURE = '1';
    delete env.TOBU_TEST_ENABLE_V10_LIST;
    if (enableV10List) env.TOBU_TEST_ENABLE_V10_LIST = '1';
    delete env.TOBU_TEST_ENABLE_V11_DETAIL;
    if (enableV11Detail) env.TOBU_TEST_ENABLE_V11_DETAIL = '1';
    if (enableV18Amount) env.TOBU_TEST_ENABLE_V18_AMOUNT = '1';
    if (enableV19Candidates) env.TOBU_TEST_ENABLE_V19_CANDIDATES = '1';
    if (enableV20Link) env.TOBU_TEST_ENABLE_V20_LINK = '1';
    if (enableV21Assignment) env.TOBU_TEST_ENABLE_V21_ASSIGNMENT = '1';
    if (enableV22LinkedDelete) env.TOBU_TEST_ENABLE_V22_LINKED_DELETE = '1';
    delete env.TOBU_TEST_ENABLE_V23_DELETE;
    if (enableV23Delete) env.TOBU_TEST_ENABLE_V23_DELETE = '1';
    delete env.TOBU_TEST_ENABLE_V24_DISCARD;
    if (enableV24Discard) env.TOBU_TEST_ENABLE_V24_DISCARD = '1';
    delete env.TOBU_TEST_ENABLE_V25_INTEROP;
    if (enableV25Interop) env.TOBU_TEST_ENABLE_V25_INTEROP = '1';
    delete env.TOBU_TEST_D07_FAILURE_MODE;
    if (d07FailureMode) env.TOBU_TEST_D07_FAILURE_MODE = d07FailureMode;
    delete env.TOBU_TEST_D07_AUTH_RACE;
    if (d07AuthRace) env.TOBU_TEST_D07_AUTH_RACE = '1';
    if (apiAppName) {
        const apiUri = new URL(uri);
        apiUri.searchParams.set('appName', apiAppName);
        env.MONGODB_URI = apiUri.toString();
    }
    if (instant) env.TOBU_TEST_NOW = instant;
    if (zone) env.TZ = zone;
    for (const kind of ['ACCESS', 'REFRESH']) {
        const keys = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
        env[`JWT_${kind}_PRIVATE_KEY_PEM`] = keys.privateKey;
        env[`JWT_${kind}_PUBLIC_KEY_PEM`] = keys.publicKey;
    }
    if (dropCommitReply) {
        replyProxy = await mongoReplyProxy(new URL(uri));
        const proxied = new URL(uri);
        proxied.port = String(replyProxy.port);
        proxied.searchParams.set('appName', apiAppName ?? 'd07-integration');
        env.MONGODB_URI = proxied.toString();
    }
    const base = `http://127.0.0.1:${env.PORT}`;
    const start = async () => {
        api = spawn(process.execPath, [apiEntry ?? join(root, 'dist/src/server.js')], { cwd: scratch, env, windowsHide: true, stdio: apiEntry ? ['ignore', 'pipe', 'pipe', 'ipc'] : ['ignore', 'pipe', 'pipe'] });
        api.stdout.on('data', (data) => (apiOutput += data));
        api.stderr.on('data', (data) => (apiOutput += data));
        let ready = false;
        for (let attempt = 0; attempt < 250; attempt++) {
            assert.equal(api.exitCode, null, `API exited: ${apiOutput}`);
            try {
                if ((await fetch(`${base}/ready`, { signal: AbortSignal.timeout(500) })).ok) {
                    ready = true;
                    break;
                }
            } catch {
                /* wait */
            }
            await delay(200);
        }
        assert.ok(ready, `API did not become ready: ${apiOutput}`);
    };
    await start();

    const call = async (token, method, path, body, extraHeaders = {}) => {
        const response = await creationFetch(base + path, {
            method,
            signal: AbortSignal.timeout(15000),
            headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: ['Bearer', token].join(' ') } : {}), ...extraHeaders },
            ...(body ? { body: JSON.stringify(body) } : {})
        });
        const text = await response.text();
        return { status: response.status, text, json: text && response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : undefined };
    };
    const db = client.db(dbName);
    // Everything except authentication data: any write or event by a rejected request shows up here.
    const snapshot = async () => {
        const out = {};
        for (const { name } of await db.listCollections().toArray()) {
            if (name.startsWith('_tobu') || name === 'users' || name === 'auth_sessions' || name.startsWith('system.')) continue;
            out[name] = JSON.stringify(await db.collection(name).find({}).sort({ _id: 1 }).toArray());
        }
        out.userRevisions = JSON.stringify(
            await db
                .collection('users')
                .find({}, { projection: { _id: 1, __v: 1, isActive: 1 } })
                .sort({ _id: 1 })
                .toArray()
        );
        return out;
    };
    const register = async (name) => {
        const email = `${name}@example.test`;
        const password = `${name}-test-password`;
        const reg = await call(undefined, 'POST', '/api/auth/register', { email, password, name });
        assert.equal(reg.status, 201);
        return { token: reg.json.accessToken, userId: reg.json.user.id, email, password };
    };

    const expectCall = async (who, method, path, body, status = 200) => {
        const result = await call(who?.token, method, path, body);
        assert.equal(result.status, status, method + ' ' + path + ': ' + result.text);
        return result.json;
    };
    return {
        db,
        client,
        call,
        register,
        snapshot,
        expectCall,
        armCommitReplyLoss: () => replyProxy?.arm(),
        lostCommitReplies: () => replyProxy?.dropped() ?? 0,
        get apiProcess() {
            return api;
        },
        get apiOutput() {
            return apiOutput;
        },
        base,
        restart: async (beforeStart) => {
            await stop(api);
            await beforeStart?.({ uri, backupRoot: join(scratch, 'backups') });
            await start();
        }
    };
}
