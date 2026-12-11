import { randomUUID } from 'node:crypto';
import { addMonthsToMonthKey } from '@tobu/contracts/calendar';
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

test('V19 compares manual payments with keyboard selection, free search and a write-free return', async ({
  page,
}) => {
  const user = await registerRealUser(page, 'V19 candidate owner');
  const { account, owner } = await createRealAccount(
    page,
    user,
    'V19 candidate account',
  );
  const category = await postJson<{ _id: string }>(
    page,
    user,
    '/api/categories',
    {
      accountId: account._id,
      name: 'Strom',
    },
  );
  const master = AccountMasterDataResponseSchema.parse(
    await getJson(page, user, `/api/accounts/${account._id}/master-data`),
  );
  const month = master.account.calendar.currentMonth;
  const actualMonth = addMonthsToMonthKey(month, -3);
  const createTemplate = (
    accountId: string,
    categoryId: string,
    title: string,
  ) =>
    postJson<{ recurrence: { id: string } }>(
      page,
      user,
      `/api/accounts/${accountId}/recurrences`,
      {
        config: {
          title,
          type: 'expense',
          expectedAmountMinor: 8000,
          categoryId,
          source: 'shared',
          paidByMemberId: null,
          startMonth: month,
          intervalMonths: 1,
          dayOfMonth: 31,
          notes: null,
        },
        currentChoice: 'create',
        commandId: randomUUID(),
      },
    );
  const template = await createTemplate(
    account._id,
    category._id,
    'Stromabschlag',
  );
  const second = await postJson<{ _id: string }>(page, user, '/api/accounts', {
    name: 'V19 Zweitkonto',
  });
  const secondCategory = await postJson<{ _id: string }>(
    page,
    user,
    '/api/categories',
    {
      accountId: second._id,
      name: 'Internet',
    },
  );
  const secondTemplate = await createTemplate(
    second._id,
    secondCategory._id,
    'Internet im Zweitkonto',
  );
  await postJson(page, user, '/api/transactions', {
    accountId: account._id,
    title: 'Stromabschlag',
    status: 'booked',
    type: 'expense',
    categoryId: category._id,
    amountMinor: 8000,
    bookDate: `${month}-03T00:00:00.000Z`,
    isFromSharedAccount: true,
  });
  await postJson(page, user, '/api/transactions', {
    accountId: account._id,
    title: 'Abrechnung Energie',
    status: 'booked',
    type: 'expense',
    amountMinor: 19450,
    bookDate: `${actualMonth}-03T00:00:00.000Z`,
    isFromSharedAccount: false,
    paidByMemberId: owner._id,
  });
  const accountApi = `/api/accounts/${account._id}`;
  const historyApi = `${accountApi}/recurrences/${template.recurrence.id}/history`;
  const history = `/accounts/${account._id}/transactions/recurrences/${template.recurrence.id}/history?view=templates&historyStatus=pending`;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(history);
  const open = page.getByRole('link', {
    name: 'Vorhandene Buchung suchen',
    exact: true,
  });
  await expect(open).toBeVisible();
  const readState = async () => ({
    transactions: await getJson(
      page,
      user,
      `/api/transactions?accountId=${account._id}`,
    ),
    history: await getJson(page, user, historyApi),
    activity: await getJson(page, user, `${accountApi}/activity`),
  });
  const before = await readState();
  await open.press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Vorhandene Buchung suchen' }),
  ).toBeVisible();
  const comparison = page.getByRole('region', { name: 'Vergleich' });
  await expect(comparison).toContainText('Keine Buchung ausgewählt.');
  await expect(comparison).toContainText('Vorhandene offene Buchung');
  await page
    .getByRole('button', { name: 'Auswählen: Stromabschlag' })
    .press('Enter');
  await expect(comparison).toContainText('80,00 EUR');
  await expect(
    page.getByRole('button', { name: 'Auswählen: Stromabschlag' }),
  ).toHaveAttribute('aria-pressed', 'true');

  await page.getByLabel('Titel', { exact: true }).fill('Nicht vorhanden');
  await page.getByRole('button', { name: 'Suchen', exact: true }).click();
  await expect(page.getByRole('status')).toContainText(
    'Keine passenden Buchungen.',
  );
  await page.getByLabel('Titel', { exact: true }).fill('Abrechnung Energie');
  await page
    .getByLabel('Buchungstag', { exact: true })
    .fill(`${actualMonth}-03`);
  await page.getByRole('button', { name: 'Suchen', exact: true }).click();
  const choose = page.getByRole('button', {
    name: 'Auswählen: Abrechnung Energie',
  });
  await expect(choose).toHaveAttribute('aria-pressed', 'false');
  await choose.dblclick();
  await expect(comparison).toContainText('Abrechnung Energie · 194,50 EUR');
  await expect(comparison).toContainText(`Buchungstag ${actualMonth}-03`);
  await expect(comparison).toContainText(
    'Privat · V19 candidate account owner',
  );
  await page.getByRole('link', { name: 'Zurück zum Verlauf' }).click();
  await expect(page).toHaveURL(
    (url) =>
      url.pathname.endsWith('/history') &&
      url.searchParams.get('historyStatus') === 'pending',
  );
  await expect(open).toBeVisible();
  expect(await readState()).toEqual(before);

  await open.click();
  await page.getByRole('button', { name: 'Auswählen: Stromabschlag' }).click();
  await expect(comparison).toContainText('Stromabschlag · 80,00 EUR');
  const isHeldSearch = (url: URL) =>
    url.pathname.startsWith(`${accountApi}/recurrences/`) &&
    url.pathname.endsWith('/link-candidates') &&
    url.searchParams.get('mode') === 'search';
  let releaseSearch!: () => void;
  const release = new Promise<void>((resolve) => {
    releaseSearch = resolve;
  });
  let signalSearchStarted!: () => void;
  const searchStarted = new Promise<void>((resolve) => {
    signalSearchStarted = resolve;
  });
  await page.route(isHeldSearch, async (route) => {
    signalSearchStarted();
    await release;
    await route.abort().catch(() => undefined);
  });
  try {
    await page.getByLabel('Titel', { exact: true }).fill('Stromabschlag');
    await page.getByRole('button', { name: 'Suchen', exact: true }).click();
    await searchStarted;
    await expect(page.getByRole('status')).toContainText(
      'Buchungen werden geladen',
    );
    const switchedUrl = new URL(page.url()).pathname
      .replace(account._id, second._id)
      .replace(template.recurrence.id, secondTemplate.recurrence.id);
    await Promise.all([
      page.waitForEvent('requestfailed', {
        predicate: (request) => isHeldSearch(new URL(request.url())),
      }),
      page.evaluate((url) => {
        window.history.pushState({}, '', url);
        window.dispatchEvent(
          new PopStateEvent('popstate', { state: window.history.state }),
        );
      }, switchedUrl),
    ]);
    await expect(comparison).toContainText('Internet im Zweitkonto');
    await expect(comparison).toContainText('Keine Buchung ausgewählt.');
    await expect(comparison).not.toContainText('Stromabschlag');
    await expect(page.getByLabel('Titel', { exact: true })).toHaveValue('');
  } finally {
    releaseSearch();
  }
});
