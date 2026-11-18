import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import mongoose from 'mongoose';
import { MongoClient, ObjectId, BSON } from 'mongodb';
import { temporaryDatabase } from '../../../../scripts/lib/docker.mjs';
import { migrations } from '../../dist/src/database/migration-catalog.js';
import { initializeBaseline } from '../../dist/src/database/baseline.js';
import { MigrationRunner } from '../../dist/src/database/migration-runner.js';
import { ToolsBackup, inventory } from '../../dist/src/database/migration-backup.js';
import { MemoryBackup } from '../fixtures/structural-fixture.mjs';

test('P04 additive account/event migration: actual Tools Up/Down, protected history, restore and partial recovery', { timeout: 300000 }, async (t) => {
    const isolated = await temporaryDatabase();
    let release = async () => {};
    t.after(async () => {
        try {
            await release();
        } finally {
            await isolated.stop();
        }
    });
    const url = new URL(isolated.uri);
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
    url.pathname = `/tobu_test_p04_migration_${randomUUID().replaceAll('-', '')}`;
    const uri = url.toString();
    const client = await new MongoClient(uri).connect();
    const db = client.db();
    const scratch = await mkdtemp(join(tmpdir(), 'tobu-p04-migration-'));
    await mongoose.connect(uri, { autoCreate: false, autoIndex: false });
    release = async () => {
        try {
            await mongoose.disconnect();
            await client.close();
        } finally {
            assert.equal(dirname(resolve(scratch)), resolve(tmpdir()));
            await rm(scratch, { recursive: true, force: true });
        }
    };
    const current = migrations.find((entry) => entry.id === '20261116235253618-account-time-zone');
    assert.ok(current);
    const base = migrations.filter((entry) => entry.id < current.id);
    assert.equal(base.at(-1).id, current.migration.predecessor);
    const tools = () => new ToolsBackup(client, db, uri, scratch, 'docker-local');
    const runner = (entry = current, backup = tools()) => new MigrationRunner(client, db, uri, 'test', [...base, entry], { backup });
    const execute = async (r, direction = 'up') => r.run(direction, (await r.plan(direction)).confirmation, true);
    const recover = async (r, action) => {
        const plan = await r.plan();
        return r.recover(plan.confirmation, plan.recovery.runId, true, action);
    };
    const ids = { account: new ObjectId(), transaction: new ObjectId(), user: new ObjectId() };
    const save = async () => Object.fromEntries(await Promise.all(['accounts', 'events', 'transactions'].map(async (name) => [name, (await db.collection(name).find().sort({ _id: 1 }).toArray()).map((row) => BSON.serialize(row).toString('hex'))])));
    const metadata = async () =>
        (await inventory(db))
            .filter((row) => ['accounts', 'events', 'transactions'].includes(row.name))
            .map((row) => ({ name: row.name, indexes: row.indexes, options: { validationLevel: 'strict', validationAction: 'error', ...JSON.parse(row.options) } }));
    const reset = async (empty = false) => {
        // Only this newly created, uniquely named local test database is reset between independent recovery scenarios.
        await db.dropDatabase();
        await initializeBaseline();
        if (!empty) {
            await db.collection('accounts').insertOne({ _id: ids.account, name: 'Historical account', currency: 'EUR', members: [] });
            await db.collection('events').insertOne({ accountId: ids.account, date: new Date('2020-01-01T12:00:00Z'), code: 'historical.unknown', params: { retained: true }, createdByMemberId: null });
            await db.collection('transactions').insertOne({
                _id: ids.transaction,
                accountId: ids.account,
                title: 'Preserve cents',
                type: 'expense',
                amountMinor: 10001,
                month: new Date('2026-11-01T00:00:00Z'),
                status: 'pending',
                isFromSharedAccount: true,
                parentTransactionId: null,
                bookDate: null
            });
        }
        const predecessors = new MigrationRunner(client, db, uri, 'test', base, { backup: new MemoryBackup(db) });
        while ((await predecessors.plan()).migrations.length) await execute(predecessors);
    };
    const clone = () => ({ ...current, migration: { ...current.migration, up: current.migration.up.map((step) => ({ ...step })), down: current.migration.down.map((step) => ({ ...step })) } });
    const event = () => ({
        accountId: ids.account,
        date: new Date('2026-11-17T12:00:00Z'),
        schemaVersion: 1,
        code: 'account.timezone.changed',
        subject: { kind: 'account', id: ids.account.toHexString() },
        actor: { kind: 'user', userId: ids.user.toHexString() },
        trigger: { kind: 'user_action' },
        params: { previousEffectiveZone: 'Europe/Berlin', previousPendingZone: null, selectedZone: 'America/New_York', pendingZone: 'America/New_York', effectiveAtUTC: '2026-12-01T05:00:00.000Z' }
    });
    await t.test('empty and historical accounts, actual Tools Up/Down; later finance values and metadata survive', async () => {
        for (const empty of [true, false]) {
            await reset(empty);
            const original = await save(),
                beforeMetadata = await metadata();
            const r = runner();
            await execute(r);
            if (!empty) {
                const account = await db.collection('accounts').findOne({ _id: ids.account });
                assert.equal(account.effectiveZone, 'Europe/Berlin');
                assert.equal(account.pendingZone, null);
                assert.equal(account.effectiveAtUTC, null);
                assert.deepEqual((await save()).events, original.events);
                assert.deepEqual((await save()).transactions, original.transactions);
                await assert.rejects(db.collection('accounts').updateOne({ _id: ids.account }, { $unset: { effectiveZone: '' } }), (error) => error.code === 121);
                await assert.rejects(db.collection('accounts').updateOne({ _id: ids.account }, { $set: { pendingZone: 'UTC', effectiveAtUTC: null } }), (error) => error.code === 121);
                await db.collection('transactions').updateOne({ _id: ids.transaction }, { $set: { amountMinor: 10003 } });
            }
            const later = await save();
            await execute(r, 'down');
            const after = await save();
            assert.deepEqual(after.accounts, original.accounts);
            assert.deepEqual(after.events, later.events);
            assert.deepEqual(after.transactions, later.transactions);
            assert.deepEqual(await metadata(), beforeMetadata);
        }
    });
    await t.test('new event validates exact subject/user/pairs; retained history and nondefault/pending zones block Down', async () => {
        for (const state of ['event', 'nondefault', 'pending']) {
            await reset();
            const r = runner();
            await execute(r);
            if (state === 'event') {
                const row = event();
                await db.collection('events').insertOne(row);
                for (const invalid of [
                    { ...event(), actor: { kind: 'system' }, trigger: { kind: 'automation' } },
                    { ...event(), subject: { kind: 'account', id: new ObjectId().toHexString() } },
                    { ...event(), params: { ...event().params, pendingZone: null } }
                ])
                    await assert.rejects(db.collection('events').insertOne(invalid), (error) => error.code === 121);
            } else await db.collection('accounts').updateOne({ _id: ids.account }, { $set: state === 'nondefault' ? { effectiveZone: 'UTC' } : { pendingZone: 'UTC', effectiveAtUTC: new Date('2026-12-01T00:00:00Z') } });
            const retained = await save();
            await assert.rejects(execute(r, 'down'), /blocks (?:destructive )?Down/);
            assert.deepEqual(await save(), retained);
            if ((await r.plan()).recovery) {
                await recover(r, 'restore');
                assert.deepEqual(await save(), retained);
            }
        }
    });
    await t.test('failed real Up/Down DDL uses actual Tools archive to restore BSON, validators and indexes', async () => {
        for (const direction of ['up', 'down']) {
            await reset();
            if (direction === 'down') await execute(runner());
            const original = await save(),
                beforeMetadata = await metadata(),
                entry = clone();
            const apply = entry.migration[direction][0].apply;
            entry.migration[direction][0].apply = async (context) => {
                await apply(context);
                throw new Error('P04 lost DDL reply');
            };
            const r = runner(entry);
            await assert.rejects(execute(r, direction), /lost DDL reply/);
            assert.ok((await r.plan()).recovery);
            await recover(r, 'restore');
            assert.deepEqual(await save(), original);
            assert.deepEqual(await metadata(), beforeMetadata);
        }
    });
    await t.test('verified partial resume; ambiguous schema rejected before actual Tools restoration', async () => {
        await reset();
        const entry = clone();
        const verify = entry.migration.up[0].verify;
        entry.migration.up[0].verify = async (context) => {
            await verify(context);
            throw new Error('P04 verify interrupted');
        };
        const r = runner(entry);
        await assert.rejects(execute(r), /verify interrupted/);
        entry.migration.up[0].verify = verify;
        await recover(r, 'resume');
        assert.equal((await r.plan()).recovery, null);
        await execute(r, 'down');
        const original = await save(),
            beforeMetadata = await metadata();
        entry.migration.up[0].verify = async (context) => {
            await verify(context);
            throw new Error('P04 verify interrupted');
        };
        await assert.rejects(execute(r), /verify interrupted/);
        await db.command({ collMod: 'accounts', validationAction: 'warn' });
        await assert.rejects(recover(r, 'resume'), /Ambiguous/);
        await recover(r, 'restore');
        assert.deepEqual(await save(), original);
        assert.deepEqual(await metadata(), beforeMetadata);
    });
});
