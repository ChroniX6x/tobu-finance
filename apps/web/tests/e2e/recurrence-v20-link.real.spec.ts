import { randomUUID } from 'node:crypto';
import { addMonthsToMonthKey } from '@tobu/contracts/calendar';
import { AccountMasterDataResponseSchema } from '@tobu/contracts/master-data';
import { MutationProofRequiredSchema } from '@tobu/contracts/creation-proof';
import { expect, test } from './helpers/test-fixture';
import {
  createRealAccount,
  getJson,
  postJson,
  registerRealUser,
} from './helpers/real-api';
import type { Page } from '@playwright/test';

test.use({
  storageState: { cookies: [], origins: [] },
  timezoneId: 'Europe/Berlin',
});

async function setup(page: Page) {
  const user = await registerRealUser(page, 'V20 booking owner');
  const { account } = await createRealAccount(page, user, 'V20 electricity');
  const api = `/api/accounts/${account._id}`;
  const route = `/accounts/${account._id}/transactions`;
  const category = await postJson<{ _id: string }>(
    page,
    user,
    '/api/categories',
    { accountId: account._id, name: 'Strom' },
  );
  const master = AccountMasterDataResponseSchema.parse(
    await getJson(page, user, `${api}/master-data`),
  );
  const month = master.account.calendar.currentMonth;
  const created = await postJson<{
    recurrence: { id: string };
    occurrence: { parent: { id: string } };
  }>(page, user, `${api}/recurrences`, {
    config: {
      title: 'Stromabschlag',
      expectedAmountMinor: 8000,
      type: 'expense',
      categoryId: category._id,
      source: 'shared',
      paidByMemberId: null,
      startMonth: month,
      intervalMonths: 1,
      dayOfMonth: 14,
      notes: null,
    },
    currentChoice: 'create',
    commandId: randomUUID(),
  });
  const bookDate = `${addMonthsToMonthKey(month, -2)}-03T00:00:00.000Z`;
  const manual = await postJson<{ _id: string }>(
    page,
    user,
    '/api/transactions',
    {
      accountId: account._id,
      title: 'Abrechnung Energie',
      amountMinor: 9450,
      type: 'expense',
      categoryId: category._id,
      status: 'booked',
      isFromSharedAccount: true,
      bookDate,
    },
  );
  const id = created.recurrence.id;
  const readState = async () => ({
    transactions: await getJson(
      page,
      user,
      `/api/transactions?accountId=${account._id}`,
    ),
    activity: await getJson(page, user, `${api}/activity`),
    history: await getJson(page, user, `${api}/recurrences/${id}/history`),
  });
  return {
    user,
    route,
    month,
    id,
    manual,
    bookDate,
    readState,
    pendingId: created.occurrence.parent.id,
  };
}

