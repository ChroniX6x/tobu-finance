import { randomUUID } from 'node:crypto';
import { AccountMasterDataResponseSchema } from '@tobu/contracts/master-data';
import { RecurrenceRevisionsSchema } from '@tobu/contracts/recurrence-mvp';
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

async function prepareBooking(page: Page) {
  const user = await registerRealUser(page, 'V18 booking owner');
  const { account } = await createRealAccount(
    page,
    user,
    'V18 booking account',
  );
  const category = await postJson<{ _id: string }>(
    page,
    user,
    '/api/categories',
    {
      accountId: account._id,
      name: 'V18 electricity',
    },
  );
  const master = AccountMasterDataResponseSchema.parse(
    await getJson(page, user, `/api/accounts/${account._id}/master-data`),
  );
  const month = master.account.calendar.currentMonth;
  const title = 'Electricity with an actual amount';
  const base = `/api/accounts/${account._id}/recurrences`;
  const created = await postJson<{
    recurrence: { id: string; mutationVersion: number };
    occurrence: { parent: { id: string } };
  }>(page, user, base, {
    config: {
      title,
      type: 'expense',
      expectedAmountMinor: 8000,
      categoryId: category._id,
      source: 'shared',
      paidByMemberId: null,
      startMonth: month,
      intervalMonths: 1,
      dayOfMonth: null,
      notes: null,
    },
    currentChoice: 'create',
    commandId: randomUUID(),
  });
  const templatePath = `${base}/${created.recurrence.id}`;
  const transactionPath = `/api/transactions/${created.occurrence.parent.id}`;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    `/accounts/${account._id}/transactions?transactionId=${created.occurrence.parent.id}`,
  );
  await expect(
    page.getByText(`Aus Vorlage „${title}“ für ${month}`),
  ).toBeVisible();
  await page.locator('#status').click();
  await page.getByRole('option', { name: 'Gebucht' }).click();
  await page.locator('#amount').fill('92');
  await page.locator('#amount').press('Tab');
  await page.locator('#bookDate').click();
  await page
    .locator(
      '.p-datepicker-day-view td:not(.p-datepicker-other-month) .p-datepicker-day',
    )
    .filter({ hasText: /^3$/ })
    .click();
  const adopt = page.getByRole('checkbox', {
    name: 'Diesen Betrag auch für zukünftige Buchungen verwenden',
  });
  await expect(adopt).not.toBeChecked();
  await adopt.check();
  return {
    user,
    templatePath,
    transactionPath,
    version: created.recurrence.mutationVersion,
    save: page.getByRole('button', { name: /^\W*Speichern$/ }),
  };
}

test('V18 adopts the amount and verifies the same booking after a lost reply', async ({
  page,
}) => {
  const fixture = await prepareBooking(page);
  let dropped = false;
  await page.route(
    (url) => url.pathname === fixture.transactionPath,
    async (route) => {
      const request = route.request();
      if (
        dropped ||
        request.method() !== 'PATCH' ||
        !request.headers()['x-tobu-mutation']
      )
        return route.continue();
      const response = await route.fetch();
      if (!response.ok()) return route.fulfill({ response });
      dropped = true;
      await route.abort('connectionreset');
    },
  );
  await fixture.save.click();
  await expect(page.getByRole('alert')).toContainText('noch nicht bestätigt');
  expect(dropped).toBe(true);
  await page.getByRole('button', { name: 'Speichern erneut prüfen' }).click();
  await expect(
    page.getByText('Buchung gespeichert und Betrag in die Vorlage übernommen.'),
  ).toBeVisible();
  const revisions = RecurrenceRevisionsSchema.parse(
    await getJson(page, fixture.user, `${fixture.templatePath}/revisions`),
  );
  expect(
    revisions.items.map((revision) => revision.config.expectedAmountMinor),
  ).toEqual([9200, 8000]);
  await page.getByRole('link', { name: 'Vorlagenversion ansehen' }).click();
  await expect(
    page.getByRole('region', { name: 'Konfiguration der Version 1' }),
  ).toBeVisible();
});

test('V18 preserves the input and refuses the combined save after a concurrent template edit', async ({
  page,
}) => {
  const fixture = await prepareBooking(page);
  const updated = await page.request.patch(fixture.templatePath, {
    headers: fixture.user.headers,
    data: {
      config: { expectedAmountMinor: 8400 },
      expectedVersion: fixture.version,
      confirmPendingConflicts: true,
      commandId: randomUUID(),
    },
  });
  expect(updated.status()).toBe(200);
  const response = page.waitForResponse(
    (result) =>
      result.request().method() === 'PATCH' &&
      new URL(result.url()).pathname === fixture.transactionPath &&
      result.status() !== 428,
  );
  await fixture.save.click();
  expect((await response).status()).toBe(409);
  await expect(page.getByRole('alert')).toContainText(
    'Buchung oder Vorlage wurde geändert',
  );
  await expect(page.locator('#amount')).toHaveValue(/92/);
  const adopt = page.getByRole('checkbox', {
    name: 'Diesen Betrag auch für zukünftige Buchungen verwenden',
  });
  await expect(adopt).toBeDisabled();
  await expect(fixture.save).toBeDisabled();
  await page.locator('#title').fill('Revised electricity payment');
  await page.getByRole('button', { name: 'Aktuellen Stand laden' }).click();
  await expect(page.getByRole('alert')).toContainText(
    'Aktueller Stand geladen',
  );
  await expect(
    page.getByText('Aktueller Vorlagenbetrag: 84,00 €'),
  ).toBeVisible();
  await expect(page.locator('#amount')).toHaveValue(/92/);
  await expect(page.locator('#title')).toHaveValue(
    'Revised electricity payment',
  );
  await expect(adopt).not.toBeChecked();
  await adopt.check();
  await fixture.save.click();
  await expect(
    page.getByText('Buchung gespeichert und Betrag in die Vorlage übernommen.'),
  ).toBeVisible();
  const revisions = RecurrenceRevisionsSchema.parse(
    await getJson(page, fixture.user, `${fixture.templatePath}/revisions`),
  );
  expect(
    revisions.items.map((revision) => revision.config.expectedAmountMinor),
  ).toEqual([9200, 8400, 8000]);
});
