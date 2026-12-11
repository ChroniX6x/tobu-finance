import { randomUUID } from 'node:crypto';
import { addMonthsToMonthKey } from '@tobu/contracts/calendar';
import { AccountMasterDataResponseSchema } from '@tobu/contracts/master-data';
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

function createTemplate(
  page: Page,
  title: string,
  currentChoice: 'create' | 'skip',
) {
  return test.step('create owner, account and template via the real API', async () => {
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
    const created = await postJson<{
      recurrence: { id: string };
      occurrence: { parent: { id: string } | null };
    }>(page, user, `${base}/recurrences`, {
      config: {
        title,
        type: 'expense',
        expectedAmountMinor: 1600,
        categoryId: category._id,
        source: 'shared',
        paidByMemberId: null,
        startMonth: month,
        intervalMonths: 1,
        dayOfMonth: null,
        notes: null,
      },
      currentChoice,
      commandId: randomUUID(),
    });
    const detailPath = `/accounts/${account._id}/transactions/recurrences/${created.recurrence.id}`;
    return {
      user,
      account,
      category,
      month,
      parent: created.occurrence.parent,
      detailPath,
    };
  });
}

test('V15 confirms a skip and releases the current month from mobile history', async ({
  page,
}, testInfo) => {
  const { user, account, category, month, parent, detailPath } =
    await createTemplate(page, 'V15 bill', 'create');
  if (!parent) throw new Error('V15 fixture did not generate an open booking');
  await test.step('add a split to the generated booking', async () => {
    await postJson(page, user, '/api/transactions', {
      accountId: account._id,
      parentTransactionId: parent.id,
      title: 'A split with changes',
      categoryId: category._id,
      type: 'expense',
      status: 'pending',
      amountMinor: 200,
      isFromSharedAccount: true,
      month,
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  const skip = page.getByRole('button', { name: 'Diesen Termin aussetzen' });
  const historyRow = page
    .getByRole('region', { name: 'Vorlagenverlauf' })
    .getByRole('listitem');
  await test.step('cancel by keyboard, then confirm skipping the split booking', async () => {
    await page.goto(`${detailPath}/history?view=templates`);
    await skip.press('Enter');
    const dialog = page.getByRole('alertdialog', { name: 'Termin aussetzen?' });
    await expect(dialog.getByRole('alert')).toContainText(
      'gehen dabei verloren',
    );
    await dialog.screenshot({
      path: testInfo.outputPath('skip-confirm-mobile.png'),
    });
    const cancel = dialog.getByRole('button', { name: 'Abbrechen' });
    await expect(cancel).toBeFocused();
    await cancel.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(skip).toBeFocused();
    await expect(
      page.getByRole('link', { name: 'Offene Buchung bearbeiten' }),
    ).toBeVisible();
    await skip.click();
    await dialog.getByRole('button', { name: 'Aussetzen bestätigen' }).click();
    await expect(
      historyRow.getByText('Ausgesetzt', { exact: true }),
    ).toBeVisible();
  });

  await test.step('release without a booking and confirm the state after reload', async () => {
    await page.getByRole('button', { name: 'Aussetzung aufheben' }).click();
    const dialog = page.getByRole('alertdialog', {
      name: 'Aussetzung aufheben?',
    });
    await expect(
      dialog.getByRole('button', { name: 'Jetzt Buchung erzeugen' }),
    ).toBeVisible();
    await dialog
      .getByRole('button', { name: 'Ohne Buchung freigeben' })
      .click();
    const released = historyRow.getByText('Freigegeben', { exact: true });
    await expect(released).toBeVisible();
    await page.reload();
    await expect(released).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Offene Buchung bearbeiten' }),
    ).toHaveCount(0);
  });
});

test('V15 skips and restores a future occurrence in the desktop preview', async ({
  page,
}, testInfo) => {
  const { month, detailPath } = await createTemplate(
    page,
    'V15 future occurrence',
    'skip',
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  const [year, nextMonth] = addMonthsToMonthKey(month, 1).split('-');
  const preview = page.getByRole('region', { name: 'Nächste Termine' });
  const next = preview
    .getByRole('listitem')
    .filter({ hasText: `${nextMonth}/${year}` });
  await test.step('skip the next month and verify the preview', async () => {
    await page.goto(`${detailPath}?view=templates`);
    await page.locator('.config-button').click();
    const settings = page.locator('.layout-config-sidebar');
    await settings.getByRole('button', { name: 'Light', exact: true }).click();
    await settings.locator('.p-drawer-close-button').click();
    await expect(settings).toBeHidden();
    await expect(page.locator('html')).not.toHaveClass(/app-dark/);
    await next.getByRole('button', { name: 'Diesen Termin aussetzen' }).click();
    const dialog = page.getByRole('alertdialog', { name: 'Termin aussetzen?' });
    await dialog.screenshot({
      path: testInfo.outputPath('skip-confirm-desktop-hell.png'),
      animations: 'disabled',
    });
    await dialog.getByRole('button', { name: 'Aussetzen bestätigen' }).click();
    await expect(next.getByText('Ausgesetzt', { exact: true })).toBeVisible();
    await preview.screenshot({
      path: testInfo.outputPath('skip-preview-desktop.png'),
    });
  });
  await test.step('restore the future occurrence without booking it', async () => {
    await next.getByRole('button', { name: 'Aussetzung aufheben' }).click();
    await page
      .getByRole('alertdialog', { name: 'Aussetzung aufheben?' })
      .getByRole('button', { name: 'Aufheben bestätigen' })
      .click();
    await expect(
      next.getByText('Virtuell geplant', { exact: true }),
    ).toBeVisible();
  });
});

test('V15 generates a booking on unskip and keeps it in the original account', async ({
  page,
}) => {
  const title = 'V15 generate after unskip';
  const { user, detailPath } = await createTemplate(page, title, 'skip');
  const other = await test.step('create a separate empty account', () =>
    createRealAccount(page, user, 'V15 separate account'));
  await page.setViewportSize({ width: 1280, height: 900 });
  await test.step('release and generate the current booking', async () => {
    await page.goto(`${detailPath}/history?view=templates`);
    await page.getByRole('button', { name: 'Aussetzung aufheben' }).click();
    await page
      .getByRole('alertdialog', { name: 'Aussetzung aufheben?' })
      .getByRole('button', { name: 'Jetzt Buchung erzeugen' })
      .click();
    await expect(
      page.getByRole('link', { name: 'Offene Buchung bearbeiten' }),
    ).toBeVisible();
  });
  await test.step('verify the separate account has no template or dialog', async () => {
    await page.goto(
      `/accounts/${other.account._id}/transactions?view=templates`,
    );
    await expect(
      page.getByText('Noch keine aktiven Vorlagen', { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(page.getByText(title, { exact: true })).toHaveCount(0);
  });
});
