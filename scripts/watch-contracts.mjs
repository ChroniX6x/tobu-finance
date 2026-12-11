import { resolve } from 'node:path';
import { apiRequire } from './lib/config.mjs';

const ts = apiRequire('typescript');
const config = process.argv[2];
if (!config || !process.send) throw new Error('The contracts watcher requires a config path and a workspace parent.');
const formatHost = {
    getCanonicalFileName: (file) => file,
    getCurrentDirectory: ts.sys.getCurrentDirectory,
    getNewLine: () => ts.sys.newLine
};
let initialBuild = true;
const print = (diagnostic) => process.stdout.write(ts.formatDiagnostic(diagnostic, formatHost));
const host = ts.createWatchCompilerHost(resolve(config), {}, ts.sys, ts.createEmitAndSemanticDiagnosticsBuilderProgram, print, (diagnostic, _newLine, _options, errorCount) => {
    print(diagnostic);
    // TypeScript supplies an error count for the completed watch cycle, after emitting output.
    if (!initialBuild || errorCount === undefined) return;
    initialBuild = false;
    process.send(errorCount === 0 ? 'startup-ready' : 'startup-failed');
});
const watcher = ts.createWatchProgram(host);
process.on('disconnect', () => watcher.close());
