import { execFileSync } from 'node:child_process';
import { readFile, writeFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const phase = process.argv[2];
if (!['start', 'end'].includes(phase)) throw new Error('Use start or end');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', windowsHide: true }).trim();
const paths = git('ls-files', '--cached', '--others', '--exclude-standard', '--', 'apps', 'packages', 'scripts', 'infra', '.github', 'package.json', 'package-lock.json', '.npmrc', 'tsconfig.json').split(/\r?\n/).filter(Boolean).sort();
const files = [];
for (const path of paths) {
    if (!(await stat(path)).isFile()) continue;
    const bytes = await readFile(path);
    files.push({ path, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
}
const report = { recordedAt: new Date().toISOString(), branch: git('branch', '--show-current'), head: git('rev-parse', 'HEAD'), status: git('status', '--porcelain=v1'), diff: git('diff', '--stat'), files };
await writeFile(new URL(`resume-source-${phase}.json`, import.meta.url), JSON.stringify(report, null, 2) + '\n');
console.log(`${phase}: ${files.length} source hashes; HEAD ${report.head}; dirty=${Boolean(report.status)}`);
