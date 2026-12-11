import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { MutationProofRequiredSchema } from '@tobu/contracts/creation-proof';
import { AccountMasterDataResponseSchema } from '@tobu/contracts/master-data';
import { expect, test } from './helpers/test-fixture';
import {
  createRealAccount,
  getJson,
  postJson,
  registerRealUser,
} from './helpers/real-api';

test.use({
  storageState: { cookies: [], origins: [] },
  timezoneId: 'Europe/Berlin',
});

async function setup(page: Page) {
  const user = await registerRealUser(page, 'V21 booking owner');
  const { account } = await createRealAccount(page, user, 'V21 account');
  const api = `/api/accounts/${account._id}`;
  const view = `/accounts/${account._id}/transactions`;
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
  const create = (title: string) =>
    postJson<{
      recurrence: { id: string };
      occurrence: { parent: { id: string } };
    }>(page, user, `${api}/recurrences`, {
      config: {
        title,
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
  const source = await create('Strom Abschlag');
  const id = source.occurrence.parent.id;
  const patch = async (data: {
    amountMinor: number;
    status?: 'booked';
    bookDate?: string;
  }) => {
    const url = `/api/transactions/${id}`;
    const challenge = await page.request.patch(url, {
      data,
      headers: user.headers,
    });
    expect(challenge.status(), await challenge.text()).toBe(428);
    const { mutationProof } = MutationProofRequiredSchema.parse(
      await challenge.json(),
    );
    const result = await page.request.patch(url, {
      data,
      headers: { ...user.headers, 'X-Tobu-Mutation': mutationProof },
    });
    expect(result.status(), await result.text()).toBe(200);
  };
  await patch({
    status: 'booked',
    amountMinor: 9250,
    bookDate: `${month}-03T00:00:00.000Z`,
  });
  const readState = async () => ({
    transactions: await getJson(
      page,
      user,
      `/api/transactions?accountId=${account._id}`,
    ),
    activity: await getJson(page, user, `${api}/activity`),
    source: await getJson(
      page,
      user,
      `${api}/recurrences/${source.recurrence.id}/history`,
    ),
  });
  return { user, api, view, month, id, source, create, readState, patch };
}

test('V21 changes a booked generated assignment from history and keeps its provenance', async ({
  page,
}, testInfo) => {
  const { user, api, view, source, create, month, id } = await setup(page);
  const target = await create('Strom Korrekturziel');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    `${view}/recurrences/${source.recurrence.id}/history?view=templates`,
  );
  const history = page.getByRole('region', { name: 'Vorlagenverlauf' });
  await history.getByRole('link', { name: 'Zuordnung ändern' }).press('Enter');
  await page
    .getByRole('link', { name: 'Neues Vorkommen wählen' })
    .press('Enter');
  await page.getByLabel('Vorlagentitel').fill('Korrekturziel');
  await page.getByRole('button', { name: 'Vorlagen suchen' }).click();
  await page
    .getByRole('button', { name: 'Strom Korrekturziel prüfen' })
    .click();
  await page.getByRole('button', { name: 'Vorkommen auswählen' }).click();
  const comparison = page.getByRole('region', { name: 'Vergleich' });
  await expect(comparison).toContainText('Strom Korrekturziel');
  await expect(comparison).toContainText('92,50 EUR');
  await expect(comparison).toContainText(`Ursprünglich erzeugt für ${month}`);
  await expect(comparison).toContainText('offene Dublette');
  const confirm = page.getByRole('button', { name: 'Änderung bestätigen' });
  await expect(confirm).toBeDisabled();
  await page.getByRole('radio', { name: 'Ohne Buchung freigeben' }).check();
  await expect(confirm).toBeEnabled();
  await page.screenshot({
    path: testInfo.outputPath('schritt-8-zuordnung-mobil.png'),
    animations: 'disabled',
    fullPage: true,
  });
  await page.setViewportSize({ width: 1440, height: 920 });
  await page.locator('.config-button').click();
  const settings = page.locator('.layout-config-sidebar');
  await settings.getByRole('button', { name: 'Light', exact: true }).click();
  await settings.locator('.p-drawer-close-button').click();
  await expect(settings).toBeHidden();
  await expect(page.locator('html')).not.toHaveClass(/app-dark/);
  await page.screenshot({
    path: testInfo.outputPath('schritt-8-zuordnung-desktop-hell.png'),
    animations: 'disabled',
    fullPage: true,
  });
  await confirm.press('Enter');
  await expect(page.getByText('Die Zuordnung wurde geändert.')).toBeVisible();
  const targetHistory = await getJson(
    page,
    user,
    `${api}/recurrences/${target.recurrence.id}/history`,
  );
  expect(JSON.stringify(targetHistory)).toContain(id);
  expect(JSON.stringify(targetHistory)).toContain(source.recurrence.id);
  const sourceHistory = await getJson(
    page,
    user,
    `${api}/recurrences/${source.recurrence.id}/history`,
  );
  expect(JSON.stringify(sourceHistory)).toContain('intentionallyReleased');
});

test('V21 cancels without writes and requires a fresh confirmation after a conflict', async ({
  page,
}) => {
  const { view, id, readState, patch } = await setup(page);
  await page.goto(`${view}?transactionId=${id}`);
  const open = page.getByRole('link', { name: 'Zuordnung lösen' });
  await expect(open).toBeVisible();
  const row = page.getByRole('row').filter({ hasText: 'Strom Abschlag' });
  const deleteBooking = row.getByRole('button', { name: 'Buchung löschen' });
  await expect(row).toBeVisible();
  await expect(deleteBooking).toHaveCount(0);
  const before = await readState();
  await open.click();
  await expect(page.getByRole('region', { name: 'Vergleich' })).toContainText(
    '92,50 EUR',
  );
  await page.getByRole('link', { name: 'Zurück zur Buchung' }).click();
  await expect(open).toBeVisible();
  expect(await readState()).toEqual(before);
  await open.click();
  await page.getByRole('radio', { name: 'Jetzt Buchung erzeugen' }).check();
  await patch({ amountMinor: 9700 });
  const confirm = page.getByRole('button', { name: 'Lösen bestätigen' });
  await confirm.click();
  await expect(page.getByRole('alert')).toContainText('hat sich geändert');
  await expect(page.getByRole('region', { name: 'Vergleich' })).toContainText(
    '97,00 EUR',
  );
  await expect(confirm).toBeDisabled();
  await page.getByRole('radio', { name: 'Jetzt Buchung erzeugen' }).check();
  await confirm.click();
  await expect(page.getByText('Die Zuordnung wurde gelöst.')).toBeVisible();
  const after = await readState();
  expect(JSON.stringify(after.transactions)).toContain(id);
  expect(
    JSON.stringify(after.activity).match(/"occurrence\.unlinked"/g),
  ).toHaveLength(1);

  await page.goto(`${view}?transactionId=${id}`);
  await expect(deleteBooking).toBeVisible();
  const deleted = page.waitForResponse(
    (response) =>
      response.request().method() === 'DELETE' &&
      Boolean(response.request().headers()['x-tobu-mutation']) &&
      new URL(response.url()).pathname === `/api/transactions/${id}`,
  );
  await deleteBooking.click();
  expect((await deleted).status()).toBe(204);
  await expect(row).toHaveCount(0);
});
