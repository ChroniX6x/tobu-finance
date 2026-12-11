import { randomUUID } from 'node:crypto';
import { MongoClient, ObjectId } from 'mongodb';
import {
  addMonthsToMonthKey,
  monthKeyToAnchor,
} from '@tobu/contracts/calendar';
import { MutationProofRequiredSchema } from '@tobu/contracts/creation-proof';
import { AccountMasterDataResponseSchema } from '@tobu/contracts/master-data';
import { RecurrenceMutationResultSchema } from '@tobu/contracts/recurrences';
import { expect, test, type Page } from './helpers/test-fixture';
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

async function preparePendingBookings(page: Page) {
  const user = await registerRealUser(page, 'V25 owner');
  const { account } = await createRealAccount(page, user, 'V25 Konto');
  const route = `/accounts/${account._id}`;
  const base = `/api${route}`;
  const category = await postJson<{ _id: string }>(
    page,
    user,
    '/api/categories',
    { accountId: account._id, name: 'V25 Miete Kategorie' },
  );
  const current = AccountMasterDataResponseSchema.parse(
    await getJson(page, user, `${base}/master-data`),
  ).account.calendar.currentMonth;
  const firstMonth = addMonthsToMonthKey(current, -2);
  const secondMonth = addMonthsToMonthKey(current, -1);
  const root = RecurrenceMutationResultSchema.parse(
    await postJson(page, user, `${base}/recurrences`, {
      commandId: randomUUID(),
      currentChoice: 'create',
      config: {
        title: 'V25 Miete',
        type: 'expense',
        expectedAmountMinor: 12500,
        categoryId: category._id,
        source: 'shared',
        paidByMemberId: null,
        startMonth: firstMonth,
        intervalMonths: 1,
        notes: null,
        dayOfMonth: 10,
      },
    }),
  );
  const uri = new URL(process.env['TEST_MONGODB_URI']!);
  expect(uri.hostname).toBe('127.0.0.1');
  expect(uri.pathname).toMatch(/^\/tobu_test_[a-f0-9]{32}$/);
  const parent = root.occurrence?.parent;
  if (!parent) throw new Error('Pending fixture fehlt');
  const accountId = new ObjectId(account._id);
  const recurrenceId = new ObjectId(root.recurrence.id);
  const firstId = new ObjectId();
  const secondId = new ObjectId();
  const client = await new MongoClient(uri.toString()).connect();
  try {
    const txs = client.db().collection('transactions');
    const slots = client.db().collection('recurrence_occurrences');
    const source = await txs.findOne({
      accountId,
      _id: new ObjectId(parent.id),
    });
    const slot = await slots.findOne({
      accountId,
      recurrenceId,
      occurrenceKey: current,
    });
    if (!source || !slot) throw new Error('Current occurrence fixture fehlt');
    for (const [id, occurrenceKey] of [
      [firstId, firstMonth],
      [secondId, secondMonth],
    ] as const) {
      const assignment = {
        recurrenceId,
        sourceRevisionId: new ObjectId(root.recurrence.currentRevision.id),
        occurrenceKey,
      };
      await txs.insertOne({
        ...source,
        _id: id,
        month: monthKeyToAnchor(occurrenceKey),
        provenance: {
          origin: 'generated',
          generatedFrom: assignment,
          currentAssignment: assignment,
        },
      });
      await slots.insertOne({
        ...slot,
        _id: new ObjectId(),
        occurrenceKey,
        parentTransactionId: id,
      });
    }
  } finally {
    await client.close();
  }

  return {
    user,
    accountId: account._id,
    route,
    current,
    firstMonth,
    secondMonth,
    firstId,
    secondId,
  };
}

function pendingAttention(page: Page) {
  return page.getByRole('region', {
    name: 'Offene Vorlagenbuchungen aus früheren Monaten',
  });
}

test('V25 overview groups old bookings and opens saved history', async ({
  page,
}, testInfo) => {
  const { user, accountId, route, current, firstMonth, secondMonth, firstId } =
    await preparePendingBookings(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(route);
  const attention = pendingAttention(page);
  await expect(
    attention.getByRole('heading', { name: 'V25 Miete' }),
  ).toHaveCount(1);
  await expect(attention).toContainText('2 offen');
  await expect(attention).not.toContainText(current);
  await expect(attention.getByRole('link')).toHaveCount(3);
  await page.screenshot({
    path: testInfo.outputPath('v25-overview-desktop.png'),
  });
  await attention
    .getByRole('link', { name: `V25 Miete · ${firstMonth}` })
    .click();
  await expect(page).toHaveURL(new RegExp(`transactionId=${firstId}`));
  await expect(
    page.getByText(`Aus Vorlage „V25 Miete“ für ${firstMonth}`, {
      exact: false,
    }),
  ).toBeVisible();
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' &&
      response.ok() &&
      new URL(response.url()).pathname === `/api/transactions/${firstId}`,
  );
  await page
    .getByLabel('Titel *', { exact: true })
    .fill('V25 bearbeitete Miete (neu)');
  await page.getByRole('button', { name: /Speichern$/ }).click();
  await saved;
  await expect(
    page.getByRole('row').filter({ hasText: 'V25 bearbeitete Miete' }),
  ).toBeVisible();
  const search = new URLSearchParams({ accountId, q: '(neu)' });
  const result = await getJson<{ items: { _id: string }[] }>(
    page,
    user,
    `/api/transactions?${search}`,
  );
  expect(result.items.map(({ _id }) => _id)).toEqual([String(firstId)]);
  await page
    .getByRole('link', { name: 'Vorlagentermin öffnen', exact: true })
    .click();
  const history = page.getByRole('region', { name: 'Vorlagenverlauf' });
  await expect(history.locator('[aria-current=true]')).toContainText(
    firstMonth,
  );
  await expect(history.locator('[aria-current=true]')).not.toContainText(
    secondMonth,
  );
});

