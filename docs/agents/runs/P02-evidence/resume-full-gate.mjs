import { spawnSync, spawn } from 'node:child_process';
import { copyFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname, resolve } from 'node:path';
const evidence = 'docs/agents/runs/P02-evidence';
const snapshot = (phase) => {
    const result = spawnSync(process.execPath, [`${evidence}/source-snapshot.mjs`, phase], { stdio: 'inherit', windowsHide: true });
    if (result.status !== 0) throw new Error(`Source snapshot ${phase} failed`);
};
try {
    await copyFile('test-results/quality.json', `${evidence}/resume-quality-before.json`, constants.COPYFILE_EXCL);
} catch (error) {
    if (error.code !== 'EEXIST') throw error;
}
snapshot('start');
const npmCli = resolve(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
const child = spawn(process.execPath, [npmCli, 'run', 'quality:full'], { stdio: 'inherit', windowsHide: true, env: { ...process.env, TOBU_INTEGRATION_CONCURRENCY: '1' } });
const code = await new Promise((accept, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => accept(code ?? (signal ? 130 : 1)));
});
await copyFile('test-results/quality.json', `${evidence}/quality-resume.json`);
snapshot('end');
console.log(`P02 full gate exit: ${code}`);
process.exitCode = code;
