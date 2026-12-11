import { randomUUID } from 'node:crypto';
import { MongoClient, ObjectId } from 'mongodb';
import { expect, test } from './helpers/test-fixture';
import {
  createRealAccount,
  getJson,
  postJson,
  registerRealUser,
} from './helpers/real-api';
import { AccountMasterDataResponseSchema } from '@tobu/contracts/master-data';
import { addMonthsToMonthKey } from '@tobu/contracts/calendar';

test.use({ storageState: { cookies: [], origins: [] } });

test('V13 real browser: pending links are reviewed before deactivation and remain unchanged', async ({
  page,
}) => {
  const user = await registerRealUser(page, 'V13 lifecycle owner');
  const { account } = await createRealAccount(
    page,
    user,
    'V13 lifecycle account',
  );
  const category = await postJson<{ _id: string }>(
    page,
    user,
    '/api/categories',
    { accountId: account._id, name: 'V13 lifecycle category' },
  );
  const master = AccountMasterDataResponseSchema.parse(
    await getJson(page, user, `/api/accounts/${account._id}/master-data`),
  );
  const currentMonth = master.account.calendar.currentMonth;
  const created = await postJson<{
    recurrence: { id: string; mutationVersion: number };
    occurrence: { parent: { id: string } };
  }>(page, user, `/api/accounts/${account._id}/recurrences`, {
    config: {
      title: 'Lifecycle pending bill',
      type: 'expense',
      expectedAmountMinor: 24500,
      categoryId: category._id,
      source: 'shared',
      paidByMemberId: null,
      startMonth: currentMonth,
      intervalMonths: 1,
      dayOfMonth: 12,
      notes: null,
    },
    currentChoice: 'create',
    commandId: randomUUID(),
  });
  const recurrenceId = new ObjectId(created.recurrence.id);
  const transactionId = new ObjectId(created.occurrence.parent.id);
  const accountId = new ObjectId(account._id);
  const uri = new URL(process.env['TEST_MONGODB_URI']!);
  expect(['localhost', '127.0.0.1', '[::1]']).toContain(uri.hostname);
  expect(uri.pathname).toMatch(/^\/tobu_test_[a-f0-9]{32}$/);
  const client = await new MongoClient(uri.toString()).connect();
  try {
    const transactionBefore = await client
      .db()
      .collection('transactions')
      .findOne({ _id: transactionId, accountId });
    const slotBefore = await client
      .db()
      .collection('recurrence_occurrences')
      .findOne({ accountId, recurrenceId, occurrenceKey: currentMonth });
    const revisionCount = await client
      .db()
      .collection('recurrence_revisions')
      .countDocuments({ recurrenceId });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(
      `/accounts/${account._id}/transactions?view=templates&preset=all`,
    );
    await expect(
      page.getByRole('heading', { name: 'Lifecycle pending bill' }),
    ).toBeVisible();
    await page.getByRole('button', { name: /^Aktionen für / }).click();
    await page
      .getByRole('menuitem', { name: 'Deaktivieren', exact: true })
      .click();
    const confirmation = page.getByRole('alertdialog', {
      name: 'Vorlage deaktivieren?',
    });
    const panel = page.getByRole('complementary', { name: 'Vorlagendetails' });
    const closeDetails = panel.getByRole('button', {
      name: 'Schließen',
      exact: true,
    });
    await expect(confirmation).toBeVisible();
    const pendingLink = confirmation.getByRole('link', {
      name: `${currentMonth} · Lifecycle pending bill`,
    });
    await expect(pendingLink).toBeVisible();
    expect(
      new URL(
        (await pendingLink.getAttribute('href'))!,
        'http://localhost',
      ).searchParams.get('transactionId'),
    ).toBe(transactionId.toHexString());

    await pendingLink.click();
    await expect(page).toHaveURL(
      new RegExp(`transactionId=${transactionId.toHexString()}`),
    );
    await expect(page.locator('#title')).toHaveValue('Lifecycle pending bill');
    await page.goBack();
    await expect(confirmation).toBeVisible();
    await confirmation
      .getByRole('button', { name: 'Abbrechen', exact: true })
      .click();
    await expect(confirmation).toBeHidden();
    expect(
      (
        await client
          .db()
          .collection('recurrence_roots')
          .findOne({ _id: recurrenceId })
      )?.isActive,
    ).toBe(true);

    await closeDetails.click();
    await page.getByRole('button', { name: /^Aktionen für / }).click();
    await page
      .getByRole('menuitem', { name: 'Deaktivieren', exact: true })
      .click();
    await expect(confirmation).toBeVisible();
    await confirmation
      .getByRole('button', { name: 'Vorlage deaktivieren', exact: true })
      .click();
    await expect(
      page
        .getByRole('complementary', { name: 'Vorlagendetails' })
        .getByText('Inaktiv', { exact: true }),
    ).toBeVisible();
    const root = await client
      .db()
      .collection('recurrence_roots')
      .findOne({ _id: recurrenceId });
    expect(root?.isActive).toBe(false);
    expect(root?.mutationVersion).toBe(2);
    expect(
      await client
        .db()
        .collection('recurrence_revisions')
        .countDocuments({ recurrenceId }),
    ).toBe(revisionCount);
    expect(
      await client
        .db()
        .collection('transactions')
        .findOne({ _id: transactionId, accountId }),
    ).toEqual(transactionBefore);
    expect(
      await client
        .db()
        .collection('recurrence_occurrences')
        .findOne({ accountId, recurrenceId, occurrenceKey: currentMonth }),
    ).toEqual(slotBefore);
    expect(
      await client.db().collection('events').countDocuments({
        accountId,
        code: 'recurrence.deactivated',
        'params.recurrenceId': recurrenceId.toHexString(),
      }),
    ).toBe(1);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
    await expect(confirmation).toBeHidden();
    await closeDetails.click();
    await expect(page).toHaveURL((url) =>
      url.pathname.endsWith('/transactions/recurrences'),
    );
    await page.getByRole('button', { name: 'Inaktiv', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Lifecycle pending bill' }),
    ).toBeVisible();
  } finally {
    await client.close();
  }
});

test('V13 real browser: stale activation stays disabled in flight and reports the conflict', async ({
  page,
}) => {
  const user = await registerRealUser(page, 'V13 stale lifecycle owner');
  const { account } = await createRealAccount(
    page,
    user,
    'V13 stale lifecycle account',
  );
  const category = await postJson<{ _id: string }>(
    page,
    user,
    '/api/categories',
    { accountId: account._id, name: 'V13 stale category' },
  );
  const accountPath = `/api/accounts/${account._id}`;
  const master = AccountMasterDataResponseSchema.parse(
    await getJson(page, user, `${accountPath}/master-data`),
  );
  const title = 'Lifecycle stale bill';
  const created = await postJson<{
    recurrence: { id: string; mutationVersion: number };
  }>(page, user, `${accountPath}/recurrences`, {
    config: {
      title,
      type: 'expense',
      expectedAmountMinor: 24500,
      categoryId: category._id,
      source: 'shared',
      paidByMemberId: null,
      startMonth: master.account.calendar.currentMonth,
      intervalMonths: 1,
      dayOfMonth: 12,
      notes: null,
    },
    currentChoice: 'create',
    commandId: randomUUID(),
  });
  const recurrenceId = new ObjectId(created.recurrence.id);
  const accountId = new ObjectId(account._id);
  const rootPath = `${accountPath}/recurrences/${created.recurrence.id}`;
  await postJson(
    page,
    user,
    `${rootPath}/deactivate`,
    {
      expectedVersion: created.recurrence.mutationVersion,
      commandId: randomUUID(),
    },
    200,
  );
  const uri = new URL(process.env['TEST_MONGODB_URI']!);
  expect(['localhost', '127.0.0.1', '[::1]']).toContain(uri.hostname);
  expect(uri.pathname).toMatch(/^\/tobu_test_[a-f0-9]{32}$/);
  const client = await new MongoClient(uri.toString()).connect();
  try {
    await page.goto(
      `/accounts/${account._id}/transactions?view=templates&preset=inactive`,
    );
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await client
      .db()
      .collection('recurrence_roots')
      .updateOne({ _id: recurrenceId }, { $inc: { mutationVersion: 1 } });
    await page.getByRole('button', { name: /^Aktionen für / }).click();
    // Keep the real request in flight until the disabled-state assertion has run.
    let release: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(/\/activate$/, async (route) => {
      await held;
      await route.fallback();
    });
    try {
      await page
        .getByRole('menuitem', { name: 'Aktivieren', exact: true })
        .click();
      await page
        .getByRole('alertdialog', { name: 'Vorlage aktivieren?' })
        .getByRole('button', { name: 'Aktivieren', exact: true })
        .click();
      await page.getByRole('button', { name: /^Aktionen für / }).click();
      await expect(
        page.getByRole('menuitem', { name: 'Wird gespeichert …' }),
      ).toBeDisabled();
      const response = page.waitForResponse(
        (result) =>
          result.request().method() === 'POST' &&
          new URL(result.url()).pathname === `${rootPath}/activate`,
      );
      release?.();
      expect((await response).status()).toBe(409);
    } finally {
      release?.();
    }
    await page.unroute(/\/activate$/);
    await expect(page.getByRole('alert')).toContainText(
      'zwischenzeitlich geändert',
    );
    const conflictedRoot = await client
      .db()
      .collection('recurrence_roots')
      .findOne({ _id: recurrenceId });
    expect(conflictedRoot?.isActive).toBe(false);
    expect(conflictedRoot?.mutationVersion).toBe(3);
    expect(
      await client.db().collection('events').countDocuments({
        accountId,
        code: 'recurrence.activated',
        'params.recurrenceId': recurrenceId.toHexString(),
      }),
    ).toBe(0);
  } finally {
    await client.close();
  }
});

test('V13 real browser: activation requires an explicit current-month choice', async ({
  page,
}, testInfo) => {
  const user = await registerRealUser(page, 'V13 activation choice owner');
  const { account } = await createRealAccount(
    page,
    user,
    'V13 activation choice account',
  );
  const base = `/api/accounts/${account._id}`;
  const category = await postJson<{ _id: string }>(
    page,
    user,
    '/api/categories',
    {
      accountId: account._id,
      name: 'V13 activation choice category',
    },
  );
  const current = AccountMasterDataResponseSchema.parse(
    await getJson(page, user, `${base}/master-data`),
  ).account.calendar.currentMonth;
  const created = await postJson<{
    recurrence: {
      id: string;
      mutationVersion: number;
      currentRevision: { id: string };
    };
  }>(page, user, `${base}/recurrences`, {
    config: {
      title: 'V13 activation choice template',
      type: 'expense',
      expectedAmountMinor: 1200,
      categoryId: category._id,
      source: 'shared',
      paidByMemberId: null,
      startMonth: addMonthsToMonthKey(current, 1),
      intervalMonths: 1,
      dayOfMonth: 12,
      notes: null,
    },
    commandId: randomUUID(),
  });
  const recurrence = created.recurrence;
  const root = `${base}/recurrences/${recurrence.id}`;
  await postJson(
    page,
    user,
    `${root}/deactivate`,
    {
      expectedVersion: recurrence.mutationVersion,
      commandId: randomUUID(),
    },
    200,
  );

  // Model an inactive template whose first due month has now arrived.
  const uri = new URL(process.env['TEST_MONGODB_URI']!);
  expect(['localhost', '127.0.0.1', '[::1]']).toContain(uri.hostname);
  expect(uri.pathname).toMatch(/^\/tobu_test_[a-f0-9]{32}$/);
  const client = await new MongoClient(uri.toString()).connect();
  try {
    const updated = await client
      .db()
      .collection('recurrence_revisions')
      .updateOne(
        {
          _id: new ObjectId(recurrence.currentRevision.id),
          accountId: new ObjectId(account._id),
          recurrenceId: new ObjectId(recurrence.id),
        },
        { $set: { 'config.startMonth': current } },
      );
    expect(updated.modifiedCount).toBe(1);
  } finally {
    await client.close();
  }

  const commands: { commandId: string; currentChoice?: string }[] = [];
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      new URL(request.url()).pathname === `${root}/activate`
    )
      commands.push(request.postDataJSON());
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    `/accounts/${account._id}/transactions/recurrences/${recurrence.id}?view=templates`,
  );
  const panel = page.getByRole('complementary', { name: 'Vorlagendetails' });
  const activate = panel.getByRole('button', {
    name: 'Aktivieren',
    exact: true,
  });
  const confirm = page.getByRole('alertdialog', {
    name: 'Vorlage aktivieren?',
  });
  await activate.click();
  const cancel = confirm.getByRole('button', { name: 'Abbrechen' });
  await expect(cancel).toBeFocused();
  await cancel.press('Escape');
  await expect(confirm).toBeHidden();
  await expect(activate).toBeFocused();
  expect(commands).toHaveLength(0);

  await activate.click();
  await confirm.getByRole('button', { name: 'Aktivieren' }).click();
  const choice = page.getByRole('dialog', {
    name: 'Buchung für den aktuellen Monat',
  });
  const submit = choice.getByRole('button', { name: 'Vorlage aktivieren' });
  await expect(choice).toBeVisible();
  await expect(submit).toBeDisabled();
  await page.screenshot({
    path: testInfo.outputPath('aktivierung-mobil.png'),
    animations: 'disabled',
  });
  await choice.getByRole('radio', { name: 'Diesen Monat aussetzen' }).check();
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/activate$/, async (route) => {
    await held;
    await route.fallback();
  });
  try {
    await submit.click();
    await expect(submit).toBeDisabled();
    await choice.press('Escape');
    await expect(choice).toBeVisible();
  } finally {
    release();
  }
  await expect(choice).toBeHidden();
  await expect(panel.getByText('Aktiv', { exact: true })).toBeVisible();
  await expect(
    panel.getByRole('button', { name: 'Deaktivieren', exact: true }),
  ).toBeFocused();
  expect(commands).toHaveLength(2);
  expect(commands[0]?.currentChoice).toBeUndefined();
  expect(commands[1]).toMatchObject({
    commandId: commands[0]?.commandId,
    currentChoice: 'skip',
  });
  const history = await getJson<{
    items: { occurrenceKey: string; resolution: string }[];
  }>(page, user, `${root}/history`);
  expect(history.items).toContainEqual(
    expect.objectContaining({ occurrenceKey: current, resolution: 'skipped' }),
  );
});

