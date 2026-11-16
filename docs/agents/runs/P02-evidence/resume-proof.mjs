import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
const directory = new URL('./', import.meta.url);
const read = async (name) => JSON.parse(await readFile(new URL(name, directory), 'utf8'));
const start = await read('resume-source-start.json');
const end = await read('resume-source-end.json');
const quality = await read('quality-resume.json');
assert.equal(start.head, '052fd94cd5519dbc4ae48f89318635a4a34ab9e2');
assert.equal(start.head, end.head);
assert.equal(start.branch, 'feature/recurrences');
assert.equal(start.branch, end.branch);
assert.deepEqual(start.files, end.files, 'Gate sources changed while running');
for (const file of end.files) {
    assert.equal(createHash('sha256').update(await readFile(file.path)).digest('hex'), file.sha256, `Gate source changed after completion: ${file.path}`);
}
assert.equal(quality.commit, start.head);
assert.equal(quality.dirty, true);
assert.equal(quality.full, true);
assert.equal(quality.checks.length, 17);
assert.ok(quality.checks.every(check => check.status === 'passed'));
const official = await readFile('test-results/quality.json');
assert.deepEqual(official, await readFile(new URL('quality-resume.json', directory)));
assert.deepEqual(await readFile(new URL('quality.json', directory)), await readFile(new URL('resume-quality-before.json', directory)), 'Original user-provided historical result changed');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', windowsHide: true }).trim();
assert.equal(git('rev-parse', 'HEAD'), start.head);
const report = {
    recordedAt: new Date().toISOString(), head: start.head, branch: start.branch,
    dirty: true, sourceFiles: start.files.length, sourceHashChanges: 0, currentSourceHashesRechecked: true,
    officialQualitySha256: createHash('sha256').update(official).digest('hex'),
    officialChecks: quality.checks, started: quality.started, finished: quality.finished,
    historicalUserQualityPreserved: true, currentStatus: git('status', '--porcelain=v1'),
    cumulativeP02Paths: git('diff', '--name-only', '65dd4f3', '--', 'apps', 'packages', 'scripts'),
    continuationPaths: git('diff', '--name-only'),
    scope: 'Local dirty-tree P02 acceptance only. No commit, remote CI, merge, production migration, deployment or P03 approval.'
};
await writeFile(new URL('resume-final-proof.json', directory), JSON.stringify(report, null, 2) + '\n');
console.log(`17/17 official groups passed; ${report.sourceFiles} source files unchanged; historical user report preserved; HEAD unchanged.`);
