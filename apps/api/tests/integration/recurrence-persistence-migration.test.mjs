import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import mongoose from 'mongoose';
import { MongoClient, ObjectId, BSON } from 'mongodb';
import { temporaryDatabase } from '../../../../scripts/lib/docker.mjs';
import { migrations } from '../../dist/src/database/migration-catalog.js';
import { initializeBaseline } from '../../dist/src/database/baseline.js';
import { MigrationRunner } from '../../dist/src/database/migration-runner.js';
import { ToolsBackup, inventory } from '../../dist/src/database/migration-backup.js';
import { MemoryBackup } from '../fixtures/structural-fixture.mjs';
import Revision from '../../dist/src/models/RecurrenceRevision.js';
import Transaction from '../../dist/src/models/Transaction.js';

test('D05 actual persistence migration, constraints, protected history and structural recovery', { timeout: 900000 }, async (t) => {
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
    url.pathname = `/tobu_test_d05_migration_${randomUUID().replaceAll('-', '')}`;
    const uri = url.toString();
    const client = await new MongoClient(uri).connect();
    const db = client.db();
    const scratch = await mkdtemp(join(tmpdir(), 'tobu-d05-migration-'));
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
    const current = migrations.find((entry) => entry.id === '20261118230623431-recurrence-persistence');
    assert.ok(current);
    const base = migrations.filter((entry) => entry.id < current.id);
    assert.equal(base.at(-1).id, current.migration.predecessor);
    const tools = () => new ToolsBackup(client, db, uri, scratch, 'docker-local');
    const runner = (entry = current, backup = tools()) => new MigrationRunner(client, db, uri, 'test', [...base, entry], { backup });
    const execute = async (r, direction = 'up') => r.run(direction, (await r.plan(direction)).confirmation, true);
    const recover = async (r, action) => {
        const p = await r.plan();
        return r.recover(p.confirmation, p.recovery.runId, true, action);
    };
    const clone = () => ({ ...current, migration: { ...current.migration, up: current.migration.up.map((s) => ({ ...s })), down: current.migration.down.map((s) => ({ ...s })) } });
    const ids = Object.fromEntries(['account', 'root', 'revision', 'parent', 'category', 'user', 'legacy'].map((key) => [key, new ObjectId()]));
    const now = new Date('2026-11-01T00:00:00Z');
    const names = ['accounts', 'events', 'transactions', 'recurrences', 'recurrence_roots', 'recurrence_revisions', 'recurrence_occurrences'];
    const save = async () => {
        const out = {};
        for (const name of names) if (await db.listCollections({ name }).hasNext()) out[name] = (await db.collection(name).find().sort({ _id: 1 }).toArray()).map((row) => BSON.serialize(row).toString('hex'));
        return out;
    };
    const metadata = async () => (await inventory(db)).filter((row) => names.includes(row.name)).map((row) => ({ name: row.name, indexes: row.indexes, options: { validationLevel: 'strict', validationAction: 'error', ...JSON.parse(row.options) } }));
    const reset = async (empty = false) => {
        // The target is uniquely created on this temporary local container; never a development database.
        assert.match(db.databaseName, /^tobu_test_d05_migration_[a-f0-9]+$/);
        await db.dropDatabase();
        await initializeBaseline();
        if (!empty) {
            await db.collection('accounts').insertOne({ _id: ids.account, name: 'Preserved account', currency: 'EUR', members: [] });
            await db.collection('events').insertOne({ accountId: ids.account, date: now, code: 'historical.unknown', params: { preserved: true }, createdByMemberId: null });
            await db
                .collection('recurrences')
                .insertOne({ _id: ids.legacy, accountId: ids.account, title: null, categoryId: null, type: 'expense', amountMinor: 10001, isFromSharedAccount: null, schedule: { freq: 'monthly', dayOfMonth: 28 }, activeFrom: now });
            await db.collection('transactions').insertOne({
                _id: ids.parent,
                accountId: ids.account,
                title: 'Legacy cents',
                type: 'expense',
                amountMinor: 10001,
                month: now,
                bookDate: null,
                status: 'pending',
                isFromSharedAccount: true,
                parentTransactionId: null,
                recurrenceId: ids.legacy
            });
            await db
                .collection('transactions')
                .insertOne({ accountId: ids.account, title: 'Split cents', type: 'expense', amountMinor: 4001, month: now, bookDate: null, status: 'pending', isFromSharedAccount: true, parentTransactionId: ids.parent });
        }
        const r = new MigrationRunner(client, db, uri, 'test', base, { backup: new MemoryBackup(db) });
        while ((await r.plan()).migrations.length) await execute(r);
        if (!empty)
            await db.collection('events').insertOne({
                accountId: ids.account,
                date: now,
                schemaVersion: 1,
                code: 'account.timezone.changed',
                subject: { kind: 'account', id: ids.account.toHexString() },
                actor: { kind: 'user', userId: ids.user.toHexString() },
                trigger: { kind: 'user_action' },
                params: { previousEffectiveZone: 'Europe/Berlin', previousPendingZone: null, selectedZone: 'UTC', pendingZone: 'UTC', effectiveAtUTC: '2026-12-01T00:00:00.000Z' }
            });
    };
    const config = () => ({ title: 'Rent', type: 'expense', expectedAmountMinor: 0, categoryId: ids.category, source: 'shared', paidByMemberId: null, startMonth: '2024-01', intervalMonths: 600, dayOfMonth: 31, notes: 'Preserved snapshot' });
    const root = () => ({ _id: ids.root, accountId: ids.account, isActive: true, mutationVersion: 1, nextRevisionOrdinal: 2, currentRevisionId: ids.revision, createdAt: now, updatedAt: now });
    const revision = () => ({ _id: ids.revision, accountId: ids.account, recurrenceId: ids.root, ordinal: 1, config: config(), actorUserId: ids.user, createdAt: now, discardedAt: null });
    const occurrence = () => ({ _id: new ObjectId(), accountId: ids.account, recurrenceId: ids.root, occurrenceKey: '2026-11', sourceRevisionId: ids.revision, resolution: 'skipped', parentTransactionId: null });
    const assignment = () => ({ recurrenceId: ids.root, occurrenceKey: '2026-11', sourceRevisionId: ids.revision });
    const tx = () => ({
        _id: new ObjectId(),
        accountId: ids.account,
        title: 'Generated cents',
        type: 'expense',
        amountMinor: 10001,
        month: now,
        bookDate: null,
        status: 'pending',
        isFromSharedAccount: true,
        parentTransactionId: null,
        provenance: { origin: 'generated', generatedFrom: assignment(), currentAssignment: assignment() }
    });
    const invalid = async (name, row) => assert.rejects(db.collection(name).insertOne(row), (e) => e.code === 121);

    await t.test('fresh and legacy Up/Down preserve BSON, metadata and later financial edits, repeated Up is empty', async () => {
        let freshTarget;
        for (const empty of [true, false]) {
            await reset(empty);
            const before = await save(),
                beforeMeta = await metadata(),
                r = runner();
            assert.equal((await r.plan()).migrations.length, 1);
            await execute(r);
            assert.deepEqual(
                (await r.plan()).applied,
                [...base, current].map((e) => e.id)
            );
            assert.equal((await r.plan()).migrations.length, 0);
            const target = await metadata();
            if (empty) freshTarget = target;
            else assert.deepEqual(target, freshTarget);
            for (const name of ['accounts', 'events', 'transactions', 'recurrences']) assert.deepEqual((await save())[name], before[name]);
            if (!empty) await db.collection('transactions').updateOne({ _id: ids.parent }, { $set: { amountMinor: 10003 } });
            const later = await save();
            await execute(r, 'down');
            assert.deepEqual(await save(), Object.fromEntries(Object.entries(later).filter(([name]) => !name.startsWith('recurrence_'))));
            assert.deepEqual(await metadata(), beforeMeta);
        }
    });

    await t.test('real validators reject invalid snapshots and state pairs; unique keys defeat races and forged accounts', async () => {
        await reset();
        await execute(runner());
        await db.collection('recurrence_roots').insertOne(root());
        await db.collection('recurrence_revisions').insertOne(revision());
        for (const change of [
            { expectedAmountMinor: 0.5 },
            { source: 'private', paidByMemberId: null },
            { source: 'shared', paidByMemberId: new ObjectId() },
            { startMonth: '0999-12' },
            { intervalMonths: 601 },
            { dayOfMonth: 32 },
            { notes: 'a'.repeat(1001) }
        ])
            await invalid('recurrence_revisions', { ...revision(), _id: new ObjectId(), ordinal: 2, config: { ...config(), ...change } });
        await assert.rejects(db.collection('recurrence_revisions').insertOne({ ...revision(), _id: new ObjectId(), accountId: new ObjectId() }), (e) => e.code === 11000);
        const races = await Promise.allSettled(Array.from({ length: 5 }, () => db.collection('recurrence_occurrences').insertOne(occurrence())));
        assert.equal(races.filter((r) => r.status === 'fulfilled').length, 1);
        assert.ok(races.filter((r) => r.status === 'rejected').every((r) => r.reason.code === 11000));
        await assert.rejects(db.collection('recurrence_occurrences').insertOne({ ...occurrence(), accountId: new ObjectId() }), (e) => e.code === 11000);
        for (const resolution of ['generated', 'manualLinked']) await invalid('recurrence_occurrences', { ...occurrence(), occurrenceKey: '2026-12', resolution });
        for (const resolution of ['skipped', 'intentionallyReleased']) await invalid('recurrence_occurrences', { ...occurrence(), occurrenceKey: '2026-12', resolution, parentTransactionId: ids.parent });
        await db.collection('recurrence_occurrences').insertOne({ ...occurrence(), occurrenceKey: '2026-12', resolution: 'generated', parentTransactionId: ids.parent });
        await assert.rejects(
            db.collection('recurrence_occurrences').insertOne({ ...occurrence(), recurrenceId: new ObjectId(), occurrenceKey: '2027-01', resolution: 'manualLinked', parentTransactionId: ids.parent, accountId: new ObjectId() }),
            (e) => e.code === 11000
        );
        await db.collection('transactions').insertOne(tx());
        await assert.rejects(db.collection('transactions').insertOne({ ...tx(), accountId: new ObjectId() }), (e) => e.code === 11000);
        await invalid('transactions', { ...tx(), parentTransactionId: ids.parent });
        await invalid('transactions', { ...tx(), provenance: { origin: 'manual', generatedFrom: assignment(), currentAssignment: null } });
        await invalid('transactions', { ...tx(), provenance: { origin: 'generated', generatedFrom: null, currentAssignment: null } });
        // Sparse skips/releases can coexist and financial month does not dictate occurrenceKey.
        await db.collection('recurrence_occurrences').insertOne({ ...occurrence(), occurrenceKey: '2027-02', resolution: 'intentionallyReleased' });
        await db.collection('transactions').insertOne({ ...tx(), month: new Date('2027-02-01T00:00:00Z'), provenance: { origin: 'manual', generatedFrom: null, currentAssignment: null } });
    });

    await t.test('Mongoose actual updates preserve immutable snapshots/source while permitting discard and reassignment', async () => {
        await reset();
        await execute(runner());
        await Revision.create(revision());
        for (const update of [{ $set: { config: { ...config(), expectedAmountMinor: 999 } } }, { $set: { 'config.expectedAmountMinor': 999 } }, { $set: { ordinal: 2 } }])
            await assert.rejects(Revision.updateOne({ _id: ids.revision }, update), /Immutable/);
        await assert.rejects(Revision.replaceOne({ _id: ids.revision }, { ...revision(), ordinal: 2 }), /Replacement/);
        await Revision.updateOne({ _id: ids.revision }, { $set: { discardedAt: now } });
        const retained = await db.collection('recurrence_revisions').findOne({ _id: ids.revision });
        assert.equal(retained.config.expectedAmountMinor, 0);
        assert.equal(retained.ordinal, 1);
        assert.deepEqual(retained.discardedAt, now);
        const row = await Transaction.create(tx());
        for (const update of [
            { $set: { 'provenance.origin': 'manual' } },
            { $set: { 'provenance.generatedFrom': null } },
            { $set: { 'provenance.generatedFrom.sourceRevisionId': new ObjectId() } },
            { $set: { provenance: { origin: 'manual', generatedFrom: null, currentAssignment: null } } }
        ])
            await assert.rejects(Transaction.updateOne({ _id: row._id }, update), /Immutable/);
        await assert.rejects(Transaction.replaceOne({ _id: row._id }, tx()), /Replacement/);
        await Transaction.updateOne({ _id: row._id }, { $set: { 'provenance.currentAssignment': null } });
        const financial = await db.collection('transactions').findOne({ _id: row._id });
        assert.equal(financial.provenance.origin, 'generated');
        assert.deepEqual(financial.provenance.generatedFrom, assignment());
        assert.equal(financial.provenance.currentAssignment, null);
        const marker = { ...occurrence(), resolution: 'skipped' };
        await db.collection('recurrence_occurrences').insertOne(marker);
        assert.deepEqual((await db.collection('recurrence_occurrences').findOne({ _id: marker._id })).sourceRevisionId, ids.revision);
    });

    await t.test('Down rejects every retained new collection/provenance before changing data or metadata', async () => {
        for (const [name, row] of [
            ['recurrence_roots', root],
            ['recurrence_revisions', revision],
            ['recurrence_occurrences', occurrence],
            ['transactions', tx]
        ]) {
            await reset();
            const r = runner();
            await execute(r);
            await db.collection(name).insertOne(row());
            const before = await save(),
                beforeMeta = await metadata();
            await assert.rejects(execute(r, 'down'), /blocks Down/);
            assert.deepEqual(await save(), before);
            assert.deepEqual(await metadata(), beforeMeta);
            if ((await r.plan()).recovery) {
                await recover(r, 'restore');
                assert.deepEqual(await save(), before);
            }
        }
    });

    await t.test('actual Tools restoration after failed Up and Down restores BSON and exact schema', async () => {
        for (const direction of ['up', 'down']) {
            await reset();
            if (direction === 'down') await execute(runner());
            const before = await save(),
                beforeMeta = await metadata(),
                entry = clone();
            const apply = entry.migration[direction][0].apply;
            entry.migration[direction][0].apply = async (ctx) => {
                await apply(ctx);
                throw new Error('D05 lost DDL response');
            };
            const r = runner(entry);
            await assert.rejects(execute(r, direction), /lost DDL response/);
            assert.ok((await r.plan()).recovery);
            await recover(r, 'restore');
            assert.deepEqual(await save(), before);
            assert.deepEqual(await metadata(), beforeMeta);
        }
    });

    await t.test('resume remains valid after all Up/Down steps; ambiguous metadata and interrupted restore stay blocked', async () => {
        for (const direction of ['up', 'down']) {
            await reset();
            if (direction === 'down') await execute(runner());
            const entry = clone(),
                last = entry.migration[direction].at(-1),
                verify = last.verify;
            last.verify = async (ctx) => {
                await verify(ctx);
                throw new Error('D05 final step interrupted');
            };
            const r = runner(entry, new MemoryBackup(db));
            await assert.rejects(execute(r, direction), /final step interrupted/);
            last.verify = verify;
            await recover(r, 'resume');
            assert.equal((await r.plan()).recovery, null);
        }
        await reset();
        const before = await save(),
            beforeMeta = await metadata(),
            entry = clone(),
            backup = new MemoryBackup(db);
        const verify = entry.migration.up[0].verify;
        entry.migration.up[0].verify = async (ctx) => {
            await verify(ctx);
            throw new Error('D05 interrupted');
        };
        const r = runner(entry, backup);
        await assert.rejects(execute(r), /D05 interrupted/);
        await db.command({ collMod: 'recurrence_roots', validationAction: 'warn' });
        await assert.rejects(recover(r, 'resume'), /Ambiguous/);
        backup.interruptRestore = true;
        await assert.rejects(recover(r, 'restore'), /restore interrupted/);
        assert.equal((await r.plan()).progress.stage, 'restoring');
        await assert.rejects(recover(r, 'resume'), /restore must finish/);
        await recover(r, 'restore');
        assert.deepEqual(await save(), before);
        assert.deepEqual(await metadata(), beforeMeta);
    });

    await t.test('actual process kill after stopped Tools/DDL resumes original catalog and preserves history', async (caseT) => {
        await reset();
        const before = await save();
        const child = fork(new URL('../fixtures/recurrence-persistence-migration-child.mjs', import.meta.url), [], {
            env: { ...process.env, NODE_ENV: 'test', TEST_MONGODB_URI: uri, TEST_BACKUP_ROOT: scratch },
            windowsHide: true,
            stdio: ['ignore', 'inherit', 'inherit', 'ipc']
        });
        try {
            const [message] = await Promise.race([
                once(child, 'message', { signal: caseT.signal }),
                once(child, 'exit', { signal: caseT.signal }).then(() => {
                    throw new Error('D05 child exited before checkpoint');
                })
            ]);
            assert.equal(message.checkpoint, 'd05-ddl-applied-tools-stopped');
            await assert.rejects(execute(runner()), /maintenance|lock|recovery/i);
        } finally {
            if (child.exitCode === null && child.signalCode === null) {
                const exited = once(child, 'exit');
                child.kill('SIGKILL');
                await exited;
            }
        }
        const r = runner();
        await recover(r, 'resume');
        for (const name of ['accounts', 'events', 'transactions', 'recurrences']) assert.deepEqual((await save())[name], before[name]);
        assert.deepEqual(
            (await r.plan()).applied,
            [...base, current].map((e) => e.id)
        );
    });
});
