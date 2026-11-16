import { execFileSync, spawn } from 'node:child_process';
import { readFile, writeFile, stat, copyFile, open } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { dirname, resolve } from 'node:path';
import * as prettier from 'prettier';

const evidence = 'docs/agents/runs/P03-evidence';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', windowsHide: true }).trim();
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
if (mode === 'format') {
    const paths = [...new Set([...git('diff', '--name-only').split(/\r?\n/), ...git('ls-files', '--others', '--exclude-standard').split(/\r?\n/)])].filter(path => /^(apps|packages|scripts)\//.test(path) && /\.(ts|mjs|js)$/.test(path));
    for (const path of paths) {
        const options = { ...(await prettier.resolveConfig(resolve(path))), filepath: resolve(path) };
        const text = (await readFile(path, 'utf8')).replaceAll('\r\n', '\n');
        await writeFile(path, await prettier.format(await prettier.format(text, options), options));
    }
    console.log(`Formatted ${paths.length} changed source files with per-file options`);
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
