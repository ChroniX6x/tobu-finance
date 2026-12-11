import { randomUUID } from 'node:crypto';
import { MongoClient, ObjectId } from 'mongodb';
import type { ActivityPage } from '@tobu/contracts/activity';
import {
  addMonthsToMonthKey,
  monthKeyToAnchor,
} from '@tobu/contracts/calendar';
import { MutationProofRequiredSchema } from '@tobu/contracts/creation-proof';
import { AccountMasterDataResponseSchema } from '@tobu/contracts/master-data';
import {
  capturedApiJson,
  expect,
  assertCapturedApiResponse,
  test,
  type Page,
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

async function setupTemplate(page: Page, title: string) {
  const user = await registerRealUser(page, 'V23 template owner');
  const { account } = await createRealAccount(page, user, 'V23 account');
  const base = `/api/accounts/${account._id}`;
  const route = `/accounts/${account._id}/transactions`;
  const category = await postJson<{ _id: string }>(
    page,
    user,
    '/api/categories',
    {
      accountId: account._id,
      name: 'V23 Strom',
    },
  );
  const current = AccountMasterDataResponseSchema.parse(
    await getJson(page, user, `${base}/master-data`),
  ).account.calendar.currentMonth;
  const template = await postJson<{
    recurrence: { id: string; mutationVersion: number };
    occurrence: { parent: { id: string } };
  }>(page, user, `${base}/recurrences`, {
    config: {
      title,
      type: 'expense',
      expectedAmountMinor: 8000,
      categoryId: category._id,
      source: 'shared',
      paidByMemberId: null,
      startMonth: addMonthsToMonthKey(current, -1),
      intervalMonths: 1,
      dayOfMonth: 14,
      notes: null,
    },
    currentChoice: 'create',
    commandId: randomUUID(),
  });
  const patch = async (id: string, data: object) => {
    const url = `/api/transactions/${id}`;
    const denied = await page.request.patch(url, {
      data,
      headers: user.headers,
    });
    expect(denied.status(), await denied.text()).toBe(428);
    const { mutationProof } = MutationProofRequiredSchema.parse(
      await denied.json(),
    );
    const response = await page.request.patch(url, {
      data,
      headers: { ...user.headers, 'X-Tobu-Mutation': mutationProof },
    });
    expect(response.status(), await response.text()).toBe(200);
  };
  return { user, account, base, route, category, current, template, patch };
}

function deleteDialogControls(page: Page) {
  const panel = page.getByRole('complementary', { name: 'Vorlagendetails' });
  const dialog = page.getByRole('dialog', {
    name: 'Vorlage vollständig löschen',
  });
  const actions = panel.getByRole('button', { name: 'Vorlagenaktionen' });
  const actionMenu = page.getByRole('menu', { name: 'Vorlagenaktionen' });
  const open = async () => {
    await actions.press('Enter');
    await expect(actions).toHaveAttribute('aria-expanded', 'true');
    await expect(actionMenu).toBeFocused();
    await actionMenu.press('Home');
    await actionMenu.press('Enter');
    await expect(dialog).toBeVisible();
  };
  return { panel, dialog, actions, actionMenu, open };
}

test('V23 owner confirms deletion by name and recovers a lost reply', async ({
  page,
}, testInfo) => {
  const title = 'V23 Stromabschlag';
  const { user, account, base, route, category, current, template, patch } =
    await setupTemplate(page, title);
  const parent = template.occurrence.parent.id;
  const root = `${base}/recurrences/${template.recurrence.id}`;
  // The real API generates the current month only. Seed a prior generated
  // occurrence in this test account to exercise preview and deletion across months.
  const uri = new URL(process.env['TEST_MONGODB_URI']!);
  expect(uri.hostname).toBe('127.0.0.1');
  expect(uri.pathname).toMatch(/^\/tobu_test_[a-f0-9]{32}$/);
  const client = await new MongoClient(uri.toString()).connect();
  try {
    const accountId = new ObjectId(account._id);
    const recurrenceId = new ObjectId(template.recurrence.id);
    const txs = client.db().collection('transactions');
    const slots = client.db().collection('recurrence_occurrences');
    const original = await txs.findOne({
      _id: new ObjectId(parent),
      accountId,
    });
    const slot = await slots.findOne({
      accountId,
      recurrenceId,
      occurrenceKey: current,
    });
    if (!original?.['provenance']?.generatedFrom || !slot)
      throw new Error(
        'Current generated occurrence is missing from the fixture',
      );
    const occurrenceKey = addMonthsToMonthKey(current, -1);
    const historicalId = new ObjectId();
    const assignment = {
      recurrenceId,
      occurrenceKey,
      sourceRevisionId: slot['sourceRevisionId'],
    };
    await txs.insertOne({
      ...original,
      _id: historicalId,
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
      parentTransactionId: historicalId,
    });
  } finally {
    await client.close();
  }
  await patch(parent, { title: 'V23 Bearbeiteter Abschlag' });
  await postJson(page, user, '/api/transactions', {
    accountId: account._id,
    parentTransactionId: parent,
    title: 'V23 Teilbuchung',
    categoryId: category._id,
    type: 'expense',
    status: 'pending',
    amountMinor: 100,
    isFromSharedAccount: true,
    month: current,
  });
  await postJson(
    page,
    user,
    `${root}/occurrences/${addMonthsToMonthKey(current, 1)}/skip`,
    {
      expectedVersion: template.recurrence.mutationVersion,
      commandId: randomUUID(),
      confirmPendingRemoval: false,
    },
    200,
  );
  const { panel, dialog, actions, actionMenu, open } =
    deleteDialogControls(page);
  const preview = () => getJson(page, user, `${root}/delete-preview`);
  const before = await preview();
  await page.setViewportSize({ width: 1440, height: 920 });
  await page.goto(
    `${route}/recurrences/${template.recurrence.id}?view=templates`,
  );
  await actions.press('Enter');
  await expect(
    actionMenu.getByRole('menuitem', { name: 'Vorlage löschen', exact: true }),
  ).toBeVisible();
  const panelRight = await panel.evaluate(
    (element) => element.getBoundingClientRect().right,
  );
  const deactivateButton = await panel
    .getByRole('button', { name: 'Deaktivieren', exact: true })
    .boundingBox();
  if (!deactivateButton)
    throw new Error('Deaktivieren fehlt im Detailbereich.');
  expect(deactivateButton.x + deactivateButton.width).toBeLessThanOrEqual(
    panelRight,
  );
  await page.screenshot({
    path: testInfo.outputPath('v23-desktop-actions.png'),
  });
  await actionMenu.press('Escape');
  await expect(actions).toBeFocused();
  await expect(actionMenu).toBeHidden();
  const mobileViewport = { width: 390, height: 844 };
  await page.setViewportSize(mobileViewport);
  await expect(page.locator('.master-panel')).toBeHidden();
  await open();
  await expect(dialog).toContainText(
    'Offene automatisch erzeugte Buchungen: 2',
  );
  await expect(dialog).toContainText('Teilbuchungen: 1');
  await expect(dialog).toContainText('Ausgesetzte Termine: 1');
  await expect(dialog).toContainText('V23 Bearbeiteter Abschlag');
  await expect(dialog.locator('form')).toHaveCSS('flex-direction', 'column');
  const modal = await dialog.boundingBox();
  if (!modal) throw new Error('Löschdialog fehlt im mobilen Viewport.');
  expect(
    Math.abs(modal.x + modal.width / 2 - mobileViewport.width / 2),
  ).toBeLessThan(3);
  expect(
    Math.abs(modal.y + modal.height / 2 - mobileViewport.height / 2),
  ).toBeLessThan(3);
  await page.screenshot({
    path: testInfo.outputPath('v23-mobile-preview.png'),
    animations: 'disabled',
  });
  await expect(
    dialog.getByRole('heading', { name: 'Vorlage vollständig löschen' }),
  ).toBeFocused();
  await dialog.getByRole('button', { name: 'Schließen' }).press('Escape');
  await expect(dialog).toBeHidden();
  await expect(actions).toBeFocused();
  expect(await preview()).toEqual(before);
  await open();
  const input = dialog.getByLabel('Vorlagennamen eingeben');
  const confirm = dialog.getByRole('button', { name: 'Endgültig löschen' });
  await input.fill(title + ' ');
  await expect(confirm).toBeDisabled();
  await patch(parent, { title: 'V23 Erneut bearbeiteter Abschlag' });
  const conflictPreview = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === `${root}/delete-preview` && !url.search;
  });
  await input.fill(title);
  await expect(confirm).toBeEnabled();
  await confirm.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText(
    'Stand hat sich geändert',
  );
  await expect(dialog).toContainText('V23 Erneut bearbeiteter Abschlag');
  await assertCapturedApiResponse(await conflictPreview);
  await expect(input).toHaveValue('');
  await expect(confirm).toBeDisabled();

  let releaseDeleteResponse: () => void = () => undefined;
  const holdDeleteResponse = new Promise<void>((resolve) => {
    releaseDeleteResponse = resolve;
  });
  await page.route(
    (url) => url.pathname === root,
    async (intercepted) => {
      const request = intercepted.request();
      if (
        request.method() !== 'DELETE' ||
        !request.headers()['x-tobu-mutation']
      ) {
        await intercepted.fallback();
        return;
      }
      const result = await intercepted.fetch();
      expect(result.status()).toBe(204);
      await holdDeleteResponse;
      await intercepted.abort();
    },
  );
  const verified = page.waitForResponse(
    (response) =>
      response.url().includes(`${root}/delete-preview?proof=`) && response.ok(),
  );
  await input.fill(title);
  await expect(confirm).toBeEnabled();
  try {
    await confirm.press('Enter');
    await expect(dialog.getByRole('status')).toContainText('Bitte warten');
    await dialog.getByRole('heading').press('Escape');
    await expect(dialog).toBeVisible();
  } finally {
    releaseDeleteResponse();
  }
  expect(await capturedApiJson(await verified)).toEqual({ state: 'deleted' });
  await expect(panel).toBeHidden();
  const list = page.getByRole('list', { name: 'Buchungsvorlagen' });
  await expect(
    page.getByRole('heading', { name: 'Buchungsvorlagen' }),
  ).toBeVisible();
  await expect(list.getByText(title, { exact: true })).toHaveCount(0);
  const activity = await getJson<ActivityPage>(page, user, `${base}/activity`);
  expect(
    activity.items.filter((item) => item.code === 'recurrence.deleted'),
  ).toHaveLength(1);
  const deletedEvent = activity.items.find(
    (item) => item.code === 'recurrence.deleted',
  );
  const createdEvent = activity.items.find(
    (item) => item.code === 'recurrence.created',
  );
  for (const event of [deletedEvent, createdEvent]) {
    if (!event) throw new Error('Expected preserved recurrence Activity');
    expect(event.detailsUnavailable).toBe(true);
    await page.goto(`/accounts/${account._id}/activity?code=${event.code}`);
    const entry = page.locator(`[data-event-id="${event.id}"]`);
    await expect(entry).toContainText(
      event.code === 'recurrence.deleted'
        ? 'Buchungsvorlage gelöscht – Details nicht verfügbar'
        : 'Buchungsvorlage angelegt – Details nicht verfügbar',
    );
    await expect(entry).toContainText('Objektdetails nicht verfügbar');
    await expect(entry.getByRole('link')).toHaveCount(0);
  }
});

