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
  expect,
  forwardValidatedApiResponse,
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

test('V23 owner confirms by name, recovers a lost reply and can deactivate a blocked template', async ({
  page,
}, testInfo) => {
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
  const create = (title: string) =>
    postJson<{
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
  const title = 'V23 Stromabschlag';
  const template = await create(title);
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
  const panel = page.getByRole('complementary', { name: 'Vorlagendetails' });
  const dialog = page.getByRole('dialog', {
    name: 'Vorlage vollständig löschen',
  });
  const open = async () => {
    await panel.getByText('Vorlagenaktionen', { exact: true }).press('Enter');
    await panel
      .getByRole('button', { name: 'Vorlage löschen', exact: true })
      .press('Enter');
    await expect(dialog).toBeVisible();
  };
  const preview = () => getJson(page, user, `${root}/delete-preview`);
  const before = await preview();
  await page.setViewportSize({ width: 1440, height: 920 });
  await page.goto(
    `${route}/recurrences/${template.recurrence.id}?view=templates`,
  );
  await panel.getByText('Vorlagenaktionen', { exact: true }).press('Enter');
  await expect(
    panel.getByRole('button', { name: 'Vorlage löschen', exact: true }),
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
  await panel.getByText('Vorlagenaktionen', { exact: true }).press('Enter');
  const mobileViewport = { width: 390, height: 844 };
  await page.setViewportSize(mobileViewport);
  await open();
  await expect(dialog).toContainText(
    'Offene automatisch erzeugte Buchungen: 2',
  );
  await expect(dialog).toContainText('Teilbuchungen: 1');
  await expect(dialog).toContainText('Ausgesetzte Termine: 1');
  await expect(dialog).toContainText('V23 Bearbeiteter Abschlag');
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
  });
  await dialog.getByRole('button', { name: 'Schließen' }).press('Escape');
  await expect(dialog).toBeHidden();
  expect(await preview()).toEqual(before);
  await open();
  const input = dialog.getByLabel('Vorlagennamen eingeben');
  const confirm = dialog.getByRole('button', { name: 'Endgültig löschen' });
  await input.fill(title + ' ');
  await expect(confirm).toBeDisabled();
  await patch(parent, { title: 'V23 Erneut bearbeiteter Abschlag' });
  let conflictPreviewForwarded: Promise<void> | undefined;
  await page.route(
    (url) => url.pathname === `${root}/delete-preview` && !url.search,
    (intercepted) => {
      conflictPreviewForwarded = forwardValidatedApiResponse(intercepted);
      return conflictPreviewForwarded;
    },
    { times: 1 },
  );
  await input.fill(title);
  await confirm.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText(
    'Stand hat sich geändert',
  );
  await expect(dialog).toContainText('V23 Erneut bearbeiteter Abschlag');
  if (!conflictPreviewForwarded)
    throw new Error(
      'Die Konfliktvorschau wurde nicht über die echte API geprüft.',
    );
  await conflictPreviewForwarded;
  await expect(input).toHaveValue('');
  await expect(confirm).toBeDisabled();

  await page.route(
    (url) => url.pathname === root,
    async (intercepted) => {
      const request = intercepted.request();
      if (
        request.method() !== 'DELETE' ||
        !request.headers()['x-tobu-mutation']
      ) {
        await intercepted.continue();
        return;
      }
      const result = await intercepted.fetch();
      expect(result.status()).toBe(204);
      await intercepted.abort();
    },
  );
  const verified = page.waitForResponse(
    (response) =>
      response.url().includes(`${root}/delete-preview?proof=`) && response.ok(),
  );
  await input.fill(title);
  await confirm.press('Enter');
  expect(await (await verified).json()).toEqual({ state: 'deleted' });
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

  const blocked = await create('V23 Geschützte Vorlage');
  await patch(blocked.occurrence.parent.id, {
    status: 'booked',
    bookDate: `${current}-14T00:00:00.000Z`,
  });
  await page.goto(
    `${route}/recurrences/${blocked.recurrence.id}?view=templates`,
  );
  await open();
  await expect(dialog).toContainText('Gebuchte Buchungen: 1');
  await expect(confirm).toHaveCount(0);
  await dialog
    .getByRole('button', { name: 'Deaktivieren', exact: true })
    .click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole('heading', { name: 'Vorlage deaktivieren?' }),
  ).toBeVisible();
});