test('V13 real browser: a delayed pending preview cannot cross an account switch', async ({
  page,
}) => {
  const user = await registerRealUser(page, 'V13 preview isolation owner');
  const accountA = await createRealAccount(
    page,
    user,
    'V13 preview isolation account A',
  );
  const accountB = await createRealAccount(
    page,
    user,
    'V13 preview isolation account B',
  );
  const categoryA = await postJson<{ _id: string }>(
    page,
    user,
    '/api/categories',
    { accountId: accountA.account._id, name: 'V13 category A' },
  );
  const categoryB = await postJson<{ _id: string }>(
    page,
    user,
    '/api/categories',
    { accountId: accountB.account._id, name: 'V13 category B' },
  );
  const masterA = AccountMasterDataResponseSchema.parse(
    await getJson(
      page,
      user,
      `/api/accounts/${accountA.account._id}/master-data`,
    ),
  );
  const currentMonth = masterA.account.calendar.currentMonth;
  const [year, month] = currentMonth.split('-').map(Number);
  const nextMonth =
    month === 12
      ? `${year + 1}-01`
      : `${year}-${String(month + 1).padStart(2, '0')}`;
  const pending = await postJson<{
    recurrence: { id: string };
  }>(page, user, `/api/accounts/${accountA.account._id}/recurrences`, {
    config: {
      title: 'Account A private pending title',
      type: 'expense',
      expectedAmountMinor: 1100,
      categoryId: categoryA._id,
      source: 'shared',
      paidByMemberId: null,
      startMonth: currentMonth,
      intervalMonths: 1,
      dayOfMonth: null,
      notes: null,
    },
    currentChoice: 'create',
    commandId: randomUUID(),
  });
  const empty = await postJson<{ recurrence: { id: string } }>(
    page,
    user,
    `/api/accounts/${accountB.account._id}/recurrences`,
    {
      config: {
        title: 'Account B future template',
        type: 'expense',
        expectedAmountMinor: 2200,
        categoryId: categoryB._id,
        source: 'shared',
        paidByMemberId: null,
        startMonth: nextMonth,
        intervalMonths: 1,
        dayOfMonth: null,
        notes: null,
      },
      commandId: randomUUID(),
    },
  );

  let releasePending!: () => void;
  let signalPendingStarted!: () => void;
  const pendingStarted = new Promise<void>((resolve) => {
    signalPendingStarted = resolve;
  });
  const releaseGate = new Promise<void>((resolve) => {
    releasePending = resolve;
  });
  const previewPath = `/api/accounts/${accountA.account._id}/recurrences/${pending.recurrence.id}/history`;
  await page.route(
    (url) =>
      url.pathname === previewPath &&
      url.searchParams.get('status') === 'pending',
    async (route) => {
      signalPendingStarted();
      await releaseGate;
      await route.fallback();
    },
  );

  try {
    await page.goto(
      `/accounts/${accountA.account._id}/transactions/recurrences/${pending.recurrence.id}?view=templates&lifecycle=deactivate`,
    );
    await pendingStarted;
    const accountBUrl = `/accounts/${accountB.account._id}/transactions/recurrences/${empty.recurrence.id}?view=templates&lifecycle=deactivate`;
    await page.evaluate((url) => {
      window.history.pushState({}, '', url);
      window.dispatchEvent(
        new PopStateEvent('popstate', { state: window.history.state }),
      );
    }, accountBUrl);

    const confirmation = page.getByRole('alertdialog', {
      name: 'Vorlage deaktivieren?',
    });
    await expect(
      page
        .getByRole('complementary', { name: 'Vorlagendetails' })
        .getByRole('heading', { name: 'Account B future template' }),
    ).toBeVisible();
    await expect(confirmation).toContainText(
      'Für diese Vorlage gibt es derzeit keine offenen Buchungen.',
    );

    const pendingResponse = page.waitForResponse(
      (response) =>
        response.url().includes(previewPath) &&
        response.url().includes('status=pending'),
    );
    releasePending();
    await pendingResponse;
    await expect(confirmation).toContainText(
      'Für diese Vorlage gibt es derzeit keine offenen Buchungen.',
    );
    await expect(confirmation).not.toContainText(
      'Account A private pending title',
    );
    await confirmation
      .getByRole('button', { name: 'Abbrechen', exact: true })
      .click();
    await expect(confirmation).not.toBeVisible();
  } finally {
    releasePending();
    await page.unroute((url) => url.pathname === previewPath);
  }
});
