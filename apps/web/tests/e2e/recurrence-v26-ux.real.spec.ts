import { randomUUID } from 'node:crypto';
import { addMonthsToMonthKey } from '@tobu/contracts/calendar';
import { ActivityPageSchema } from '@tobu/contracts/activity';
import { AccountMasterDataResponseSchema } from '@tobu/contracts/master-data';
import {
  RecurrenceCreateSchema,
  RecurrenceMutationResultSchema,
} from '@tobu/contracts/recurrences';
import { expect, test, type Page } from './helpers/test-fixture';
import {
  createRealAccount,
  getJson,
  postJson,
  registerRealUser,
} from './helpers/real-api';

test.use({ storageState: { cookies: [], origins: [] } });

async function prepareAccount(page: Page) {
  const user = await registerRealUser(page, 'V26 owner');
  const { account } = await createRealAccount(page, user, 'V26 Konto');
  const route = `/accounts/${account._id}`;
  const api = `/api${route}`;
  const category = await postJson<{ _id: string }>(
    page,
    user,
    '/api/categories',
    {
      accountId: account._id,
      name: 'V26 Wohnen',
    },
  );
  const month = AccountMasterDataResponseSchema.parse(
    await getJson(page, user, `${api}/master-data`),
  ).account.calendar.currentMonth;
  return {
    user,
    route,
    api,
    category,
    nextMonth: addMonthsToMonthKey(month, 1),
  };
}

async function prepareTemplate(page: Page) {
  const { user, route, api, category, nextMonth } = await prepareAccount(page);
  const root = RecurrenceMutationResultSchema.parse(
    await postJson(page, user, `${api}/recurrences`, {
      commandId: randomUUID(),
      config: {
        title: 'V26 Monatsmiete',
        type: 'expense',
        expectedAmountMinor: 12500,
        categoryId: category._id,
        source: 'shared',
        paidByMemberId: null,
        startMonth: nextMonth,
        intervalMonths: 1,
        notes: null,
        dayOfMonth: 10,
      },
    }),
  ).recurrence;
  return { root, route };
}

const filters = 'view=templates&q=V26&preset=all&sort=title&direction=desc';

test('V26 mobile edit restores filtered list, selection, scroll and keyboard focus', async ({
  page,
}, testInfo) => {
  const { root, route } = await prepareTemplate(page);
  await page.setViewportSize({ width: 390, height: 720 });
  await page.goto(`${route}/transactions?${filters}`);
  const row = page.getByRole('button', {
    name: 'V26 Monatsmiete',
    exact: true,
  });
  await row.scrollIntoViewIfNeeded();
  const scroll = await page.evaluate(() => window.scrollY);
  expect(scroll).toBeGreaterThan(0);
  await row.press('Enter');
  const detail = page.getByRole('complementary', { name: 'Vorlagendetails' });
  const back = detail.getByRole('button', { name: 'Schließen' });
  await expect(back).toBeFocused();
  await expect(
    page.getByRole('region', { name: 'Vorlagenliste' }),
  ).toBeHidden();
  await detail.getByRole('button', { name: 'Vorlage bearbeiten' }).click();
  await expect(page).toHaveURL(
    new RegExp(`/${root.id}/edit\\?.*direction=desc`),
  );
  const title = page.getByLabel('Titel *');
  await expect(title).toHaveValue('V26 Monatsmiete');
  await page.setViewportSize({ width: 800, height: 900 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(800);
  await page.screenshot({ path: testInfo.outputPath('v26-edit-tablet.png') });
  await page.setViewportSize({ width: 390, height: 720 });
  await title.fill('V26 Neue Monatsmiete');
  await page.screenshot({ path: testInfo.outputPath('v26-edit-mobile.png') });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: 'Änderungen speichern' }).click();
  await expect(
    detail.getByRole('heading', { name: 'V26 Neue Monatsmiete' }),
  ).toBeVisible();
  await back.click();
  await expect(page.getByLabel('Titel suchen')).toHaveValue('V26');
  await expect(
    page.getByRole('combobox', { name: 'Sortieren nach' }),
  ).toContainText('Name');
  await expect(
    page.getByRole('combobox', { name: 'Reihenfolge' }),
  ).toContainText('Absteigend');
  await expect(
    page.getByRole('button', { name: 'V26 Neue Monatsmiete', exact: true }),
  ).toBeFocused();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scroll);
});