test('V23 owner can open deactivation from a blocked deletion', async ({
  page,
}, testInfo) => {
  const {
    route,
    current,
    template: blocked,
    patch,
  } = await setupTemplate(page, 'V23 Geschützte Vorlage');
  await patch(blocked.occurrence.parent.id, {
    status: 'booked',
    bookDate: `${current}-14T00:00:00.000Z`,
  });
  await page.setViewportSize({ width: 1440, height: 920 });
  await page.goto(
    `${route}/recurrences/${blocked.recurrence.id}?view=templates`,
  );
  await page.locator('.config-button').click();
  const settings = page.locator('.layout-config-sidebar');
  await settings.getByRole('button', { name: 'Light', exact: true }).click();
  await settings.locator('.p-drawer-close-button').click();
  await expect(settings).toBeHidden();
  await expect(page.locator('html')).not.toHaveClass(/app-dark/);
  const { dialog, open } = deleteDialogControls(page);
  await open();
  await expect(dialog).toContainText('Gebuchte Buchungen: 1');
  await expect(
    dialog.getByRole('button', { name: 'Endgültig löschen' }),
  ).toHaveCount(0);
  await dialog.screenshot({
    path: testInfo.outputPath('v23-desktop-hell.png'),
    animations: 'disabled',
  });
  await dialog
    .getByRole('button', { name: 'Deaktivieren', exact: true })
    .click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole('heading', { name: 'Vorlage deaktivieren?' }),
  ).toBeVisible();
});
