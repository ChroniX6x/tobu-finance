import { randomUUID } from 'node:crypto';
import { MongoClient, ObjectId } from 'mongodb';
import { addMonthsToMonthKey } from '@tobu/contracts/calendar';
import { MutationProofRequiredSchema } from '@tobu/contracts/creation-proof';
import { AccountMasterDataResponseSchema } from '@tobu/contracts/master-data';
import { RecurrenceMutationResultSchema } from '@tobu/contracts/recurrences';
import {
  expect,
  assertCapturedApiResponse,
  test,
} from './helpers/test-fixture';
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

test('V24 confirms the latest revision, verifies a lost reply and shows the previous version as current', async ({
  page,
}, testInfo) => {
  const user = await registerRealUser(page, 'V24 owner');
  const { account } = await createRealAccount(
    page,
    user,
    'V24 versions account',
  );
  const accountPath = `/api/accounts/${account._id}`;
  const base = `${accountPath}/recurrences`;
  const category = await postJson<{ _id: string }>(
    page,
    user,
    '/api/categories',
    { accountId: account._id, name: 'V24 Miete' },
  );
  const current = AccountMasterDataResponseSchema.parse(
    await getJson(page, user, `${accountPath}/master-data`),
  ).account.calendar.currentMonth;
  const create = async (title: string, due: boolean) =>
    RecurrenceMutationResultSchema.parse(
      await postJson(page, user, base, {
        commandId: randomUUID(),
        config: {
          title,
          type: 'expense',
          expectedAmountMinor: 12500,
          categoryId: category._id,
          source: 'shared',
          paidByMemberId: null,
          startMonth: due ? current : addMonthsToMonthKey(current, 1),
          intervalMonths: 1,
          notes: null,
          dayOfMonth: 10,
        },
        ...(due ? { currentChoice: 'create' } : {}),
      }),
    );
  const edit = async (
    row: ReturnType<typeof RecurrenceMutationResultSchema.parse>,
    title: string,
  ) => {
    const response = await page.request.patch(`${base}/${row.recurrence.id}`, {
      headers: user.headers,
      data: {
        expectedVersion: row.recurrence.mutationVersion,
        commandId: randomUUID(),
        confirmPendingConflicts: true,
        config: { title, startMonth: current },
        currentChoice: 'create',
      },
    });
    expect(response.status(), await response.text()).toBe(200);
    return RecurrenceMutationResultSchema.parse(await response.json());
  };
  const patch = async (id: string, data: object) => {
    const url = `/api/transactions/${id}`;
    const challenge = await page.request.patch(url, {
      data,
      headers: user.headers,
    });
    expect(challenge.status(), await challenge.text()).toBe(428);
    const { mutationProof } = MutationProofRequiredSchema.parse(
      await challenge.json(),
    );
    const response = await page.request.patch(url, {
      data,
      headers: { ...user.headers, 'X-Tobu-Mutation': mutationProof },
    });
    expect(response.status(), await response.text()).toBe(200);
  };
  const parentOf = (
    row: ReturnType<typeof RecurrenceMutationResultSchema.parse>,
  ) => {
    const parent = row.occurrence?.parent;
    if (!parent) throw new Error('Pending fixture fehlt');
    return parent.id;
  };
  const restored = await create('V24 ursprüngliche Miete', true);
  const uri = new URL(process.env['TEST_MONGODB_URI']!);
  expect(uri.hostname).toBe('127.0.0.1');
  expect(uri.pathname).toMatch(/^\/tobu_test_[a-f0-9]{32}$/);
  const client = await new MongoClient(uri.toString()).connect();
  try {
    // Reset this test template's current slot so the next revision generates it.
    const accountId = new ObjectId(account._id);
    const recurrenceId = new ObjectId(restored.recurrence.id);
    await client
      .db()
      .collection('recurrence_occurrences')
      .deleteOne({ accountId, recurrenceId, occurrenceKey: current });
    await client
      .db()
      .collection('transactions')
      .deleteOne({ accountId, _id: new ObjectId(parentOf(restored)) });
  } finally {
    await client.close();
  }
  const latest = await edit(restored, 'V24 geänderte Miete');
  const pendingId = parentOf(latest);
  await patch(pendingId, { title: 'V24 bearbeitete offene Buchung' });
  const root = `${base}/${latest.recurrence.id}`;
  const previewPath = `${root}/revisions/latest/discard-preview`;
  const commandPath = `${root}/revisions/latest/discard`;
  const revisionsPath = (row: typeof latest) =>
    `/accounts/${account._id}/transactions/recurrences/${row.recurrence.id}/revisions?view=templates`;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(revisionsPath(latest));
  const history = page.getByRole('region', { name: 'Versionshistorie' });
  const open = history.getByRole('button', {
    name: 'Letzte Version verwerfen',
    exact: true,
  });
  const dialog = page.getByRole('dialog', { name: 'Letzte Version verwerfen' });
  const input = dialog.getByRole('checkbox', {
    name: 'Offene Buchungen und Teilbuchungen entfernen',
  });
  const skip = dialog.getByRole('radio', { name: 'Diesen Monat aussetzen' });
  const confirm = dialog.getByRole('button', { name: 'Verwerfen bestätigen' });
  await history
    .getByRole('button', { name: 'Version 1', exact: true })
    .press('Enter');
  await expect(
    history.getByRole('heading', { name: 'Konfiguration der Version 1' }),
  ).toBeVisible();
  await expect(open).toHaveCount(0);
  await history
    .getByRole('button', { name: 'Version 2', exact: true })
    .press('Enter');
  await open.press('Enter');
  await expect(dialog).toContainText('Version 1 „V24 ursprüngliche Miete“');
  await expect(dialog).toContainText('V24 bearbeitete offene Buchung');
  await expect(dialog.locator('form')).toHaveCSS('flex-direction', 'column');
  await expect(confirm).toBeDisabled();
  await page.screenshot({
    path: testInfo.outputPath('v24-mobile-preview.png'),
    animations: 'disabled',
  });
  await page.setViewportSize({ width: 1440, height: 920 });
  await dialog.screenshot({
    path: testInfo.outputPath('v24-desktop-dunkel.png'),
    animations: 'disabled',
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await dialog.getByRole('button', { name: 'Schließen' }).press('Escape');
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
  await expect(
    history.getByRole('heading', { name: 'Konfiguration der Version 2' }),
  ).toBeVisible();
  await open.press('Enter');
  await input.check();
  await expect(confirm).toBeDisabled();
  await skip.check();
  await patch(pendingId, { title: 'V24 nochmals bearbeitete Buchung' });
  await expect(confirm).toBeEnabled();
  const conflictPreview = page.waitForResponse(
    (response) => new URL(response.url()).pathname === previewPath,
  );
  await confirm.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText(
    'Stand hat sich geändert',
  );
  await expect(dialog).toContainText('V24 nochmals bearbeitete Buchung');
  await assertCapturedApiResponse(await conflictPreview);
  await expect(input).not.toBeChecked();
  await expect(skip).not.toBeChecked();
  await expect(confirm).toBeDisabled();

  await page.route(
    (url) => url.pathname === commandPath,
    async (intercepted) => {
      const server = await intercepted.fetch();
      expect(server.status()).toBe(200);
      await intercepted.abort();
    },
    { times: 1 },
  );
  await input.check();
  await skip.check();
  await expect(confirm).toBeEnabled();
  await confirm.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText(
    'Ergebnis ist noch unklar',
  );
  await dialog.getByRole('button', { name: 'Ergebnis prüfen' }).press('Enter');
  await expect(dialog).toBeHidden();
  await expect(
    history.getByRole('heading', { name: 'Konfiguration der Version 1' }),
  ).toBeVisible();
  await expect(history.getByText('Aktuelle Fassung')).toBeVisible();
  await expect(history.getByText('Verworfen', { exact: true })).toBeVisible();

  const blocked = await edit(
    await create('V24 geschützte Vorlage', false),
    'V24 geschützte Änderung',
  );
  await patch(parentOf(blocked), {
    status: 'booked',
    bookDate: `${current}-10T00:00:00.000Z`,
  });
  await page.setViewportSize({ width: 1440, height: 920 });
  await page.goto(revisionsPath(blocked));
  await page.locator('.config-button').click();
  const settings = page.locator('.layout-config-sidebar');
  await settings.getByRole('button', { name: 'Light', exact: true }).click();
  await settings.locator('.p-drawer-close-button').click();
  await expect(settings).toBeHidden();
  await expect(page.locator('html')).not.toHaveClass(/app-dark/);
  await open.press('Enter');
  await expect(dialog).toContainText(
    'Gebuchte Buchungen sperren die Rücknahme',
  );
  await expect(confirm).toHaveCount(0);
  await dialog.screenshot({
    path: testInfo.outputPath('v24-desktop-hell.png'),
    animations: 'disabled',
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await dialog.screenshot({
    path: testInfo.outputPath('v24-mobil-hell.png'),
    animations: 'disabled',
  });
});
