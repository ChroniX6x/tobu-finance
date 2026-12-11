import { randomUUID } from 'node:crypto';
import { AccountMasterDataResponseSchema } from '@tobu/contracts/master-data';
import { addMonthsToMonthKey } from '@tobu/contracts/calendar';
import { capturedApiJson, expect, test } from './helpers/test-fixture';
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

test('V14 confirms a generated pending through the transaction editor', async ({
  page,
}) => {
  const user = await registerRealUser(page, 'V14 booking owner');
  const { account } = await createRealAccount(
    page,
    user,
    'V14 booking account',
  );
  const category = await postJson<{ _id: string }>(
    page,
    user,
    '/api/categories',
    {
      accountId: account._id,
      name: 'V14 booking category',
    },
  );
  const { account: master } = AccountMasterDataResponseSchema.parse(
    await getJson(page, user, `/api/accounts/${account._id}/master-data`),
  );
  const month = master.calendar.currentMonth;
  const actualMonth = addMonthsToMonthKey(month, 1);
  const title = 'Variable real browser bill';
  const created = await postJson<{
    recurrence: { id: string };
    occurrence: { parent: { id: string } };
  }>(page, user, `/api/accounts/${account._id}/recurrences`, {
    config: {
      title,
      type: 'expense',
      expectedAmountMinor: 0,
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
  const id = created.occurrence.parent.id;
  const history = `/accounts/${account._id}/transactions/recurrences/${created.recurrence.id}/history?view=templates`;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(history);
  await page
    .getByRole('link', { name: 'Offene Buchung bearbeiten' })
    .press('Enter');
  await expect(
    page.getByText(`Aus Vorlage „${title}“ für ${month}`),
  ).toBeVisible();
  await page.locator('#status').click();
  await page.getByRole('option', { name: 'Gebucht' }).click();
  await expect(
    page.getByRole('checkbox', {
      name: 'Diesen Betrag auch für zukünftige Buchungen verwenden',
    }),
  ).not.toBeChecked();
  const save = page.getByRole('button', { name: /^\W*Speichern$/ });
  await expect(save).toBeDisabled();
  await page.locator('#amount').fill('16');
  await page.locator('#amount').press('Tab');
  const [year, monthNumber] = actualMonth.split('-');
  await page.locator('#bookDate').click();
  await page.locator('.p-datepicker-next-button').click();
  await page
    .locator(
      '.p-datepicker-day-view td:not(.p-datepicker-other-month) .p-datepicker-day',
    )
    .filter({ hasText: /^3$/ })
    .click();
  await expect(page.locator('#bookDate')).toHaveValue(
    `03.${monthNumber}.${year}`,
  );
  await expect(save).toBeEnabled();
  const response = page.waitForResponse(
    (candidate) =>
      candidate.request().method() === 'PATCH' &&
      new URL(candidate.url()).pathname === `/api/transactions/${id}` &&
      candidate.status() !== 428,
  );
  await save.click();
  const patched = await response;
  expect(patched.status()).toBe(200);
  expect(await capturedApiJson(patched)).toMatchObject({
    status: 'booked',
    amountMinor: 1600,
    bookDate: `${actualMonth}-03T00:00:00.000Z`,
    month: `${actualMonth}-01T00:00:00.000Z`,
  });
  await expect(page.getByText('Gespeichert', { exact: true })).toBeVisible();
  await page.reload();
  await expect(
    page.getByText(`Aus Vorlage „${title}“ für ${month}`),
  ).toBeVisible();
  await expect(page.locator('#bookDate')).toHaveValue(
    `03.${monthNumber}.${year}`,
  );
  await page.getByRole('link', { name: 'Vorlagenversion ansehen' }).click();
  await expect(
    page.getByRole('region', { name: 'Konfiguration der Version 1' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Verlauf', exact: true }).click();
  await expect(
    page.getByText(`Geplant für: ${month}`, { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(`Ist-Datum: ${actualMonth}-03`, { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Buchung öffnen' }),
  ).toBeVisible();
});