test('V20 history confirms an edited duplicate only after explicit consent', async ({
  page,
}, testInfo) => {
  const { user, route, id, manual, bookDate, readState, pendingId } =
    await setup(page);
  const pendingPath = `/api/transactions/${pendingId}`;
  const pendingChange = {
    headers: user.headers,
    data: { amountMinor: 8700 },
  };
  const challenge = await page.request.patch(pendingPath, pendingChange);
  expect(challenge.status(), await challenge.text()).toBe(428);
  const { mutationProof } = MutationProofRequiredSchema.parse(
    await challenge.json(),
  );
  const changed = await page.request.patch(pendingPath, {
    ...pendingChange,
    headers: { ...user.headers, 'X-Tobu-Mutation': mutationProof },
  });
  expect(changed.status(), await changed.text()).toBe(200);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    `${route}/recurrences/${id}/history?view=templates&historyStatus=pending`,
  );
  const open = page.getByRole('link', {
    name: 'Vorhandene Buchung suchen',
    exact: true,
  });
  await expect(open).toBeVisible();
  const before = await readState();
  await open.press('Enter');
  await page.getByLabel('Titel', { exact: true }).fill('Abrechnung Energie');
  await page.getByRole('combobox', { name: 'Kategorie' }).click();
  await page.getByRole('option', { name: 'Strom', exact: true }).click();
  const status = page.getByRole('combobox', { name: 'Buchungsstatus' });
  await status.press('ArrowDown');
  await page.getByRole('option', { name: 'Offen', exact: true }).click();
  await status.press('ArrowDown');
  await page.getByRole('option', { name: 'Gebucht', exact: true }).click();
  await page.getByRole('button', { name: 'Suchen', exact: true }).click();
  await page
    .getByRole('button', { name: 'Auswählen: Abrechnung Energie' })
    .press('Enter');
  const previewButton = page.getByRole('button', { name: 'Zuordnung prüfen' });
  await previewButton.press('Enter');
  const confirm = page.getByRole('region', { name: 'Zuordnung bestätigen' });
  await expect(confirm).toContainText(
    'Manuelle Änderungen gehen verloren: Betrag',
  );
  await expect(confirm).toContainText('87,00 EUR');
  await page.screenshot({
    path: testInfo.outputPath('schritt-8-suche-mobil.png'),
    animations: 'disabled',
    fullPage: true,
  });
  await confirm.getByRole('button', { name: 'Abbrechen' }).press('Enter');
  await expect(confirm).toBeHidden();
  expect(await readState()).toEqual(before);
  await previewButton.press('Enter');
  await confirm
    .getByRole('button', { name: 'Buchung verbindlich zuordnen' })
    .press('Enter');
  await expect(page.getByText('Die Buchung wurde zugeordnet.')).toBeVisible();
  await page
    .getByRole('link', { name: 'Zuordnung im Verlauf ansehen' })
    .click();
  const row = page
    .getByRole('region', { name: 'Vorlagenverlauf' })
    .getByRole('listitem')
    .filter({ hasText: 'Manuell zugeordnet' });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(bookDate.slice(0, 10));
  const after = await readState();
  expect(JSON.stringify(after.history)).toContain(manual._id);
  expect(JSON.stringify(after.transactions)).not.toContain(pendingId);
  expect(JSON.stringify(after.transactions)).toContain(bookDate);
});

test('V20 starts from the manual booking and replays the same command after a lost response', async ({
  page,
}) => {
  const { route, month, manual, readState } = await setup(page);
  await page.goto(`${route}?transactionId=${manual._id}`);
  await page
    .getByRole('link', { name: 'Mit einer Vorlage oder Ausführung verknüpfen' })
    .click();
  await page.getByLabel('Vorlagentitel').fill('Strom');
  const targetMonth = page.getByLabel('Vorkommensmonat');
  await targetMonth.fill(addMonthsToMonthKey(month, 1));
  await page.getByRole('button', { name: 'Vorlagen suchen' }).click();
  await page.getByRole('button', { name: 'Stromabschlag prüfen' }).click();
  await expect(page.getByRole('alert')).toContainText(
    'Dieses Vorkommen steht nicht zur Zuordnung bereit.',
  );
  await targetMonth.fill(month);
  await page.getByRole('button', { name: 'Stromabschlag prüfen' }).click();
  await page.getByRole('button', { name: 'Vorkommen auswählen' }).click();
  const preview = page.getByRole('region', { name: 'Zuordnung bestätigen' });
  await expect(preview).toContainText('Abrechnung Energie');
  const comparison = page.getByRole('region', { name: 'Vergleich' });
  await expect(comparison).toContainText('Gemeinschaftskonto');
  await expect(comparison).toContainText(
    addMonthsToMonthKey(month, -2) + '-03',
  );
  await expect(
    page.getByRole('link', { name: 'Anderes Vorkommen wählen' }),
  ).toBeVisible();
  const requestBodies: unknown[] = [];
  const pattern = '**/occurrences/*/link';
  await page.route(pattern, async (route) => {
    requestBodies.push(route.request().postDataJSON());
    if (requestBodies.length === 1) {
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      await route.abort();
      return;
    }
    await route.fallback();
  });
  await preview
    .getByRole('button', { name: 'Buchung verbindlich zuordnen' })
    .click();
  await page
    .getByRole('button', { name: 'Dieselbe Zuordnung erneut prüfen' })
    .click();
  await expect(page.getByText('Die Buchung wurde zugeordnet.')).toBeVisible();
  expect(requestBodies).toHaveLength(2);
  expect(requestBodies[1]).toEqual(requestBodies[0]);
  const after = await readState();
  expect(
    JSON.stringify(after.activity).match(/"occurrence\.linked"/g),
  ).toHaveLength(1);
});
