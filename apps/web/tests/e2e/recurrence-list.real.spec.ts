import { MongoClient, ObjectId } from 'mongodb';
import { AccountMasterDataResponseSchema } from '@tobu/contracts/master-data';
import {
  addMonthsToMonthKey,
  monthKeyToAnchor,
} from '@tobu/contracts/calendar';
import { test, expect } from './helpers/test-fixture';
import {
  createRealAccount,
  getJson,
  postJson,
  registerRealUser,
} from './helpers/real-api';

test.use({ storageState: { cookies: [], origins: [] } });

test('V10 real browser: account-scoped list, filters, read-only refresh, and return navigation', async ({
  page,
}) => {
  const user = await registerRealUser(page, 'V10 list owner');
  const { account } = await createRealAccount(page, user, 'V10 list account');
  const category = await postJson<{ _id: string }>(
    page,
    user,
    '/api/categories',
    {
      accountId: account._id,
      name: 'V10 category',
    },
  );
  const master = AccountMasterDataResponseSchema.parse(
    await getJson(page, user, `/api/accounts/${account._id}/master-data`),
  );
  const now = new Date();
  const currentMonth = master.account.calendar.currentMonth;
  const uri = new URL(process.env['TEST_MONGODB_URI']!);
  expect(['localhost', '127.0.0.1', '[::1]']).toContain(uri.hostname);
  expect(uri.pathname).toMatch(/^\/tobu_test_[a-f0-9]{32}$/);
  const client = await new MongoClient(uri.toString()).connect();
  const rootId = new ObjectId();
  const revisionId = new ObjectId();
  await client
    .db()
    .collection('recurrence_roots')
    .insertOne({
      _id: rootId,
      accountId: new ObjectId(account._id),
      isActive: true,
      mutationVersion: 1,
      nextRevisionOrdinal: 2,
      currentRevisionId: revisionId,
      createdAt: now,
      updatedAt: now,
    });
  await client
    .db()
    .collection('recurrence_revisions')
    .insertOne({
      _id: revisionId,
      accountId: new ObjectId(account._id),
      recurrenceId: rootId,
      ordinal: 1,
      config: {
        title: 'V10 Miete',
        type: 'expense',
        expectedAmountMinor: 95000,
        categoryId: new ObjectId(category._id),
        source: 'shared',
        paidByMemberId: null,
        startMonth: currentMonth,
        intervalMonths: 1,
        dayOfMonth: null,
        notes: null,
      },
      actorUserId: new ObjectId(user.userId),
      createdAt: now,
      discardedAt: null,
    });

  try {
    const previousMonth = addMonthsToMonthKey(currentMonth, -1);
    const accountId = new ObjectId(account._id);
    const transactionId = new ObjectId();
    const assignment = {
      recurrenceId: rootId,
      occurrenceKey: previousMonth,
      sourceRevisionId: revisionId,
    };
    await client
      .db()
      .collection('transactions')
      .insertOne({
        _id: transactionId,
        accountId,
        title: 'V10 gebuchte Miete',
        notes: null,
        categoryId: new ObjectId(category._id),
        type: 'expense',
        amountMinor: 95000,
        month: monthKeyToAnchor(previousMonth),
        bookDate: new Date(`${previousMonth}-07T00:00:00.000Z`),
        status: 'booked',
        isFromSharedAccount: true,
        paidByMemberId: null,
        parentTransactionId: null,
        recurrenceId: rootId,
        provenance: {
          origin: 'generated',
          generatedFrom: assignment,
          currentAssignment: assignment,
        },
        createdAt: now,
        updatedAt: now,
      });
    await client
      .db()
      .collection('recurrence_occurrences')
      .insertOne({
        ...assignment,
        accountId,
        resolution: 'generated',
        parentTransactionId: transactionId,
      });
    await page.goto(
      `/accounts/${account._id}/transactions?view=templates&preset=all`,
    );
    await expect(
      page.getByRole('heading', { name: 'Buchungsvorlagen' }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'V10 Miete' }),
    ).toBeVisible();
    await expect(page.getByText('1 offene Buchung')).toBeVisible();
    await expect(page.locator('.item-last-execution')).toContainText(
      `07.${previousMonth.slice(5)}.${previousMonth.slice(0, 4)}`,
    );
    await expect(
      page
        .getByRole('tablist')
        .filter({ has: page.getByRole('tab', { name: /Übersicht$/ }) })
        .getByRole('tab'),
    ).toHaveCount(4);
    await expect(
      page
        .getByRole('tablist', { name: 'Buchungen und Vorlagen' })
        .getByRole('tab'),
    ).toHaveCount(2);
    const beforeReadRefresh = {
      events: await client
        .db()
        .collection('events')
        .countDocuments({ accountId: new ObjectId(account._id) }),
      transactions: await client
        .db()
        .collection('transactions')
        .countDocuments({ accountId: new ObjectId(account._id) }),
      occurrences: await client
        .db()
        .collection('recurrence_occurrences')
        .countDocuments({ accountId: new ObjectId(account._id) }),
    };

    await page.getByLabel('Titel suchen').fill('V10 Miete');
    await page.getByRole('button', { name: 'Filter anwenden' }).click();
    await expect(page).toHaveURL(/q=V10+Miete|q=V10%20Miete/);
    await expect(
      page.getByRole('heading', { name: 'V10 Miete' }),
    ).toBeVisible();
    expect({
      events: await client
        .db()
        .collection('events')
        .countDocuments({ accountId: new ObjectId(account._id) }),
      transactions: await client
        .db()
        .collection('transactions')
        .countDocuments({ accountId: new ObjectId(account._id) }),
      occurrences: await client
        .db()
        .collection('recurrence_occurrences')
        .countDocuments({ accountId: new ObjectId(account._id) }),
    }).toEqual(beforeReadRefresh);

    await page.getByRole('button', { name: 'Neue Vorlage' }).first().click();
    await expect(page).toHaveURL(/returnTo=recurrence-list/);
    await page
      .locator('footer')
      .getByRole('button', { name: 'Abbrechen' })
      .click();
    await expect(page).toHaveURL(/transactions\/recurrences(?:\?|$)/);
    await expect(page.getByLabel('Titel suchen')).toHaveValue('V10 Miete');
    await expect(
      page.getByRole('heading', { name: 'V10 Miete' }),
    ).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    const documentWidth = await page.evaluate(
      () => document.documentElement.scrollWidth,
    );
    expect(documentWidth).toBeLessThanOrEqual(390);
  } finally {
    await client.close();
  }
});
