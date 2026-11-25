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

test('V15 confirms a skip and releases the current month from mobile history', async ({
  page,
}, testInfo) => {
  const user = await registerRealUser(page, 'V15 skip owner');
  const { account } = await createRealAccount(page, user, 'V15 skip account');
  const category = await postJson<{ _id: string }>(
    page,
    user,
    '/api/categories',
    {
      accountId: account._id,
      name: 'V15 category',
    },
  );
  const base = `/api/accounts/${account._id}`;
  const master = AccountMasterDataResponseSchema.parse(
    await getJson(page, user, `${base}/master-data`),
  );
  const month = master.account.calendar.currentMonth;
  const config = {
    title: 'V15 bill',
    type: 'expense',
    expectedAmountMinor: 1600,
    categoryId: category._id,
    source: 'shared',
    paidByMemberId: null,
    startMonth: month,
    intervalMonths: 1,
    dayOfMonth: null,
    notes: null,
  };
  const created = await postJson<{
    recurrence: { id: string };
    occurrence: { parent: { id: string } };
  }>(page, user, `${base}/recurrences`, {
    config,
    currentChoice: 'create',
    commandId: randomUUID(),
  });
  await postJson(page, user, '/api/transactions', {
    accountId: account._id,
    parentTransactionId: created.occurrence.parent.id,
    title: 'A split with changes',
    categoryId: category._id,
    type: 'expense',
    status: 'pending',
    amountMinor: 200,
    isFromSharedAccount: true,
    month,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    `/accounts/${account._id}/transactions/recurrences/${created.recurrence.id}/history?view=templates`,
  );
  const skip = page.getByRole('button', { name: 'Diesen Termin aussetzen' });
  await skip.press('Enter');
  let dialog = page.getByRole('alertdialog', { name: 'Termin aussetzen?' });
  await expect(dialog.getByRole('alert')).toContainText('gehen dabei verloren');
  await dialog.screenshot({
    path: testInfo.outputPath('skip-confirm-mobile.png'),
  });
  const cancel = dialog.getByRole('button', { name: 'Abbrechen' });
  await expect(cancel).toBeFocused();
  await cancel.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(skip).toBeFocused();
  await expect(
    page.getByRole('link', { name: 'Offene Buchung bearbeiten' }),
  ).toBeVisible();
  await skip.click();
  await dialog.getByRole('button', { name: 'Aussetzen bestätigen' }).click();
  const historyRow = page
    .getByRole('region', { name: 'Vorlagenverlauf' })
    .getByRole('listitem');
  await expect(
    historyRow.getByText('Ausgesetzt', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Aussetzung aufheben' }).click();
  dialog = page.getByRole('alertdialog', { name: 'Aussetzung aufheben?' });
  await expect(
    dialog.getByRole('button', { name: 'Jetzt Buchung erzeugen' }),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Ohne Buchung freigeben' }).click();
  await expect(
    historyRow.getByText('Freigegeben', { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    historyRow.getByText('Freigegeben', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Offene Buchung bearbeiten' }),
  ).toHaveCount(0);

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(
    `/accounts/${account._id}/transactions/recurrences/${created.recurrence.id}?view=templates`,
  );
  const [year, nextMonth] = addMonthsToMonthKey(month, 1).split('-');
  const preview = page.getByRole('region', { name: 'Nächste Termine' });
  const next = preview
    .getByRole('listitem')
    .filter({ hasText: `${nextMonth}/${year}` });
  await next.getByRole('button', { name: 'Diesen Termin aussetzen' }).click();
  await page
    .getByRole('alertdialog', { name: 'Termin aussetzen?' })
    .getByRole('button', { name: 'Aussetzen bestätigen' })
    .click();
  await expect(next.getByText('Ausgesetzt', { exact: true })).toBeVisible();
  await preview.screenshot({
    path: testInfo.outputPath('skip-preview-desktop.png'),
  });
  await next.getByRole('button', { name: 'Aussetzung aufheben' }).click();
  await page
    .getByRole('alertdialog', { name: 'Aussetzung aufheben?' })
    .getByRole('button', { name: 'Aufheben bestätigen' })
    .click();
  await expect(
    next.getByText('Virtuell geplant', { exact: true }),
  ).toBeVisible();

  const second = await postJson<{ recurrence: { id: string } }>(
    page,
    user,
    `${base}/recurrences`,
    {
      config: { ...config, title: 'V15 generate after unskip' },
      currentChoice: 'skip',
      commandId: randomUUID(),
    },
  );
  const secondHistory = `/accounts/${account._id}/transactions/recurrences/${second.recurrence.id}/history?view=templates`;
  await page.goto(secondHistory);
  await page.getByRole('button', { name: 'Aussetzung aufheben' }).click();
  await page
    .getByRole('alertdialog', { name: 'Aussetzung aufheben?' })
    .getByRole('button', { name: 'Jetzt Buchung erzeugen' })
    .click();
  await expect(
    page.getByRole('link', { name: 'Offene Buchung bearbeiten' }),
  ).toBeVisible();

  const other = await createRealAccount(page, user, 'V15 separate account');
  await page.goto(`/accounts/${other.account._id}/transactions?view=templates`);
  await expect(
    page.getByText('Noch keine aktiven Vorlagen', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(
    page.getByText('V15 generate after unskip', { exact: true }),
  ).toHaveCount(0);
});
