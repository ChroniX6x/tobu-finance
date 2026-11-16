import { readFile, writeFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const directory = 'C:/Users/hoffm/Documents/DevProjects/tobu-finance-agent-docs';
const prior = JSON.parse(await readFile(new URL('../P00-evidence/source-onboarding.json', import.meta.url), 'utf8'));
const sources = [];
for (const old of prior.sources) {
    const path = `${directory}/${old.name}`;
    const bytes = await readFile(path);
    const metadata = await stat(path);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    sources.push({ path, bytes: bytes.length, modified: metadata.mtime.toISOString(), sha256, unchangedSinceP00: sha256 === old.sha256 });
}
const guide = 'docs/agents/leitfaden-vorlagen.md';
sources.push({ path: guide, sha256: createHash('sha256').update(await readFile(guide)).digest('hex') });
await writeFile(new URL('resume-onboarding.json', import.meta.url), JSON.stringify({ checkedAt: new Date().toISOString(), sources, reading: '01 entire current plan in bounded sections, including reread output gaps; 02 canonical calendar/H08/H09/17–19; 03 EIT03–08/32 and22–24; 04 original IT02/22/40 and roles; 05 layout/source priority; repository AGENTS, token plan, development, contracts, open issues, roles, migration handover/authoring/structural operations. Template images located/hashed; template UI not changed in P02.' }, null, 2) + '\n');
console.log(sources.map(s => `${s.path}: ${s.unchangedSinceP00 ?? 'guide'}`).join('\n'));
