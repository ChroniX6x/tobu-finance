import { execFileSync, spawn } from 'node:child_process';
import { readFile, writeFile, stat, copyFile, open } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { constants, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import * as prettier from 'prettier';

const evidence = 'docs/agents/runs/P04-evidence';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const npmCli = resolve(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
async function snapshot(phase) {
    const paths = git('ls-files', '--cached', '--others', '--exclude-standard', '--', 'apps', 'packages', 'scripts', 'infra', '.github', 'package.json', 'package-lock.json', '.npmrc', 'tsconfig.json').split(/\r?\n/).filter(Boolean).sort();
    const files = [];
    for (const path of paths) {
        if (!(await stat(path)).isFile()) continue;
        const bytes = await readFile(path);
        files.push({ path, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
    }
    const report = { recordedAt: new Date().toISOString(), branch: git('branch', '--show-current'), head: git('rev-parse', 'HEAD'), status: git('status', '--porcelain=v1'), diff: git('diff', '--stat'), files };
    await writeFile(`${evidence}/source-${phase}.json`, JSON.stringify(report, null, 2) + '\n');
    console.log(`${phase}: ${files.length} source hashes; HEAD ${report.head}; dirty=${Boolean(report.status)}`);
    return report;
}
async function command(name, args, env = {}) {
    const original = name;
    for (let attempt = 2; existsSync(`${evidence}/${name}.log`); attempt++) name = `${original}-${attempt}`;
    const log = await open(`${evidence}/${name}.log`, 'w');
    const started = new Date().toISOString();
    let code;
    try {
        const child = spawn(process.execPath, args, { stdio: ['ignore', log.fd, log.fd], windowsHide: true, env: { ...process.env, ...env } });
        code = await new Promise((accept, reject) => { child.once('error', reject); child.once('exit', (exit, signal) => accept(exit ?? (signal ? 130 : 1))); });
    } finally { await log.close(); }
    await writeFile(`${evidence}/${name}.json`, JSON.stringify({ command: [process.execPath, ...args], started, finished: new Date().toISOString(), code, env, head: git('rev-parse', 'HEAD'), dirty: Boolean(git('status', '--porcelain')) }, null, 2) + '\n');
    console.log(`${name}: exit ${code}`);
    if (code !== 0) throw new Error(`Inspect ${evidence}/${name}.log`);
}
const mode = process.argv[2];
if (mode === 'web-consumers') {
    for (const component of ['budget', 'income', 'contribution-rule']) {
        const path = `apps/web/src/app/accounts/account-management/planning/${component}-editor-sidebar.component.ts`;
        let source = (await readFile(path, 'utf8')).replaceAll('\r\n', '\n');
        const initial = 'protected readonly fromMonthDate = signal<Date>(\n    pickerDateFromMonthKey(currentUtcMonthKey()),\n  );';
        if (!source.includes(initial)) throw new Error(`Unexpected editor source: ${path}`);
        source = source.replace(initial, 'protected readonly fromMonthDate = signal<Date | null>(null);');
        source = source.replace('monthKeyFromPickerDate(this.fromMonthDate()),', "this.fromMonthDate() ? monthKeyFromPickerDate(this.fromMonthDate()!) : '',");
        source = source.replaceAll('currentUtcMonthKey()', 'this.accountCurrentMonth()').replace('  currentUtcMonthKey,\n', '');
        source = source.replace('const currentMonth = this.accountCurrentMonth();', "const currentMonth = this.vm()?.calendar?.currentMonth;\n    if (!currentMonth || !this.fromMonthLabel()) return false;");
        source = source.replace('protected readonly isInvalid = computed(() => {', 'protected readonly isInvalid = computed(() => {\n    if (!this.fromMonthLabel()) return true;');
        const start = '  constructor() {\n    effect(() => {\n      const ed = this.editor();';
        if (!source.includes(start)) throw new Error(`Unexpected editor constructor: ${path}`);
        source = source.replace(start, `  private accountCurrentMonth(): string {\n    const month = this.vm()?.calendar?.currentMonth;\n    if (!month) throw new Error('Kontomonat noch nicht geladen');\n    return month;\n  }\n\n${start}\n      if (!this.vm()?.calendar?.currentMonth) return;`);
        await writeFile(path, source);
    }
    console.log('Planning editors use loaded account CURRENT; no browser-month defaults');
} else if (mode === 'inspect-validator') {
    const migration = (await import('../../../../apps/api/dist/src/database/migrations/20261116235253618-account-time-zone.js')).migration;
    const validator = migration.schemaChanges.events.validator;
    const clauses = validator.$and[1].$or[1].$and;
    const entry = clauses[0].$jsonSchema.oneOf.find(value => value.properties.code.enum.includes('account.timezone.changed'));
    const pattern = entry.properties.params.properties.effectiveAtUTC.anyOf[0].pattern;
    console.log('Boundary pattern', pattern, 'matches=', new RegExp(pattern).test('2026-12-01T05:00:00.000Z'));
    for (const clause of clauses.slice(1)) console.log(JSON.stringify(clause));
} else if (mode === 'author') {
    const domain = (await import('../../../../apps/api/dist/src/database/migrations/20261107182346881-domain-writer-revisions.js')).migration;
    const events = (await import('../../../../apps/api/dist/src/database/migrations/20261108172127336-recurrence-activity-primitives.js')).migration;
    const baseline = JSON.parse(await readFile('apps/api/src/database/baseline/2026-10-v1.json', 'utf8'));
    const beforeAccounts = structuredClone(domain.schemaChanges.accounts ?? baseline.find(schema => schema.name === 'accounts'));
    const beforeEvents = structuredClone(events.schemaChanges.events);
    const expandedAccounts = structuredClone(beforeAccounts);
    const zone = { bsonType: 'string', minLength: 1, maxLength: 100, pattern: '^[A-Za-z0-9_+./-]+$' };
    const accountJson = expandedAccounts.validator.$jsonSchema;
    Object.assign(accountJson.properties, { effectiveZone: zone, pendingZone: { anyOf: [zone, { bsonType: 'null' }] }, effectiveAtUTC: { bsonType: ['date', 'null'] } });
    const afterAccounts = structuredClone(expandedAccounts);
    afterAccounts.validator = { $and: [afterAccounts.validator, { $jsonSchema: { required: ['effectiveZone', 'pendingZone', 'effectiveAtUTC'] } }, { $or: [{ pendingZone: null, effectiveAtUTC: null }, { pendingZone: { $type: 'string' }, effectiveAtUTC: { $type: 'date' } }] }] };
    const afterEvents = structuredClone(beforeEvents);
    const oneOf = afterEvents.validator.$and[1].$or[1].$and[0].$jsonSchema.oneOf;
    const entry = structuredClone(oneOf.find(value => value.properties.code.enum.includes('account.settings.updated')));
    entry.properties.code.enum = ['account.timezone.changed'];
    entry.properties.params = { bsonType: 'object', required: ['previousEffectiveZone', 'previousPendingZone', 'selectedZone', 'pendingZone', 'effectiveAtUTC'], additionalProperties: false, properties: { previousEffectiveZone: zone, previousPendingZone: { anyOf: [zone, { bsonType: 'null' }] }, selectedZone: zone, pendingZone: { anyOf: [zone, { bsonType: 'null' }] }, effectiveAtUTC: { anyOf: [{ bsonType: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$' }, { bsonType: 'null' }] } } };
    oneOf.push(entry);
    afterEvents.validator.$and[1].$or[1].$and[2].$or.push({ code: 'account.timezone.changed', $expr: { $eq: [{ $toLower: '$subject.id' }, { $toLower: { $toString: '$accountId' } }] } });
    afterEvents.validator.$and.push({ $or: [{ code: { $ne: 'account.timezone.changed' } }, { 'actor.kind': 'user', 'trigger.kind': 'user_action', $or: [{ 'params.pendingZone': null, 'params.effectiveAtUTC': null }, { 'params.pendingZone': { $type: 'string' }, 'params.effectiveAtUTC': { $type: 'string' } }] }] });
    const definitions = Object.entries({ beforeAccounts, expandedAccounts, afterAccounts, beforeEvents, afterEvents }).map(([name, value]) => `const ${name}: CollectionSchema = ${JSON.stringify(value, null, 2)};`).join('\n');
    const logic = `
const canonical = (value: unknown) => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item);
async function matches(context: StructuralContext, schema: CollectionSchema) {
    const info = await context.info(schema.name);
    if (!info || canonical(info.options?.validator) !== canonical(schema.validator) || (info.options?.validationLevel ?? 'strict') !== 'strict' || (info.options?.validationAction ?? 'error') !== 'error') return false;
    const actual = (await context.indexes(schema.name)).map(index => Object.fromEntries(Object.entries(index).filter(([key]) => key !== 'v')));
    const expected = [{ key: { _id: 1 }, name: '_id_' }, ...schema.indexes.map(index => ({ ...index, name: index.name ?? Object.entries(index.key).map(([key,value]) => key + '_' + value).join('_') }))];
    const order = (values: Record<string, unknown>[]) => values.sort((a,b) => String(a.name).localeCompare(String(b.name))).map(value => ({ ...value, key: Object.entries(value.key as Record<string,unknown>) }));
    return canonical(order(actual)) === canonical(order(expected));
}
async function requireSchema(context: StructuralContext, schema: CollectionSchema) { if (!(await matches(context, schema))) throw new Error('Unexpected P04 schema state'); }
const missing = { effectiveZone: { $exists: false }, pendingZone: { $exists: false }, effectiveAtUTC: { $exists: false } };
const defaults = { effectiveZone: 'Europe/Berlin', pendingZone: null, effectiveAtUTC: null };
function schemaStep(id: string, before: CollectionSchema, after: CollectionSchema) {
    return { id, async inspect(context: StructuralContext) { return await matches(context,before) ? 'before' as const : await matches(context,after) ? 'after' as const : 'ambiguous' as const; }, async apply(context: StructuralContext) { await context.validator(after.name,after.validator); }, async verify(context: StructuralContext) { await requireSchema(context,after); } };
}
const fill = { id: 'fill-account-defaults', async inspect(context: StructuralContext) { const total = await context.count('accounts', {}); const absent = await context.count('accounts', missing); if (!total) return 'after' as const; if (absent === total) return 'before' as const; return await context.count('accounts', { $nor: [defaults] }) === 0 ? 'after' as const : 'ambiguous' as const; }, async apply(context: StructuralContext) { await context.updateMany('accounts', missing, { $set: defaults }); }, async verify(context: StructuralContext) { if (await context.count('accounts', { $nor: [defaults] })) throw new Error('Account default verification failed'); } };
const clear = { id: 'remove-default-fields', async inspect(context: StructuralContext) { const total = await context.count('accounts', {}); const absent = await context.count('accounts', missing); return absent === total ? 'after' as const : await context.count('accounts', { $nor: [defaults] }) === 0 ? 'before' as const : 'ambiguous' as const; }, async apply(context: StructuralContext) { await context.updateMany('accounts', defaults, { $unset: { effectiveZone: '', pendingZone: '', effectiveAtUTC: '' } }); }, async verify(context: StructuralContext) { if (await context.count('accounts', { $nor: [missing] })) throw new Error('Account default removal failed'); } };
export const migration: StructuralMigration = {
    type: 'structural', predecessor: '20261114221747317-member-user-lookup-index', description: 'Add account time-zone planning and one central activity code, preserving finance and historical contracts', namespaces: ['accounts', 'events'], schemaChanges: { accounts: afterAccounts, events: afterEvents },
    async preUp(context) { await requireSchema(context,beforeAccounts); await requireSchema(context,beforeEvents); if (await context.count('accounts', { $nor: [missing] })) throw new Error('Unexpected existing zone fields require read-only audit'); if (await context.count('events', { $nor: [afterEvents.validator] })) throw new Error('Existing events are incompatible'); },
    async preDown(context) { await requireSchema(context,afterAccounts); await requireSchema(context,afterEvents); if (await context.count('events', { code: 'account.timezone.changed' })) throw new Error('Retained zone activity blocks Down'); if (await context.count('accounts', { $nor: [defaults] })) throw new Error('Nondefault or planned zone blocks destructive Down'); },
    up: [schemaStep('expand-account-zone',beforeAccounts,expandedAccounts), fill, schemaStep('require-account-zone',expandedAccounts,afterAccounts), schemaStep('expand-zone-activity',beforeEvents,afterEvents)],
    down: [schemaStep('restore-zone-activity',afterEvents,beforeEvents), schemaStep('loosen-account-zone',afterAccounts,expandedAccounts), clear, schemaStep('restore-account-schema',expandedAccounts,beforeAccounts)],
    async verifyUp(context) { await requireSchema(context,afterAccounts); await requireSchema(context,afterEvents); if (await context.count('accounts', { $nor: [afterAccounts.validator] })) throw new Error('Account validator verification failed'); },
    async verifyDown(context) { await requireSchema(context,beforeAccounts); await requireSchema(context,beforeEvents); if (await context.count('accounts', { $nor: [missing] })) throw new Error('Unexpected retained zone fields'); }
};
`;
    await writeFile('apps/api/src/database/migrations/20261116235253618-account-time-zone.ts', `import type { StructuralMigration, StructuralContext, CollectionSchema } from '../structural-types.js';\n// Frozen predecessor schemas. No runtime schema imports. IANA semantics are also enforced by shared DTO/model policy.\n${definitions}\n${logic}`);
    console.log('Authored immutable P04 schema expansion and inspected default backfill');
} else if (mode === 'format') {
    const paths = [...new Set([...git('diff', '--name-only').split(/\r?\n/), ...git('ls-files', '--others', '--exclude-standard').split(/\r?\n/)])].filter(path => /^(apps|packages|scripts)\//.test(path) && /\.(ts|mjs|cjs|js|html|scss)$/.test(path));
    for (const path of paths) {
        const options = { ...(await prettier.resolveConfig(resolve(path))), filepath: resolve(path) };
        const text = (await readFile(path, 'utf8')).replaceAll('\r\n', '\n');
        await writeFile(path, await prettier.format(await prettier.format(text, options), options));
    }
    console.log(`Formatted ${paths.length} changed source files with per-file options`);
} else if (mode === 'bundle') {
    await command('bundle-generate', [npmCli, 'run', 'contracts:generate']);
    await command('bundle-format', [import.meta.filename, 'format']);
    await command('bundle-manifest', [npmCli, 'run', 'db:migration:manifest']);
    await snapshot('bundle');
    for (const task of ['typecheck', 'test:contracts', 'check:contracts', 'check:workspace', 'format:check', 'lint']) await command(`bundle-${task.replaceAll(':', '-')}`, [npmCli, 'run', task]);
    await command('bundle-build-api', [npmCli, 'run', 'build:api']);
    await command('bundle-policy', ['--test', 'apps/api/tests/unit/account-time-zone.test.mjs']);
} else if (mode === 'bundle-finish') {
    await command('bundle-final-format', [import.meta.filename, 'format']);
    await snapshot('bundle-final');
    for (const task of ['check:contracts', 'check:workspace', 'format:check', 'lint']) await command(`bundle-final-${task.replaceAll(':', '-')}`, [npmCli, 'run', task]);
    await command('bundle-build-api', [npmCli, 'run', 'build:api']);
    await command('bundle-policy', ['--test', 'apps/api/tests/unit/account-time-zone.test.mjs']);
} else if (mode === 'bundle-remaining') {
    await command('bundle-final-format', [import.meta.filename, 'format']);
    await snapshot('bundle-remaining');
    for (const task of ['check:workspace', 'format:check', 'lint']) await command(`bundle-remaining-${task.replaceAll(':', '-')}`, [npmCli, 'run', task]);
    await command('bundle-build-api', [npmCli, 'run', 'build:api']);
    await command('bundle-policy', ['--test', 'apps/api/tests/unit/account-time-zone.test.mjs']);
} else if (mode === 'checks') {
    await command('checks-format', [import.meta.filename, 'format']);
    await snapshot('checks');
    const failed = [];
    for (const task of ['format:check', 'lint', 'build:api']) {
        try { await command(`checks-${task.replaceAll(':', '-')}`, [npmCli, 'run', task]); }
        catch (error) { failed.push(task); console.log(error.message); }
    }
    if (!failed.includes('build:api')) await command('checks-policy', ['--test', 'apps/api/tests/unit/account-time-zone.test.mjs']);
    if (failed.length) throw new Error(`Preparation failures collected: ${failed.join(', ')}`);
} else if (mode === 'corrections') {
    await command('correction-format', [import.meta.filename, 'format']);
    await command('correction-lint', [npmCli, 'run', 'lint']);
    await command('correction-types', [npmCli, 'run', 'typecheck']);
    await command('correction-build', [npmCli, 'run', 'build:api']);
    await snapshot('corrections');
    const { resolveChromeBin } = await import('../../../../scripts/lib/browser.mjs');
    const browser = resolveChromeBin({ env: process.env });
    if (browser.source === 'none') throw new Error('Chrome prerequisite missing');
    const webEnv = browser.source === 'playwright' ? { CHROME_BIN: browser.path } : {};
    const groups = [
        ['correction-api', ['--test', '--test-concurrency=1', 'apps/api/tests/integration/account-time-zone.test.mjs', 'apps/api/tests/integration/account-time-zone-races.test.mjs'], {}],
        ['target-web-unit', [npmCli, 'run', 'test:unit', '--workspace=@tobu/web', '--', '--include=**/account-time-zone*.spec.ts', '--include=**/creation.interceptor.spec.ts'], webEnv],
        ['target-browser-mock', [npmCli, 'run', 'e2e', '--workspace=@tobu/web', '--', 'account-time-zone.spec.ts', 'calendar-flows.spec.ts', 'calendar-month-navigation.spec.ts', 'master-data-access.spec.ts', '--workers=1'], {}],
        ['target-browser-real', ['scripts/test-stack.mjs', 'browser', 'account-time-zone.real.spec.ts', 'calendar-qa.real.spec.ts', 'calendar-wizard.real.spec.ts'], {}]
    ];
    const failed = [];
    for (const [name, args, env] of groups) {
        try { await command(name, args, env); }
        catch (error) { failed.push(name); console.log(error.message); }
    }
    await snapshot('corrections-end');
    if (failed.length) throw new Error(`Independent target results collected; failures: ${failed.join(', ')}`);
} else if (mode === 'cross-zone') {
    await command('cross-zone-format', [import.meta.filename, 'format']);
    await command('cross-zone-lint', [resolve('node_modules/eslint/bin/eslint.js'), 'apps/web/tests/e2e/calendar-cross-zone.spec.ts']);
    await command('cross-zone-types', [resolve('node_modules/typescript/bin/tsc'), '--noEmit', '-p', 'apps/web/tsconfig.e2e.json']);
    await snapshot('cross-zone');
    await command('cross-zone-browser', [npmCli, 'run', 'e2e', '--workspace=@tobu/web', '--', 'calendar-cross-zone.spec.ts', '--grep', 'monthly payment drawer|month navigation uses', '--workers=1']);
} else if (mode === 'drawer') {
    await command('drawer-format', [import.meta.filename, 'format']);
    await command('drawer-lint', [resolve('node_modules/eslint/bin/eslint.js'), 'apps/web/tests/e2e/master-data-access.spec.ts', 'apps/web/tests/e2e/master-data-access.real.spec.ts']);
    await snapshot('drawer');
    await command('drawer-mock', [npmCli, 'run', 'e2e', '--workspace=@tobu/web', '--', 'master-data-access.spec.ts', '--workers=1']);
    await command('drawer-real', ['scripts/test-stack.mjs', 'browser', 'master-data-access.real.spec.ts']);
} else if (mode === 'targets') {
    await command('target-fixture-lint', [resolve('node_modules/eslint/bin/eslint.js'), 'apps/api/tests/integration/account-time-zone-races.test.mjs']);
    const { resolveChromeBin } = await import('../../../../scripts/lib/browser.mjs');
    const browser = resolveChromeBin({ env: process.env });
    if (browser.source === 'none') throw new Error('Chrome prerequisite missing');
    const webEnv = browser.source === 'playwright' ? { CHROME_BIN: browser.path } : {};
    await snapshot('targets');
    await command('target-api', ['--test', '--test-concurrency=1', 'apps/api/tests/integration/account-time-zone.test.mjs', 'apps/api/tests/integration/account-time-zone-races.test.mjs', 'apps/api/tests/integration/account-time-zone-migration.test.mjs']);
    await command('target-web-unit', [npmCli, 'run', 'test:unit', '--workspace=@tobu/web', '--', '--include=**/account-time-zone*.spec.ts', '--include=**/creation.interceptor.spec.ts'], webEnv);
    await command('target-browser-mock', [npmCli, 'run', 'e2e', '--workspace=@tobu/web', '--', 'account-time-zone.spec.ts', 'calendar-flows.spec.ts', 'calendar-month-navigation.spec.ts', 'master-data-access.spec.ts', '--workers=1']);
    await command('target-browser-real', ['scripts/test-stack.mjs', 'browser', 'account-time-zone.real.spec.ts']);
} else if (mode === 'prepare' || mode === 'review') {
    const tasks = ['contracts:generate', 'test:contracts', ...(mode === 'prepare' ? ['check:workspace'] : []), 'format:check', 'lint', 'typecheck', 'check:contracts'];
    for (const task of tasks) await command(`${mode}-${task.replaceAll(':', '-')}`, [npmCli, 'run', task]);
} else if (mode === 'archive-images') {
    const images = ['master-data-member-mobile.png', 'master-data-member.png', 'master-data-owner-mobile.png', 'master-data-owner.png'];
    const archived = [];
    for (const name of images) {
        const original = `docs/agents/runs/P02-evidence/${name}`;
        const current = await readFile(original);
        const historical = execFileSync('git', ['show', `HEAD:${original}`], { windowsHide: true, maxBuffer: 10000000 });
        await writeFile(`${evidence}/regression-${name}`, current);
        await writeFile(original, historical);
        if (!(await readFile(original)).equals(historical)) throw new Error(`Historical image restore failed: ${name}`);
        archived.push({ original, historicalSha256: createHash('sha256').update(historical).digest('hex'), current: `${evidence}/regression-${name}`, currentSha256: createHash('sha256').update(current).digest('hex') });
    }
    await writeFile(`${evidence}/regression-images.json`, JSON.stringify(archived, null, 2) + '\n');
    console.log('Archived four current regression images; restored verified historical P02 bytes');
} else if (mode === 'history') {
    await command('history-format', [import.meta.filename, 'format']);
    await command('history-lint', [npmCli, 'run', 'lint']);
    await command('history-tooling', [npmCli, 'run', 'test:tooling']);
    await snapshot('history');
    await command('history-integration', ['scripts/test-stack.mjs', 'integration', 'month-intervals.test.mjs'], { TOBU_INTEGRATION_CONCURRENCY: '1' });
} else if (mode === 'remaining') {
    await command('remaining-format', [import.meta.filename, 'format']);
    await command('remaining-unit-lint', [resolve('node_modules/eslint/bin/eslint.js'), 'apps/api/tests/unit/baseline.test.mjs']);
    await snapshot('remaining-start');
    await command('remaining-api-unit', [npmCli, 'run', 'test:api']);
    const failed = [];
    for (const task of ['test:web', 'e2e', 'test:replica', 'test:integration', 'e2e:real', 'test:lifecycle', 'package:artifact', 'test:artifact']) {
        if (task === 'test:artifact' && failed.includes('package:artifact')) {
            console.log('Artifact prerequisite failed; final acceptance remains unavailable.');
            failed.push(task);
            continue;
        }
        try { await command(`remaining-${task.replaceAll(':', '-')}`, [npmCli, 'run', task], { TOBU_INTEGRATION_CONCURRENCY: '1' }); }
        catch (error) { failed.push(task); console.log(error.message); }
    }
    await snapshot('remaining-end');
    if (failed.length) throw new Error(`Remaining group results collected; failures: ${failed.join(', ')}`);
} else if (mode === 'gate') {
    try { await copyFile('test-results/quality.json', `${evidence}/quality-before.json`, constants.COPYFILE_EXCL); } catch (error) { if (!['EEXIST', 'ENOENT'].includes(error.code)) throw error; }
    const start = await snapshot('start');
    try { await command('quality-full', [npmCli, 'run', 'quality:full'], { TOBU_INTEGRATION_CONCURRENCY: '1' }); }
    finally {
        await copyFile('test-results/quality.json', `${evidence}/quality.json`);
        const end = await snapshot('end');
        const changed = end.files.filter(file => start.files.find(before => before.path === file.path)?.sha256 !== file.sha256);
        await writeFile(`${evidence}/source-comparison.json`, JSON.stringify({ sameHead: start.head === end.head, changed, removed: start.files.filter(file => !end.files.some(after => after.path === file.path)) }, null, 2) + '\n');
    }
} else throw new Error('Use format, prepare, review, archive-images or gate');
