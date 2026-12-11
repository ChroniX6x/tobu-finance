import { mkdir, writeFile } from 'node:fs/promises';
import { availableParallelism, totalmem } from 'node:os';
import { performance } from 'node:perf_hooks';
import { resolve } from 'node:path';
import { root } from './lib/config.mjs';
import { capture, run } from './lib/processes.mjs';

if (!process.env.npm_execpath) throw new Error('Use npm run quality or quality:full');
const full = process.argv.includes('--full');
const checks = ['check:workspace', 'format:check', 'lint', 'typecheck', 'check:contracts', 'test:contracts', 'build', 'test:tooling', 'test:api', 'test:web', 'e2e'];
if (full) checks.push('test:replica', 'test:integration', 'e2e:real', 'test:lifecycle', 'package:artifact', 'test:artifact');
const report = {
    commit: await capture('git', ['rev-parse', 'HEAD'], { cwd: root }),
    dirty: Boolean(await capture('git', ['status', '--porcelain'], { cwd: root })),
    node: process.version,
    full,
    started: new Date().toISOString(),
    environment: { platform: process.platform, availableParallelism: availableParallelism(), memoryBytes: totalmem() },
    concurrency: { mockWorkers: process.env.TOBU_PLAYWRIGHT_WORKERS ?? 'playwright-default', realWorkers: 1, integrationFiles: process.env.TOBU_INTEGRATION_CONCURRENCY ?? '1' },
    checks: []
};
try {
    for (const check of checks) {
        console.log(`\nQuality: ${check}`);
        const started = performance.now();
        const result = { command: `npm run ${check}`, status: 'failed', started: new Date().toISOString() };
        report.checks.push(result);
        try {
            await run(process.execPath, [process.env.npm_execpath, 'run', check], { cwd: root });
            result.status = 'passed';
        } finally {
            result.finished = new Date().toISOString();
            result.durationMs = Math.round(performance.now() - started);
        }
    }
    console.log(full ? 'GATE 5 AUTOMATED VERIFICATION PASSED' : 'QUALITY CHECKS PASSED (Docker checks require quality:full)');
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
} finally {
    report.finished = new Date().toISOString();
    await mkdir(resolve(root, 'test-results'), { recursive: true });
    await writeFile(resolve(root, 'test-results/quality.json'), JSON.stringify(report, null, 2) + '\n');
}
