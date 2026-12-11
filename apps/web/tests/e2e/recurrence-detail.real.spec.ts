import { MongoClient, ObjectId } from 'mongodb';
import { expect, test } from './helpers/test-fixture';
import {
  createRealAccount,
  getJson,
  postJson,
  registerRealUser,
} from './helpers/real-api';

test.use({ storageState: { cookies: [], origins: [] } });

test('V16 real browser: five recent occurrences, full filtered history and parent link', async ({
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
  const historicalRevisionId = new ObjectId();
  const occurrenceId = new ObjectId();
  const parentId = new ObjectId();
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
      nextRevisionOrdinal: 4,
      currentRevisionId: revisionId,
      createdAt: at,
      updatedAt: at,
    });
    const current = {
      _id: revisionId,
      accountId,
      recurrenceId,
      ordinal: 3,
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
    };
    await client
      .db()
      .collection('recurrence_revisions')
      .insertMany([
        current,
        {
          ...current,
          _id: new ObjectId(),
          ordinal: 1,
          config: { ...current.config, expectedAmountMinor: 80000 },
        },
      ]);
    await client.db().collection('recurrence_occurrences').insertOne({
      _id: occurrenceId,
      accountId,
      recurrenceId,
      occurrenceKey: currentMonth,
      sourceRevisionId: revisionId,
      resolution: 'skipped',
      parentTransactionId: null,
    });
    const historicalMonth = '2025-10';
    const assignment = {
      recurrenceId,
      occurrenceKey: historicalMonth,
      sourceRevisionId: historicalRevisionId,
    };
    await client
      .db()
      .collection('recurrence_revisions')
      .insertOne({
        _id: historicalRevisionId,
        accountId,
        recurrenceId,
        ordinal: 2,
        config: {
          title: 'Historical revision',
          type: 'expense',
          expectedAmountMinor: 42123,
          categoryId: new ObjectId(category._id),
          source: 'shared',
          paidByMemberId: null,
          startMonth: '2024-01',
          intervalMonths: 1,
          dayOfMonth: 31,
          notes: null,
        },
        actorUserId: new ObjectId(user.userId),
        createdAt: at,
        discardedAt: at,
      });
    await client
      .db()
      .collection('transactions')
      .insertOne({
        _id: parentId,
        accountId,
        categoryId: new ObjectId(category._id),
        title: 'Manually linked November payment',
        notes: null,
        type: 'expense',
        amountMinor: 45123,
        month: new Date('2025-11-01T00:00:00.000Z'),
        bookDate: new Date('2025-11-03T00:00:00.000Z'),
        status: 'booked',
        isFromSharedAccount: true,
        paidByMemberId: null,
        parentTransactionId: null,
        recurrenceId: null,
        provenance: {
          origin: 'manual',
          generatedFrom: null,
          currentAssignment: assignment,
        },
        createdAt: at,
        updatedAt: at,
      });
    await client
      .db()
      .collection('recurrence_occurrences')
      .insertMany(
        [2024, 2025].flatMap((year) =>
          Array.from({ length: 12 }, (_, index) => {
            const occurrenceKey = `${year}-${String(index + 1).padStart(2, '0')}`;
            const linked = occurrenceKey === historicalMonth;
            return {
              _id: new ObjectId(),
              accountId,
              recurrenceId,
              occurrenceKey,
              sourceRevisionId: historicalRevisionId,
              resolution: linked ? 'manualLinked' : 'skipped',
              parentTransactionId: linked ? parentId : null,
            };
          }),
        ),
      );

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
    await page.getByRole('button', { name: /^Aktionen für / }).click();
    await page.getByRole('menuitem', { name: 'Details anzeigen' }).click();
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

    const recent = page.getByRole('region', { name: 'Letzte Ausführungen' });
    await expect(recent.getByRole('listitem')).toHaveCount(5);
    await expect(
      recent.getByText('Manuell zugeordnet', { exact: false }),
    ).toBeVisible();
    await expect(
      recent.getByText('Ausgesetzt', { exact: true }).first(),
    ).toBeVisible();
    await expect(recent.locator('time[datetime="2025-11"]').last()).toHaveCSS(
      'white-space',
      'nowrap',
    );
    await recent.screenshot({
      path: test.info().outputPath('v16-detail-mobile.png'),
    });

    await page.getByRole('button', { name: 'Alle anzeigen' }).click();
    await expect(page).toHaveURL(
      new RegExp(`/transactions/recurrences/${recurrenceId}/history`),
    );
    await expect(
      page.getByRole('heading', { name: 'Vorlagenverlauf' }),
    ).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });
    const history = page.getByRole('region', { name: 'Vorlagenverlauf' });
    const rows = history.getByRole('listitem');
    const sort = history.getByRole('combobox', { name: 'Sortierung' });
    const status = history.getByRole('combobox', {
      name: 'Status',
      exact: true,
    });
    const source = history.getByRole('combobox', {
      name: 'Quelle',
      exact: true,
    });
    const fromMonth = history.locator('input[name="fromMonth"]');
    const toMonth = history.locator('input[name="toMonth"]');
    const applyFilters = history.getByRole('button', {
      name: 'Filter anwenden',
    });
    await expect(rows).toHaveCount(20);
    await expect(rows.first()).toContainText(currentMonth);
    const pages = page.getByRole('navigation', { name: 'Verlaufsseiten' });
    await pages.getByRole('button', { name: 'Weiter' }).click();
    await expect(rows).toHaveCount(5);
    await expect(rows.last()).toContainText('2024-01');
    await pages.getByRole('button', { name: 'Zurück' }).click();
    await expect(rows).toHaveCount(20);
    await expect(pages.getByRole('button', { name: 'Zurück' })).toBeDisabled();
    await sort.click();
    await page.getByRole('option', { name: 'Älteste zuerst' }).click();
    await applyFilters.click();
    await expect(rows.first()).toContainText('2024-01');
    await status.click();
    await page.getByRole('option', { name: 'Gebucht', exact: true }).click();
    await source.click();
    await page.getByRole('option', { name: 'Manuell zugeordnet' }).click();
    await fromMonth.fill(historicalMonth);
    await toMonth.fill(historicalMonth);
    await applyFilters.click();
    await expect(rows).toHaveCount(1);
    for (const value of [
      'Geplant für: 2025-10',
      'Fällig am: 2025-10-31',
      'Ist-Datum: 2025-11-03',
      'Buchungsmonat: 2025-11',
      'Quellrevision: 2',
      '421,23',
      '451,23',
    ])
      await expect(rows.first()).toContainText(value);
    await page.screenshot({
      path: test.info().outputPath('v16-history-desktop.png'),
    });
    const filteredUrl = page.url();
    const documentTimeOrigin = await page.evaluate(
      () => performance.timeOrigin,
    );
    await rows.getByRole('link', { name: 'Buchung öffnen' }).click();
    await expect(page).toHaveURL(
      (url) => url.searchParams.get('transactionId') === parentId.toHexString(),
    );
    await expect(
      page.getByText('Manually linked November payment', { exact: true }),
    ).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(filteredUrl);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(
      documentTimeOrigin,
    );
    await expect(rows).toHaveCount(1);
    await toMonth.fill('2025-09');
    await applyFilters.click();
    await expect(history.getByRole('alert')).toContainText('Endmonat');
    await fromMonth.fill('2025-09');
    await applyFilters.click();
    await expect(
      page.getByText('Keine passenden Verlaufseinträge.'),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Versionen' }).click();
    await expect(page).toHaveURL(
      new RegExp(`/transactions/recurrences/${recurrenceId}/revisions`),
    );
    const versions = page.getByRole('region', { name: 'Versionshistorie' });
    const selected = versions.getByRole('region', {
      name: 'Konfiguration der Version 3',
    });
    await expect(selected.getByText('Aktuelle Fassung')).toBeVisible();
    await expect(selected.getByText(/Vorher: .*800,00/)).toBeVisible();
    await expect(selected.getByText(/Nachher: .*950,00/)).toBeVisible();
    await selected.screenshot({
      path: test.info().outputPath('v17-revision-comparison.png'),
    });
    await versions
      .getByRole('button', { name: 'Version 2', exact: true })
      .click();
    await expect(page).toHaveURL(
      (url) =>
        url.searchParams.get('revisionId') ===
        historicalRevisionId.toHexString(),
    );
    await expect(
      versions.getByRole('region', { name: 'Konfiguration der Version 2' }),
    ).toContainText('Verworfen am');
    await versions
      .getByRole('button', { name: 'Version 1', exact: true })
      .click();
    await expect(
      versions.getByText('Keine frühere Version zum Vergleichen.'),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Schließen' }).click();
    await expect(page).toHaveURL(
      (url) =>
        url.pathname.endsWith('/transactions/recurrences') &&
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
