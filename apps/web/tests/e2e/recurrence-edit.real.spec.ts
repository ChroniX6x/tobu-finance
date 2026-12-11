import { MongoClient, ObjectId } from 'mongodb';
import { expect, test } from './helpers/test-fixture';
import {
  createRealAccount,
  getJson,
  postJson,
  registerRealUser,
} from './helpers/real-api';

test.use({ storageState: { cookies: [], origins: [] } });

test('V12 real browser: edit confirms pending preservation, saves a revision and reads it back', async ({
  page,
}, testInfo) => {
  const user = await registerRealUser(page, 'V12 edit owner');
  const { account } = await createRealAccount(page, user, 'V12 edit account');
  const category = await postJson<{ _id: string }>(
    page,
    user,
    '/api/categories',
    { accountId: account._id, name: 'V12 edit category' },
  );
  const master = await getJson<{
    account: { calendar: { currentMonth: string } };
  }>(page, user, `/api/accounts/${account._id}/master-data`);
  const occurrenceMonth = master.account.calendar.currentMonth;
  const created = await postJson<{
    recurrence: {
      id: string;
      currentRevision: {
        id: string;
        config: { title: string; expectedAmountMinor: number };
      };
    };
    occurrence: {
      id: string;
      parent: { id: string; title: string; amountMinor: number };
    };
  }>(page, user, `/api/accounts/${account._id}/recurrences`, {
    config: {
      title: 'V12 original rent',
      type: 'expense',
      expectedAmountMinor: 93500,
      categoryId: category._id,
      source: 'shared',
      paidByMemberId: null,
      startMonth: occurrenceMonth,
      intervalMonths: 1,
      dayOfMonth: 1,
      notes: 'Preserve existing booking',
    },
    currentChoice: 'create',
    commandId: crypto.randomUUID(),
  });
  const client = await new MongoClient(
    process.env['TEST_MONGODB_URI']!,
  ).connect();
  try {
    const accountId = new ObjectId(account._id);
    const before = await client
      .db()
      .collection('transactions')
      .findOne({ _id: new ObjectId(created.occurrence.parent.id), accountId });
    await page.goto(
      `/accounts/${account._id}/transactions/recurrences/${created.recurrence.id}`,
    );
    const detailPanel = page.getByRole('complementary', {
      name: 'Vorlagendetails',
    });
    await expect(
      detailPanel.getByRole('heading', { name: 'V12 original rent' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Vorlage bearbeiten' }).click();
    await expect(
      page.getByRole('heading', { name: 'Vorlage bearbeiten' }),
    ).toBeVisible();
    const startMonth = page.getByLabel('Startmonat *');
    const originalStartMonth = await startMonth.inputValue();
    await startMonth.fill('');
    await page.getByLabel('Titel *').fill('Invalid month regression draft');
    await expect(
      page.getByRole('button', { name: 'Änderungen speichern' }),
    ).toBeDisabled();
    await page.getByLabel('Titel *').fill('V12 original rent');
    await startMonth.fill(originalStartMonth);
    await expect(
      page.getByRole('heading', { name: 'Vorlage bearbeiten' }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', {
        name: 'Offene Buchungen, die bestehen bleiben',
      }),
    ).toBeVisible();

    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({
      path: testInfo.outputPath('v26-edit-desktop.png'),
      fullPage: true,
    });
    expect(
      await page
        .locator('.card.fields')
        .first()
        .evaluate(
          (element) =>
            getComputedStyle(element).gridTemplateColumns.split(' ').length,
        ),
    ).toBe(2);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: testInfo.outputPath('v26-edit-existing-mobile.png'),
      fullPage: true,
    });
    expect(
      await page
        .locator('.card.fields')
        .first()
        .evaluate(
          (element) =>
            getComputedStyle(element).gridTemplateColumns.split(' ').length,
        ),
    ).toBe(1);

    await page.getByLabel('Titel *').fill('V12 revised rent');
    await page
      .getByLabel(
        'Ich bestätige, dass diese offenen Buchungen unverändert bleiben.',
      )
      .check();
    const save = page.getByRole('button', { name: 'Änderungen speichern' });
    await expect(save).toBeEnabled();
    const amount = page.getByLabel('Erwarteter Betrag (€) *');
    await amount.fill('-1.00');
    await amount.press('Tab');
    await expect(save).toBeDisabled();
    await amount.fill('936.55');
    await amount.press('Tab');
    await page.getByLabel('Zahlungstag (optional)').fill('');
    await save.click();
    await expect(page).toHaveURL(
      new RegExp(
        `/transactions/recurrences/${created.recurrence.id}(?:\\?view=templates)?$`,
      ),
    );
    await expect(
      page
        .getByRole('complementary', { name: 'Vorlagendetails' })
        .getByRole('heading', { name: 'V12 revised rent' }),
    ).toBeVisible();

    const detail = await getJson<{
      recurrence: {
        mutationVersion: number;
        currentRevision: {
          ordinal: number;
          config: {
            title: string;
            expectedAmountMinor: number;
            dayOfMonth: number | null;
          };
        };
      };
    }>(
      page,
      user,
      `/api/accounts/${account._id}/recurrences/${created.recurrence.id}`,
    );
    expect(detail.recurrence.mutationVersion).toBe(2);
    expect(detail.recurrence.currentRevision.ordinal).toBe(2);
    expect(detail.recurrence.currentRevision.config).toMatchObject({
      title: 'V12 revised rent',
      expectedAmountMinor: 93655,
      dayOfMonth: null,
    });
    const history = await getJson<{
      items: {
        occurrenceKey: string;
        sourceRevisionId: string;
        parent: { title: string; amountMinor: number } | null;
      }[];
    }>(
      page,
      user,
      `/api/accounts/${account._id}/recurrences/${created.recurrence.id}/history?status=pending&fromMonth=${occurrenceMonth}`,
    );
    expect(history.items[0]?.occurrenceKey).toBe(occurrenceMonth);
    expect(history.items[0]?.sourceRevisionId).toBe(
      created.recurrence.currentRevision.id,
    );
    expect(history.items[0]?.parent).toMatchObject({
      title: 'V12 original rent',
      amountMinor: 93500,
    });
    expect(
      await client
        .db()
        .collection('transactions')
        .findOne({
          _id: new ObjectId(created.occurrence.parent.id),
          accountId,
        }),
    ).toEqual(before);
  } finally {
    await client.close();
  }
});
