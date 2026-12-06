import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (p) => readFileSync(resolve(root, p), 'utf8');
const json = (p) => JSON.parse(read(p));
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
function matchesSource(bytes, expected) {
    if (sha256(bytes) === expected) return true;
    // Git may check out UTF-8 text as CRLF on Windows; never normalize binary assets.
    const text = bytes.toString('utf8');
    return !bytes.includes(0) && Buffer.from(text).equals(bytes) && sha256(Buffer.from(text.replaceAll('\r\n', '\n'))) === expected;
}
const manifest = json('docs/migration/evidence/api-import-manifest.json');
const baseline = json('docs/migration/evidence/phase-2-dependency-baseline.json');
// Deliberate, reviewed upgrades of baseline dependencies. Anything not listed here still fails as drift.
const approvedUpgrades = json('docs/migration/evidence/approved-dependency-upgrades.json');
for (const [app, packages] of Object.entries(approvedUpgrades)) {
    for (const [name, upgrade] of Object.entries(packages)) {
        const where = `approved upgrade ${app}/${name}`;
        assert.ok(baseline[app]?.[name], `${where} does not match a baseline dependency`);
        assert.match(upgrade.to, /^\d+\.\d+\.\d+$/, `${where}: "to" must be an exact version`);
        assert.notEqual(upgrade.to, upgrade.from, `${where}: "to" equals "from"`);
        assert.match(upgrade.date, /^\d{4}-\d{2}-\d{2}$/, `${where}: "date" must be YYYY-MM-DD`);
        assert.ok(typeof upgrade.reason === 'string' && upgrade.reason.trim(), `${where}: "reason" is required`);
    }
}
const lock = json('package-lock.json');
assert.equal(lock.lockfileVersion, 3);
assert.equal(json('package.json').private, true);
for (const tool of ['tsx', 'typescript', 'primeclt']) {
    assert.equal(lock.packages[`node_modules/${tool}`]?.dev, true, `${tool} must remain development-only in the dependency graph`);
}
for (const app of ['web', 'api']) {
    const pkg = json(`apps/${app}/package.json`);
    assert.equal(pkg.name, `@tobu/${app}`);
    assert.equal(lock.packages[`node_modules/@tobu/${app}`].link, true);
    assert.equal(lock.packages[`node_modules/@tobu/${app}`].resolved, `apps/${app}`);
    for (const filename of ['package-lock.json', 'yarn.lock', '.git']) {
        assert.equal(existsSync(resolve(root, `apps/${app}/${filename}`)), false, `Nested ${filename}`);
    }
    for (const [name, previous] of Object.entries(baseline[app])) {
        // Phase 5: primeclt is a CLI, not part of the compiled web runtime.
        const group = app === 'web' && name === 'primeclt' ? 'devDependencies' : previous.group;
        const upgrade = approvedUpgrades[app]?.[name];
        if (upgrade) assert.equal(upgrade.from, previous.version, `${app}: approved upgrade of ${name} does not start at the recorded baseline`);
        const version = upgrade?.to ?? previous.version;
        assert.equal(pkg[group][name], version, `${app}: direct dependency drift ${name}`);
        assert.equal(lock.packages[`apps/${app}`][group][name], version);
        if (group !== previous.group) assert.equal(pkg[previous.group][name], undefined, `${app}: development tool in production dependencies`);
        const installed = lock.packages[`apps/${app}/node_modules/${name}`] ?? lock.packages[`node_modules/${name}`];
        assert.equal(installed?.version, version, `${app}: lockfile drift ${name}`);
    }
}
assert.equal(existsSync(resolve(root, 'yarn.lock')), false, 'Remove the one-time Yarn conversion input');
for (const excluded of manifest.excluded) assert.equal(existsSync(resolve(root, `apps/api/${excluded.path}`)), false);
// Phase 3 archives retain original bytes. Reviewed active files implement the new runtime.
const adapted = new Set([
    // V18: approved booking-template verification instructions for Copilot.
    '.github/copilot-instructions.md',
    // P04: map only trusted account calendar policy failures to controlled HTTP responses.
    'src/middleware/error.ts',
    // P04: additive IANA account fields; historical import hashes remain frozen.
    'src/models/Account.ts',
    'package.json',
    'package-lock.json',
    'tsconfig.json',
    'scripts/new-migration.ts',
    'src/new-migration.ts',
    'src/routes/transactions.ts',
    '.env.example',
    'src/auth/config.ts',
    'src/auth/routes.ts',
    // E03: additive event envelope, validated with the shared Activity contract; baseline remains immutable.
    'src/models/Event.ts',
    'src/db.ts',
    'src/server.ts',
    // Active build now checks immutable migration checksums before compiling.
    'scripts/build.mjs',
    'src/routes/month-view.ts',
    'src/routes/planning.ts',
    'tests/integration/api.test.mjs',
    'src/docs/swagger.ts',
    'docs/openapi.yaml',
    'src/routes/member-incomes.ts',
    'src/routes/category-budgets.ts',
    'src/routes/contribution-rules.ts',
    // H03: month semantics (UTC, half-open ranges, central helpers on calendar.ts, testable clock)
    'src/lib/month.ts',
    'src/utils/date.ts',
    'src/routes/accounts.ts',
    'src/routes/accounts-summary.ts',
    'src/routes/account-overview.ts',
    // E02: requireAuth rejects blocked/deleted users per request; refresh of a blocked user revokes its sessions
    'src/auth/middleware.ts',
    'src/auth/routes.ts',
    // H08-FIX-ACL2: account membership on categories and recurrences
    'src/routes/categories.ts',
    'src/routes/recurrences.ts',
    // H08-FIX-ACL: account membership enforced on the calendar routes
    'src/routes/account-balances.ts',
    'src/routes/carryovers.ts',
    'src/routes/master-data.ts',
    'src/routes/members.ts',
    // P02: contribution validation may explicitly return 422; other validateBody callers retain 400.
    'src/middleware/validate.ts',
    // E05: optional trusted member provenance; renderer now delegates to the shared event catalog.
    'src/models/Member.ts',
    // E05 domain CAS revisions are additive; historical snapshots/import hashes stay frozen.
    ...['Transaction', 'Category', 'MemberIncome', 'CategoryBudget', 'ContributionRule', 'CarryOver', 'AccountBalance', 'Recurrence'].map((name) => `src/models/${name}.ts`),
    'src/utils/renderEvent.ts',
    'src/services/insights.ts',
    'src/services/contribution-rule-generator.ts',
    ...['account-balances', 'accounts-summary', 'accounts', 'carryovers', 'categories', 'category-budgets', 'common', 'contribution-rules', 'member-incomes', 'members', 'recurrences', 'transactions'].map((name) => `src/validation/${name}.ts`)
]);
for (const item of manifest.files) {
    if (adapted.has(item.path)) continue;
    const archived = resolve(root, 'docs/database/legacy-migrations', item.path);
    // Prefer an active original when present (the archive has its own new README).
    const active = resolve(root, `apps/api/${item.path}`);
    const source = item.path === 'scripts/ensure-env.ts' ? archived : existsSync(active) ? active : archived;
    const bytes = readFileSync(source);
    assert.ok(matchesSource(bytes, item.sha256), `API import drift: ${item.path}`);
}
const assets = json('docs/migration/evidence/web-assets-manifest.json');
const image = JSON.parse(read('apps/api/src/database/runtime-defaults.json')).mongoImage;
assert.ok(read('infra/compose.yaml').replaceAll('\r\n', '\n').includes(`image: ${image}\n`), 'Development and test MongoDB images must match');
assert.match(image, /^mongo:\d+\.\d+\.\d+$/, 'Pin a concrete MongoDB version');
for (const item of assets.files) {
    const bytes = readFileSync(resolve(root, 'apps/web', item.path));
    assert.ok(matchesSource(bytes, item.sha256), `Web asset drift: ${item.path}`);
}
console.log(`Workspace checks passed: pinned dependencies, API provenance (${manifest.commit}), ${assets.files.length} web assets, no nested locks/repositories or imported user export.`);