test('V25 mobile month opens a booking and restores the normal list', async ({
  page,
}, testInfo) => {
  const { user, route, current, secondMonth, secondId } =
    await preparePendingBookings(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${route}/month?month=${secondMonth}`);
  const bookings = page.getByRole('region', { name: 'Buchungen aus Vorlagen' });
  await expect(
    bookings.getByRole('link', { name: 'V25 Miete', exact: true }),
  ).toHaveAttribute('href', new RegExp(`transactionId=${secondId}`));
  await page.screenshot({ path: testInfo.outputPath('v25-month-mobile.png') });
  await bookings.getByRole('link', { name: 'V25 Miete', exact: true }).click();
  await expect(
    page.getByText(`Aus Vorlage „V25 Miete“ für ${secondMonth}`, {
      exact: false,
    }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Alle Buchungen anzeigen' }).click();
  await expect(page).not.toHaveURL(/transactionId=/);
  await expect(
    page.getByRole('row').filter({ hasText: 'V25 Miete' }),
  ).toHaveCount(3);
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`transactionId=${secondId}`));
  const transactionPath = `/api/transactions/${secondId}`;
  const data = { status: 'booked', bookDate: `${current}-10T00:00:00.000Z` };
  const challenge = await page.request.patch(transactionPath, {
    data,
    headers: user.headers,
  });
  expect(challenge.status(), await challenge.text()).toBe(428);
  const { mutationProof } = MutationProofRequiredSchema.parse(
    await challenge.json(),
  );
  const booked = await page.request.patch(transactionPath, {
    data,
    headers: { ...user.headers, 'X-Tobu-Mutation': mutationProof },
  });
  expect(booked.status(), await booked.text()).toBe(200);
  await page.getByRole('tab', { name: /Übersicht$/ }).click();
  const attention = pendingAttention(page);
  await expect(attention).toContainText('1 offen');
  await expect(
    attention.getByRole('link', { name: `V25 Miete · ${secondMonth}` }),
  ).toHaveCount(0);

  await page.getByRole('tab', { name: /Buchungen$/ }).click();
  await expect(page).not.toHaveURL(/transactionId=/);
  await expect(
    page.getByRole('row').filter({ hasText: 'V25 Miete' }),
  ).toHaveCount(3);
});

test('V25 opens the authorized revision from its Activity group', async ({
  page,
}) => {
  const user = await registerRealUser(page, 'V25 activity owner');
  const { account } = await createRealAccount(page, user, 'V25 Activity Konto');
  const route = `/accounts/${account._id}`;
  const base = `/api${route}`;
  const category = await postJson<{ _id: string }>(
    page,
    user,
    '/api/categories',
    {
      accountId: account._id,
      name: 'V25 Activity Kategorie',
    },
  );
  const current = AccountMasterDataResponseSchema.parse(
    await getJson(page, user, `${base}/master-data`),
  ).account.calendar.currentMonth;
  const root = RecurrenceMutationResultSchema.parse(
    await postJson(page, user, `${base}/recurrences`, {
      commandId: randomUUID(),
      config: {
        title: 'V25 Activity Vorlage',
        type: 'expense',
        expectedAmountMinor: 12500,
        categoryId: category._id,
        source: 'shared',
        paidByMemberId: null,
        startMonth: addMonthsToMonthKey(current, 1),
        intervalMonths: 1,
        notes: null,
        dayOfMonth: 10,
      },
    }),
  );
  await page.goto(route);
  const preview = page.getByRole('region', { name: 'Letzte Aktivitäten' });
  const previewTarget = preview.getByRole('link', {
    name: 'Vorlagenbezug öffnen',
  });
  await expect(
    preview.getByRole('link', { name: 'Alle Aktivitäten' }),
  ).toHaveAttribute('href', `${route}/activity`);
  await previewTarget.press('Enter');
  await expect(page).toHaveURL(
    new RegExp(`revisionId=${root.recurrence.currentRevision.id}`),
  );
  await expect(
    page.getByRole('heading', { name: 'Konfiguration der Version 1' }),
  ).toBeVisible();
  await page.goto(`${route}/activity?code=recurrence.created`);
  await page
    .locator('summary')
    .filter({ hasText: '1 geladene Ereignisse einer Aktion' })
    .click();
  const activityTarget = page.getByRole('link', {
    name: 'Vorlagenbezug öffnen',
  });
  await expect(activityTarget).toBeVisible();
  await activityTarget.click();
  await expect(page).toHaveURL(
    new RegExp(`revisionId=${root.recurrence.currentRevision.id}`),
  );
  await expect(
    page.getByRole('heading', { name: 'Konfiguration der Version 1' }),
  ).toBeVisible();
});
