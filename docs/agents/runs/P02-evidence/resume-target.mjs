import { temporaryDatabase } from '../../../../scripts/lib/docker.mjs';
import { run } from '../../../../scripts/lib/processes.mjs';
import { apiRoot } from '../../../../scripts/lib/config.mjs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';

const database = await temporaryDatabase();
const backupRoot = await mkdtemp(join(tmpdir(), 'tobu-p02-resume-'));
try {
    console.log(`P02 resume isolated container: ${database.name}`);
    const env = { ...process.env, NODE_ENV: 'test', TEST_MONGODB_URI: database.uri, TOBU_MIGRATION_BACKUP_DIR: backupRoot, TOBU_MIGRATION_BACKUP_MODE: 'docker-local' };
    delete env.MONGOD_BIN;
    await run(process.execPath, ['--test', '--test-concurrency=1', 'tests/integration/actor-context.test.mjs', 'tests/integration/month-intervals.test.mjs', 'tests/integration/recurrence-activity-migration.test.mjs'], { cwd: apiRoot, env });
} finally {
    await database.stop();
    if (dirname(resolve(backupRoot)) !== resolve(tmpdir())) throw new Error('Unexpected backup path');
    await rm(backupRoot, { recursive: true, force: true });
}
