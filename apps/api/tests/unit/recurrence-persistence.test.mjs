import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Types } from 'mongoose';
import Root from '../../dist/src/models/RecurrenceRoot.js';
import Revision from '../../dist/src/models/RecurrenceRevision.js';
import Occurrence from '../../dist/src/models/RecurrenceOccurrence.js';
import Transaction from '../../dist/src/models/Transaction.js';
import { migrations } from '../../dist/src/database/migration-catalog.js';

const id = () => new Types.ObjectId();
const config = () => ({ title: 'Rent', type: 'expense', expectedAmountMinor: 10001, categoryId: id(), source: 'shared', paidByMemberId: null, startMonth: '2024-01', intervalMonths: 1, dayOfMonth: 31, notes: 'Historical note' });
const revision = () => ({ accountId: id(), recurrenceId: id(), ordinal: 1, config: config(), actorUserId: id(), createdAt: new Date('2024-01-01T00:00:00Z'), discardedAt: null });
const occurrence = () => ({ accountId: id(), recurrenceId: id(), occurrenceKey: '2024-02', sourceRevisionId: id(), resolution: 'skipped', parentTransactionId: null });
const tx = () => ({ accountId: id(), title: 'Rent', type: 'expense', amountMinor: 10001, month: new Date('2024-02-01T00:00:00Z'), parentTransactionId: null });

test('D05 full snapshots validate private/shared, optional day/note and strict money/month/interval boundaries', async () => {
    await new Revision(revision()).validate();
    await new Revision({ ...revision(), config: { ...config(), source: 'private', paidByMemberId: id(), dayOfMonth: null, notes: null } }).validate();
    for (const change of [
        { title: '' },
        { expectedAmountMinor: 0.5 },
        { expectedAmountMinor: Number.MAX_SAFE_INTEGER + 1 },
        { source: 'private', paidByMemberId: null },
        { source: 'shared', paidByMemberId: id() },
        { intervalMonths: 0 },
        { intervalMonths: 601 },
        { startMonth: '2024-13' },
        { startMonth: '0999-12' },
        { dayOfMonth: 32 },
        { dayOfMonth: 1.5 },
        { notes: 'x'.repeat(1001) }
    ])
        await assert.rejects(new Revision({ ...revision(), config: { ...config(), ...change } }).validate());
    for (const change of [{ ordinal: 0 }, { ordinal: 1.5 }, { actorUserId: null }, { config: null }]) await assert.rejects(new Revision({ ...revision(), ...change }).validate());
    assert.throws(() => new Revision({ ...revision(), unknown: true }), /strict/i);
});

test('D05 root counters and sparse state/parent matrix are separate from financial months', async () => {
    const root = { accountId: id(), isActive: true, mutationVersion: 1, nextRevisionOrdinal: 2, currentRevisionId: id() };
    await new Root(root).validate();
    for (const change of [{ mutationVersion: 0 }, { nextRevisionOrdinal: 1 }, { nextRevisionOrdinal: 2.5 }, { currentRevisionId: null }]) await assert.rejects(new Root({ ...root, ...change }).validate());
    for (const resolution of ['generated', 'manualLinked', 'skipped', 'intentionallyReleased']) {
        const hasParent = ['generated', 'manualLinked'].includes(resolution);
        await new Occurrence({ ...occurrence(), resolution, parentTransactionId: hasParent ? id() : null }).validate();
        await assert.rejects(new Occurrence({ ...occurrence(), resolution, parentTransactionId: hasParent ? null : id() }).validate());
    }
    await assert.rejects(new Occurrence({ ...occurrence(), occurrenceKey: '2024-00' }).validate());
});

test('D05 provenance remains absent on legacy writes and cannot belong to a split child', async () => {
    const legacy = new Transaction(tx());
    await legacy.validate();
    assert.equal(Object.hasOwn(legacy.toObject(), 'provenance'), false);
    const schema = Transaction.schema.path('provenance').schema;
    assert.equal(schema.options.versionKey, false);
    for (const path of ['generatedFrom', 'currentAssignment']) assert.equal(schema.path(path).schema.options.versionKey, false);
    const assignment = { recurrenceId: id(), occurrenceKey: '2024-01', sourceRevisionId: id() };
    for (const provenance of [
        { origin: 'manual', generatedFrom: null, currentAssignment: assignment },
        { origin: 'generated', generatedFrom: assignment, currentAssignment: null }
    ]) {
        await new Transaction({ ...tx(), provenance }).validate();
        await assert.rejects(new Transaction({ ...tx(), provenance, parentTransactionId: id() }).validate());
    }
    for (const provenance of [
        { origin: 'manual', generatedFrom: assignment },
        { origin: 'generated', generatedFrom: null }
    ])
        await assert.rejects(new Transaction({ ...tx(), provenance }).validate());
});

