import { MongoClient, ObjectId } from 'mongodb';
import { expect, test } from './helpers/test-fixture';
import {
  createRealAccount,
  getJson,
  postJson,
  registerRealUser,
} from './helpers/real-api';

test.use({ storageState: { cookies: [], origins: [] } });

test('V11 real browser: detail and virtual preview are read-only and history links preserve list state', async ({
  page,
}) => {
  const user = await registerRealUser(page, 'V11 detail owner');
  const { account } = await createRealAccount(page, user, 'V11 detail account');
  const category = await postJson<{ _id: string }>(
    page,
    user,
    '/api/categories',
    { accountId: account._id, name: 'V11 category' },
  );
  const master = await getJson<{
    account: { calendar: { currentMonth: string } };
  }>(page, user, `/api/accounts/${account._id}/master-data`);
  const currentMonth = master.account.calendar.currentMonth;
  const accountId = new ObjectId(account._id);
  const recurrenceId = new ObjectId();
  const revisionId = new ObjectId();
  const occurrenceId = new ObjectId();
  const at = new Date();
  const uri = new URL(process.env['TEST_MONGODB_URI']!);
  expect(['localhost', '127.0.0.1', '[::1]']).toContain(uri.hostname);
  expect(uri.pathname).toMatch(/^\/tobu_test_[a-f0-9]{32}$/);
  const client = await new MongoClient(uri.toString()).connect();
  try {
    await client.db().collection('recurrence_roots').insertOne({
      _id: recurrenceId,
      accountId,
      isActive: true,
      mutationVersion: 1,
      nextRevisionOrdinal: 2,
      currentRevisionId: revisionId,
      createdAt: at,
      updatedAt: at,
    });
    await client
      .db()
      .collection('recurrence_revisions')
      .insertOne({
        _id: revisionId,
        accountId,
        recurrenceId,
        ordinal: 1,
        config: {
          title: 'V11 preview rent',
          type: 'expense',
          expectedAmountMinor: 95000,
          categoryId: new ObjectId(category._id),
          source: 'shared',
          paidByMemberId: null,
          startMonth: currentMonth,
          intervalMonths: 1,
          dayOfMonth: null,
          notes: 'This note remains on the template',
        },
        actorUserId: new ObjectId(user.userId),
        createdAt: at,
        discardedAt: null,
      });
    await client.db().collection('recurrence_occurrences').insertOne({
      _id: occurrenceId,
      accountId,
      recurrenceId,
      occurrenceKey: currentMonth,
      sourceRevisionId: revisionId,
      resolution: 'skipped',
      parentTransactionId: null,
    });

    const snapshot = async () => ({
      events: await client
        .db()
        .collection('events')
        .countDocuments({ accountId }),
      occurrences: await client
        .db()
        .collection('recurrence_occurrences')
        .countDocuments({ accountId }),
      transactions: await client
        .db()
        .collection('transactions')
        .countDocuments({ accountId }),
    });
    await page.goto(
      `/accounts/${account._id}/transactions?view=templates&preset=all&q=V11+preview`,
    );
    await expect(page.getByLabel('Titel suchen')).toHaveValue('V11 preview');
    await expect(
      page.getByRole('heading', { name: 'V11 preview rent' }),
    ).toBeVisible();
    const before = await snapshot();

    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('.item-menu summary').click();
    await page.getByRole('button', { name: 'Details anzeigen' }).click();
    await expect(page).toHaveURL(
      new RegExp(`/transactions/recurrences/${recurrenceId}`),
    );
    await expect(
      page.getByRole('heading', { name: 'V11 preview rent' }),
    ).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Stammdaten' }),
    ).toContainText('-950,00');
    await expect(
      page.getByText('This note remains on the template'),
    ).toBeVisible();
    await expect(
      page.getByText('Inaktiv – keine automatische Fälligkeit'),
    ).toHaveCount(0);
    await expect(
      page
        .getByRole('region', { name: 'Nächste Termine' })
        .getByText('Ausgesetzt', { exact: true }),
    ).toBeVisible();
    await expect(page.locator('.master-panel')).toBeHidden();

    await page.getByRole('button', { name: 'Alle anzeigen' }).click();
    await expect(page).toHaveURL(
      new RegExp(`/transactions/recurrences/${recurrenceId}/history`),
    );
    await expect(
      page.getByRole('heading', { name: 'Vorlagenverlauf' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Versionen' }).click();
    await expect(page).toHaveURL(
      new RegExp(`/transactions/recurrences/${recurrenceId}/revisions`),
    );
    await expect(page.getByText('Version 1')).toBeVisible();
    await page.getByRole('button', { name: 'Zurück zur Liste' }).click();
    await expect(page).toHaveURL(
      (url) =>
        url.pathname.endsWith('/transactions') &&
        url.searchParams.get('view') === 'templates' &&
        url.searchParams.get('preset') === 'all' &&
        url.searchParams.get('q') === 'V11 preview',
    );
    await expect(page.getByLabel('Titel suchen')).toHaveValue('V11 preview');
    await expect(
      page.getByRole('heading', { name: 'V11 preview rent' }),
    ).toBeVisible();
    expect(await snapshot()).toEqual(before);
  } finally {
    await client.close();
  }
});