test('V26 desktop cancel restores focus and scroll after discarding a draft', async ({
  page,
}) => {
  const { route } = await prepareTemplate(page);
  await page.setViewportSize({ width: 1440, height: 570 });
  await page.goto(`${route}/transactions?${filters}`);
  const row = page.getByRole('button', {
    name: 'V26 Monatsmiete',
    exact: true,
  });
  await row.scrollIntoViewIfNeeded();
  const scroll = await page.evaluate(() => window.scrollY);
  expect(scroll).toBeGreaterThan(0);
  await row.press('Enter');
  await expect(
    page.getByRole('region', { name: 'Vorlagenliste' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Vorlage bearbeiten' }).click();
  await page.getByLabel('Titel *').fill('V26 Ungespeichert');
  const confirmation = page.waitForEvent('dialog');
  const cancelled = page.getByRole('button', { name: 'Abbrechen' }).click();
  const dialog = await confirmation;
  expect(dialog.message()).toContain('Ungespeicherte Änderungen');
  await dialog.accept();
  await cancelled;
  await expect(
    page
      .getByRole('complementary', { name: 'Vorlagendetails' })
      .getByRole('heading', { name: 'V26 Monatsmiete' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Schließen' }).click();
  await expect(row).toBeFocused();
  await expect(
    page.getByRole('combobox', { name: 'Reihenfolge' }),
  ).toContainText('Absteigend');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scroll);
});

test('V26 a lost create response can be retried without a second template or event', async ({
  page,
}) => {
  const { route, api, user, nextMonth } = await prepareAccount(page);
  const commandIds: string[] = [];
  let masterReads = 0;
  page.on('request', (request) => {
    if (
      new URL(request.url()).pathname === `${api}/master-data` &&
      new URL(page.url()).pathname.endsWith('/recurrences/create')
    )
      masterReads += 1;
  });
  await page.route(`**${api}/recurrences`, async (intercepted) => {
    const request = intercepted.request();
    if (request.method() !== 'POST') return intercepted.fallback();
    const response = await intercepted.fetch();
    if (response.ok()) {
      commandIds.push(
        RecurrenceCreateSchema.parse(request.postDataJSON()).commandId,
      );
      if (commandIds.length === 1)
        return intercepted.abort('internetdisconnected');
    }
    return intercepted.fulfill({ response });
  });
  await page.goto(`${route}/transactions?${filters}`);
  await page.getByRole('button', { name: 'Neue Vorlage' }).first().click();
  const title = page.getByLabel('Bezeichnung *');
  await title.fill('V26 Einmalige Vorlage');
  await page.getByRole('combobox', { name: 'Kategorie *' }).click();
  await page.getByRole('option', { name: 'V26 Wohnen' }).click();
  await page.locator('#rec-amount').fill('12.50');
  await page.getByLabel('Startmonat *').fill(nextMonth);
  const save = page.getByRole('button', { name: 'Vorlage anlegen' });
  await save.click();
  await expect(
    page.getByText('Verbindung unterbrochen.', { exact: false }),
  ).toBeVisible();
  await expect(title).toHaveValue('V26 Einmalige Vorlage');
  const readsAfterLoss = masterReads;
  await page.getByRole('button', { name: 'Speicherstatus prüfen' }).click();
  await expect(
    page
      .getByRole('complementary', { name: 'Vorlagendetails' })
      .getByRole('heading', { name: 'V26 Einmalige Vorlage' }),
  ).toBeVisible();
  expect(masterReads).toBe(readsAfterLoss);
  await expect(page).toHaveURL(/q=V26/);
  expect(commandIds).toHaveLength(2);
  expect(commandIds[0]).toBe(commandIds[1]);
  const activity = ActivityPageSchema.parse(
    await getJson(page, user, `${api}/activity?code=recurrence.created`),
  );
  expect(activity.items).toHaveLength(1);
  const outsider = await registerRealUser(page, 'V26 unrelated user');
  const denied = await page.request.get(
    `${api}/activity?code=recurrence.created`,
    {
      headers: outsider.headers,
    },
  );
  expect(denied.status()).toBe(404);
});