test('D05 immutable identity/snapshot fields, distinct mutable markers and matching complete index sets', () => {
    for (const [model, paths] of [
        [Revision, ['accountId', 'recurrenceId', 'ordinal', 'config', 'actorUserId', 'createdAt']],
        [Occurrence, ['accountId', 'recurrenceId', 'occurrenceKey', 'sourceRevisionId']]
    ])
        for (const path of paths) assert.equal(model.schema.path(path).options.immutable, true);
    assert.notEqual(Revision.schema.path('discardedAt').options.immutable, true);
    const provenance = Transaction.schema.path('provenance').schema;
    for (const path of ['origin', 'generatedFrom']) assert.equal(provenance.path(path).options.immutable, true);
    assert.notEqual(provenance.path('currentAssignment').options.immutable, true);
    const migration = migrations.find((entry) => entry.id === '20261118230623431-recurrence-persistence').migration;
    assert.equal(migration.predecessor, '20261116235253618-account-time-zone');
    for (const model of [Root, Revision, Occurrence, Transaction]) {
        const withoutBackground = (index) => Object.fromEntries(Object.entries(index).filter(([key]) => key !== 'background'));
        const declared = model.schema.indexes().map(([key, options]) => withoutBackground({ key, ...options }));
        const persisted = migration.schemaChanges[model.collection.name].indexes.map(withoutBackground);
        const order = (indexes) => indexes.sort((a, b) => JSON.stringify(a.key).localeCompare(JSON.stringify(b.key))).map((index) => ({ ...index, key: Object.entries(index.key) }));
        assert.deepEqual(order(declared), order(persisted));
    }
    for (const model of [Revision, Occurrence, Transaction]) for (const [key] of model.schema.indexes().filter(([, options]) => options.unique)) assert.equal('accountId' in key, false, 'a forged account must not bypass uniqueness');
});

test('D05 supported query middleware rejects nested/container/replacement/pipeline/bulk mutation before any connection', async () => {
    for (const model of [Revision, Transaction]) model.schema.set('bufferCommands', false);
    const key = { _id: id() };
    for (const update of [{ $set: { 'config.expectedAmountMinor': 999 } }, { $unset: { config: 1 } }, { $rename: { other: 'config.notes' } }]) {
        await assert.rejects(Revision.updateOne(key, update), /Immutable/);
        await assert.rejects(Revision.updateMany(key, update), /Immutable/);
        await assert.rejects(Revision.findOneAndUpdate(key, update), /Immutable/);
    }
    for (const update of [{ $set: { 'provenance.generatedFrom.sourceRevisionId': id() } }, { $set: { provenance: { origin: 'manual', generatedFrom: null, currentAssignment: null } } }])
        await assert.rejects(Transaction.updateOne(key, update), /Immutable/);
    await assert.rejects(Revision.updateOne(key, [{ $set: { ordinal: 2 } }]), /pipeline/);
    await assert.rejects(Revision.replaceOne(key, revision()), /Replacement/);
    await assert.rejects(Revision.findOneAndReplace(key, revision()), /Replacement/);
    await assert.rejects(Revision.bulkWrite([{ updateOne: { filter: key, update: { $set: { ordinal: 2 } } } }]), /Bulk/);
    await assert.rejects(Transaction.replaceOne(key, tx()), /Replacement/);
    const originalUpdate = Transaction.collection.updateOne;
    let initialized = false;
    Transaction.collection.updateOne = async (filter, update) => {
        assert.deepEqual(filter.provenance, { $exists: false });
        assert.equal(update.$set.provenance.origin, 'manual');
        initialized = true;
        return { acknowledged: true, matchedCount: 1, modifiedCount: 1 };
    };
    try {
        await Transaction.updateOne({ ...key, provenance: { $exists: false } }, { $set: { provenance: { origin: 'manual', generatedFrom: null, currentAssignment: null } } });
        assert.equal(initialized, true);
    } finally {
        Transaction.collection.updateOne = originalUpdate;
    }
    const persisted = Transaction.hydrate({ ...tx(), _id: id(), provenance: { origin: 'generated', generatedFrom: { recurrenceId: id(), occurrenceKey: '2024-01', sourceRevisionId: id() }, currentAssignment: null } });
    persisted.provenance = { origin: 'manual', generatedFrom: null, currentAssignment: null };
    await assert.rejects(persisted.validate(), /Immutable|immutable/);
    // The strict setter already rejects the attempted replacement. An explicit
    // dirty-container save must still be guarded when validation is skipped.
    persisted.markModified('provenance');
    assert.equal(persisted.isModified('provenance'), true);
    await assert.rejects(persisted.save({ validateBeforeSave: false }), /Immutable|immutable/);
});
