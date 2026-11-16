import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import * as prettier from 'prettier';

for (const relative of ['apps/api/tests/integration/actor-context.test.mjs', 'apps/api/tests/integration/month-intervals.test.mjs', 'apps/api/tests/integration/recurrence-activity-migration.test.mjs', 'apps/web/tests/e2e/master-data-access.real.spec.ts', 'apps/web/src/app/accounts/account-management/master-data/account-master-section.component.ts', 'apps/web/src/app/accounts/account-management/master-data/member-editor-sidebar.component.ts', 'apps/web/src/app/accounts/account-management/master-data/category-editor-sidebar.component.ts']) {
    const path = resolve(relative);
    let text = (await readFile(path, 'utf8')).replaceAll('\r\n', '\n');
    const options = { ...(await prettier.resolveConfig(path)), filepath: path };
    // A second pass reaches the fixed point for Prettier's call-chain layout.
    text = await prettier.format(await prettier.format(text, options), options);
    await writeFile(path, text);
}
