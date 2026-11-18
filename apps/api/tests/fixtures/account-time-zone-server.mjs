// Test-only atomic snapshot consumer. Not imported by production or shipped in the release.
import express from 'express';
import cookieParser from 'cookie-parser';
import mongoose from 'mongoose';

const uri = new URL(process.env.MONGODB_URI ?? 'invalid:');
if (process.env.NODE_ENV !== 'test' || !['localhost', '127.0.0.1', '[::1]'].includes(uri.hostname) || !uri.pathname.startsWith('/tobu_test_')) throw new Error('Isolated P04 database required');
const { router: authRouter, requireAuth } = await import('../../dist/src/auth/index.js');
const { default: accounts } = await import('../../dist/src/routes/accounts.js');
const { default: Account } = await import('../../dist/src/models/Account.js');
const { resolveAccountContext } = await import('../../dist/src/auth/account-context.js');
const { accountCalendar, claimAccountCalendar } = await import('../../dist/src/services/account-time-zone.js');
const { lockActivityUser } = await import('../../dist/src/services/activity-writer.js');
const { reject, lockMemberRevision, DomainRejection } = await import('../../dist/src/services/activity-route.js');
const { now } = await import('../../dist/src/lib/clock.js');
const { verifyBaseline } = await import('../../dist/src/database/baseline.js');
const { maintenanceCheck } = await import('../../dist/src/database/maintenance.js');
const { default: errorHandler } = await import('../../dist/src/middleware/error.js');
await mongoose.connect(uri.toString(), { autoCreate: false, autoIndex: false, monitorCommands: true, appName: 'tobu-p04-fixture' });
await verifyBaseline();

let armed = null;
let release;
let dropReply = false;
const send = (message) => process.send?.(message);
async function pause(point, accountId, version) {
    if (!armed || armed.point !== point || armed.accountId !== String(accountId)) return;
    armed = null;
    await new Promise((resolve) => {
        release = resolve;
        send({ type: 'paused', point, accountId: String(accountId), version });
    });
}
process.on('message', (message) => {
    if (message.op === 'arm') armed = { point: message.point, accountId: message.accountId };
    if (message.op === 'release') {
        release?.();
        release = undefined;
    }
    if (message.op === 'drop-reply') dropReply = true;
    if (message.op === 'clock') {
        if (Number.isNaN(new Date(message.instant).getTime())) throw new Error('Invalid fixture clock');
        process.env.TOBU_TEST_NOW = message.instant;
    }
    send({ type: 'ack', id: message.id });
});
const originalExec = Account.Query.prototype.exec;
Account.Query.prototype.exec = async function (...args) {
    const value = await originalExec.apply(this, args);
    if (this.op === 'findOne' && this.getOptions().session && !Object.keys(this.projection() ?? {}).length && value) await pause('zone', value._id, value.__v ?? 0);
    return value;
};

const app = express();
app.use(express.json(), cookieParser());
const isMaintenance = maintenanceCheck(async () => !!(await mongoose.connection.db.collection('_tobu_migration_control').findOne({ _id: 'runner' })));
app.use('/api', async (_req, res, next) => {
    if (await isMaintenance()) return res.sendStatus(503);
    next();
});
app.use('/api/auth', authRouter);
app.use('/api', requireAuth);
app.use((req, res, next) => {
    const json = res.json;
    res.json = function (body) {
        if (dropReply && req.path.endsWith('/time-zone') && res.statusCode === 200 && req.get('X-Tobu-Mutation')) {
            dropReply = false;
            send({ type: 'committed-reply-dropped' });
            req.socket.destroy();
            return res;
        }
        return json.call(this, body);
    };
    next();
});
app.use('/api/accounts', accounts);
app.post('/api/p04-calendar-consumer', async (req, res) => {
    const instant = now();
    let attempts = 0;
    const result = await mongoose.connection.transaction(async (session) => {
        attempts++;
        const context = await resolveAccountContext(req, req.body.accountId, session);
        if (!context) reject(404, 'NOT_FOUND');
        const account = await Account.findById(context.account.accountId).session(session);
        if (!account) reject(404, 'NOT_FOUND');
        const snapshot = accountCalendar(account.toObject(), instant);
        await pause('consumer', account._id, snapshot.zone.accountVersion);
        await claimAccountCalendar(account._id, snapshot.zone.accountVersion, session);
        await lockActivityUser(context.actor.userId, session);
        await lockMemberRevision(context.account.memberId, session);
        return snapshot;
    });
    res.json({ snapshot: result, attempts });
});
app.get('/ready', (_req, res) => res.json({ ready: true }));
app.use((error, _req, res, next) => {
    if (error instanceof DomainRejection) return res.status(error.status).json(error.body);
    next(error);
});
app.use(errorHandler);
const server = app.listen(Number(process.env.PORT), '127.0.0.1');
mongoose.connection.getClient().on('commandStarted', (event) => {
    if (['insert', 'update', 'commitTransaction', 'abortTransaction'].includes(event.commandName)) send({ type: 'mongo', command: event.commandName, collection: event.command[event.commandName], transaction: event.command.txnNumber?.toString() });
});
process.on('SIGTERM', () => {
    release?.();
    server.close(() => {
        void mongoose.disconnect().then(() => process.exit(0));
    });
});
