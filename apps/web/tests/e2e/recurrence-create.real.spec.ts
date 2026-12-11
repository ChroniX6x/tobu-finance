import { RecurrenceMutationResultSchema } from '@tobu/contracts/recurrences';
import { MongoClient, ObjectId } from 'mongodb';
import { DateTime } from 'luxon';
import { AccountMasterDataResponseSchema } from '@tobu/contracts/master-data';
import {
  capturedApiJson,
  fulfillCapturedApiResponse,
  test,
  expect,
} from './helpers/test-fixture';
import {
  createRealAccount,
  postJson,
  registerRealUser,
} from './helpers/real-api';

test.use({ storageState: { cookies: [], origins: [] } });

test('V08 real browser: category quick-create preserves draft and creates current occurrence', async ({
  page,
}) => {
  const angularErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && /NG\d{4,5}/.test(message.text()))
      angularErrors.push(message.text());
  });
  const user = await registerRealUser(page, 'V08 create owner');
  const { account } = await createRealAccount(page, user, 'V08 create account');
  const uri = new URL(process.env['TEST_MONGODB_URI']!);
  expect(['localhost', '127.0.0.1', '[::1]']).toContain(uri.hostname);
  expect(uri.pathname).toMatch(/^\/tobu_test_[a-f0-9]{32}$/);
  const client = await new MongoClient(uri.toString()).connect();
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/accounts/${account._id}/recurrences/create`);
    await expect(
      page.getByRole('heading', { name: 'Buchungsvorlage anlegen' }),
    ).toBeVisible();
    await page.getByLabel('Bezeichnung *').fill('Browser rent');
    await page.getByRole('button', { name: 'Kategorie hinzufügen' }).click();
    await page.getByLabel('Name *').last().fill('Browser quick category');
    const categoryResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/categories' &&
        response.status() === 201,
    );
    await page.getByRole('button', { name: 'Kategorie anlegen' }).click();
    expect((await categoryResponse).status()).toBe(201);
    await expect(page.getByLabel('Bezeichnung *')).toHaveValue('Browser rent');
    await expect(
      page.getByRole('combobox', { name: 'Kategorie *' }),
    ).toContainText('Browser quick category');
    await page.locator('#rec-amount').fill('1250.00');
    await page
      .getByRole('radio', { name: /Buchung für diesen Monat erzeugen/ })
      .check();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() =>
        page
          .locator('.card.fields')
          .first()
          .evaluate(
            (element) =>
              getComputedStyle(element).gridTemplateColumns.trim().split(/\s+/)
                .length,
          ),
      )
      .toBe(1);
    const created = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
          `/api/accounts/${account._id}/recurrences` &&
        response.request().method() === 'POST' &&
        response.status() === 201,
    );
    await page.getByRole('button', { name: 'Vorlage anlegen' }).click();
    const result = RecurrenceMutationResultSchema.parse(
      await capturedApiJson(await created),
    );
    expect(result.recurrence.currentRevision.config.title).toBe('Browser rent');
    expect(result.occurrence?.resolution).toBe('generated');
    await expect(
      page.getByRole('heading', { name: 'Vorlage angelegt' }),
    ).toBeVisible();

    const db = client.db();
    const recurrenceId = new ObjectId(result.recurrence.id);
    const roots = await db
      .collection('recurrence_roots')
      .find({ _id: recurrenceId })
      .toArray();
    expect(roots).toHaveLength(1);
    expect(
      await db
        .collection('recurrence_occurrences')
        .countDocuments({ recurrenceId, resolution: 'generated' }),
    ).toBe(1);
    const transaction = await db
      .collection('transactions')
      .findOne({ 'provenance.generatedFrom.recurrenceId': recurrenceId });
    expect(transaction?.notes ?? null).toBeNull();
    expect(
      await db.collection('events').countDocuments({
        accountId: new ObjectId(account._id),
        'params.recurrenceId': result.recurrence.id,
      }),
    ).toBe(2);
    await expect(
      page.getByRole('heading', { name: 'Vorlage angelegt' }),
    ).toBeVisible();
    expect(angularErrors).toEqual([]);
  } finally {
    await client.close();
  }
});

test('V08 real browser: reused create route resets and writes only for the selected account', async ({
  page,
}) => {
  const user = await registerRealUser(page, 'V08 account switch owner');
  const first = await createRealAccount(page, user, 'V08 first account');
  const second = await createRealAccount(page, user, 'V08 second account');
  const firstCategory = await postJson<{ _id: string }>(
    page,
    user,
    '/api/categories',
    { accountId: first.account._id, name: 'First-only category' },
  );
  const secondCategory = await postJson<{ _id: string }>(
    page,
    user,
    '/api/categories',
    { accountId: second.account._id, name: 'Second-only category' },
  );
  const uri = new URL(process.env['TEST_MONGODB_URI']!);
  expect(['localhost', '127.0.0.1', '[::1]']).toContain(uri.hostname);
  expect(uri.pathname).toMatch(/^\/tobu_test_[a-f0-9]{32}$/);
  const client = await new MongoClient(uri.toString()).connect();
  try {
    const postPaths: string[] = [];
    page.on('request', (request) => {
      if (
        request.method() === 'POST' &&
        /^\/api\/accounts\/[^/]+\/recurrences$/.test(
          new URL(request.url()).pathname,
        )
      )
        postPaths.push(new URL(request.url()).pathname);
    });

    let releaseFirstPost!: () => void;
    let markFirstPostStarted!: () => void;
    let markFirstPostCompleted!: () => void;
    const firstPostStarted = new Promise<void>((resolve) => {
      markFirstPostStarted = resolve;
    });
    const firstPostCompleted = new Promise<void>((resolve) => {
      markFirstPostCompleted = resolve;
    });
    const firstPostGate = new Promise<void>((resolve) => {
      releaseFirstPost = resolve;
    });
    await page.route(
      `**/api/accounts/${first.account._id}/recurrences`,
      async (route) => {
        markFirstPostStarted();
        await firstPostGate;
        const response = await route.fetch();
        await route.fulfill({ response });
        markFirstPostCompleted();
      },
    );

    await page.goto(`/accounts/${first.account._id}/recurrences/create`);
    await expect(page.locator('#rec-title')).toBeVisible();
    await page.getByLabel('Bezeichnung *').fill('Draft from first account');
    await page.getByRole('combobox', { name: 'Kategorie *' }).click();
    await page.getByRole('option', { name: 'First-only category' }).click();
    await page.locator('#rec-amount').fill('10.00');
    await page.getByRole('radio', { name: /Diesen Monat aussetzen/ }).check();
    const firstCreated = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
          `/api/accounts/${first.account._id}/recurrences` &&
        response.request().method() === 'POST' &&
        response.status() === 201,
    );
    await page.getByRole('button', { name: 'Vorlage anlegen' }).click();
    await firstPostStarted;

    const target = `/accounts/${second.account._id}/recurrences/create`;
    page.once('dialog', async (dialog) => {
      expect(dialog.message()).toContain('Ungespeicherte Änderungen');
      await dialog.accept();
    });
    await page.evaluate((url) => {
      window.history.pushState({}, '', url);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, target);
    await expect(page).toHaveURL(
      new RegExp(`${second.account._id}/recurrences/create$`),
    );
    await expect(page.locator('#rec-title')).toBeVisible();
    await expect(page.getByLabel('Bezeichnung *')).toHaveValue('');
    await expect(
      page.getByRole('combobox', { name: 'Kategorie *' }),
    ).not.toContainText('First-only category');
    await page.getByLabel('Bezeichnung *').fill('Draft from second account');
    await page.getByRole('combobox', { name: 'Kategorie *' }).click();
    await page.getByRole('option', { name: 'Second-only category' }).click();
    await page.locator('#rec-amount').fill('25.00');
    await page.getByRole('radio', { name: /Diesen Monat aussetzen/ }).check();

    let releaseSecondPost!: () => void;
    let markSecondPostStarted!: () => void;
    const secondPostStarted = new Promise<void>((resolve) => {
      markSecondPostStarted = resolve;
    });
    const secondPostGate = new Promise<void>((resolve) => {
      releaseSecondPost = resolve;
    });
    await page.route(
      `**/api/accounts/${second.account._id}/recurrences`,
      async (route) => {
        markSecondPostStarted();
        await secondPostGate;
        await route.fallback();
      },
    );
    const secondCreated = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
          `/api/accounts/${second.account._id}/recurrences` &&
        response.request().method() === 'POST' &&
        response.status() === 201,
    );
    await page.getByRole('button', { name: 'Vorlage anlegen' }).click();
    await secondPostStarted;

    releaseFirstPost();
    const firstResult = RecurrenceMutationResultSchema.parse(
      await capturedApiJson(await firstCreated),
    );
    await firstPostCompleted;
    await page.evaluate(
      () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
    );
    expect(firstResult.recurrence.currentRevision.config.categoryId).toBe(
      firstCategory._id,
    );
    await expect(
      page.getByRole('button', { name: 'Vorlage anlegen' }),
    ).toBeDisabled();

    releaseSecondPost();
    const result = RecurrenceMutationResultSchema.parse(
      await capturedApiJson(await secondCreated),
    );
    expect(result.recurrence.currentRevision.config.categoryId).toBe(
      secondCategory._id,
    );
    expect(postPaths).toEqual([
      `/api/accounts/${first.account._id}/recurrences`,
      `/api/accounts/${second.account._id}/recurrences`,
    ]);
    const db = client.db();
    expect(
      await db
        .collection('recurrence_roots')
        .countDocuments({ accountId: new ObjectId(first.account._id) }),
    ).toBe(1);
    expect(
      await db
        .collection('recurrence_roots')
        .countDocuments({ accountId: new ObjectId(second.account._id) }),
    ).toBe(1);
    expect(firstCategory._id).not.toBe(secondCategory._id);
  } finally {
    await client.close();
  }
});

test('V08 real browser: an old category request cannot unlock the new account dialog', async ({
  page,
}) => {
  const user = await registerRealUser(page, 'V08 category switch owner');
  const first = await createRealAccount(page, user, 'V08 category first');
  const second = await createRealAccount(page, user, 'V08 category second');

  let releaseFirst!: () => void;
  let markFirstStarted!: () => void;
  let markFirstCompleted!: () => void;
  const firstStarted = new Promise<void>((resolve) => {
    markFirstStarted = resolve;
  });
  const firstCompleted = new Promise<void>((resolve) => {
    markFirstCompleted = resolve;
  });
  const firstGate = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  let releaseSecond!: () => void;
  let markSecondStarted!: () => void;
  const secondStarted = new Promise<void>((resolve) => {
    markSecondStarted = resolve;
  });
  const secondGate = new Promise<void>((resolve) => {
    releaseSecond = resolve;
  });

  await page.route('**/api/categories', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.fallback();
      return;
    }
    const rawBody: unknown = JSON.parse(route.request().postData() ?? '{}');
    const accountId =
      typeof rawBody === 'object' &&
      rawBody !== null &&
      'accountId' in rawBody &&
      typeof rawBody.accountId === 'string'
        ? rawBody.accountId
        : null;
    if (accountId === first.account._id) {
      markFirstStarted();
      await firstGate;
      const response = await route.fetch();
      await route.fulfill({ response });
      markFirstCompleted();
      return;
    }
    if (accountId === second.account._id) {
      markSecondStarted();
      await secondGate;
      await route.fallback();
      return;
    }
    await route.fallback();
  });

  await page.goto(`/accounts/${first.account._id}/recurrences/create`);
  await expect(page.locator('#rec-title')).toBeVisible();
  await page.getByRole('button', { name: 'Kategorie hinzufügen' }).click();
  await page.getByLabel('Name *').last().fill('First pending category');
  const firstCreated = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/categories' &&
      response.request().method() === 'POST' &&
      response.status() === 201,
  );
  await page.getByRole('button', { name: 'Kategorie anlegen' }).click();
  await firstStarted;

  const target = `/accounts/${second.account._id}/recurrences/create`;
  await page.evaluate((url) => {
    window.history.pushState({}, '', url);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, target);
  await expect(page).toHaveURL(
    new RegExp(`${second.account._id}/recurrences/create$`),
  );
  await page.getByRole('button', { name: 'Kategorie hinzufügen' }).click();
  await page.getByLabel('Name *').last().fill('Second pending category');
  const secondCreated = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/categories' &&
      response.request().method() === 'POST' &&
      response.status() === 201,
  );
  await page.getByRole('button', { name: 'Kategorie anlegen' }).click();
  await secondStarted;

  releaseFirst();
  await firstCreated;
  await firstCompleted;
  await page.evaluate(
    () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
  );
  await expect(
    page.getByRole('button', { name: 'Kategorie anlegen' }),
  ).toBeDisabled();

  releaseSecond();
  await secondCreated;
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    page.getByRole('combobox', { name: 'Kategorie *' }),
  ).toContainText('Second pending category');
});

test('V08 real browser: save refreshes the authoritative account month before asking for a current choice', async ({
  page,
}) => {
  const user = await registerRealUser(page, 'V08 month refresh owner');
  const { account } = await createRealAccount(
    page,
    user,
    'V08 month refresh account',
  );
  const category = await postJson<{ _id: string }>(
    page,
    user,
    '/api/categories',
    { accountId: account._id, name: 'Month refresh category' },
  );
  let masterReads = 0;
  let actualMonth: string | null = null;
  await page.route(
    `**/api/accounts/${account._id}/master-data`,
    async (route) => {
      const response = await route.fetch();
      const body = AccountMasterDataResponseSchema.parse(await response.json());
      const responseCurrentMonth = body.account.calendar.currentMonth;
      actualMonth = responseCurrentMonth;
      if (masterReads++ === 0) {
        body.account.calendar.currentMonth = DateTime.fromFormat(
          responseCurrentMonth,
          'yyyy-MM',
          { zone: 'utc' },
        )
          .minus({ months: 1 })
          .toFormat('yyyy-MM');
      }
      await fulfillCapturedApiResponse(route, response, JSON.stringify(body));
    },
  );

  await page.goto(`/accounts/${account._id}/recurrences/create`);
  await expect(page.locator('#rec-title')).toBeVisible();
  if (!actualMonth) throw new Error('Expected account month from master data');
  const currentAccountMonth = actualMonth;
  await page.getByLabel('Bezeichnung *').fill('Boundary invoice');
  await page.getByLabel('Startmonat *').fill(currentAccountMonth);
  const interval = page.getByRole('combobox', {
    name: 'Wiederholungsintervall *',
  });
  await interval.click();
  await page.getByRole('option', { name: 'Alle 2 Monate' }).click();
  await expect(page.getByLabel('Alle X Monate *')).toHaveCount(0);
  await interval.click();
  await page.getByRole('option', { name: 'Benutzerdefiniert' }).click();
  await expect(page.getByLabel('Alle X Monate *')).toHaveValue('2');
  await page.getByRole('combobox', { name: 'Kategorie *' }).click();
  await page.getByRole('option', { name: 'Month refresh category' }).click();
  await page.locator('#rec-amount').fill('15.00');
  await expect(
    page.getByRole('radio', { name: /Diesen Monat aussetzen/ }),
  ).toHaveCount(0);
  await page.locator('#rec-amount').press('Tab');
  await expect(
    page.getByRole('button', { name: 'Vorlage anlegen' }),
  ).toBeEnabled();
  await page.getByRole('button', { name: 'Vorlage anlegen' }).click();
  await expect(
    page.getByText(/Der aktuelle Monat ist inzwischen fällig/),
  ).toBeVisible();
  await expect(
    page.getByRole('radio', { name: /Diesen Monat aussetzen/ }),
  ).toBeVisible();
  expect(masterReads).toBeGreaterThanOrEqual(2);
  await expect
    .poll(() =>
      page.evaluate(() => document.querySelectorAll('#rec-title').length),
    )
    .toBe(1);

  const created = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname ===
        `/api/accounts/${account._id}/recurrences` &&
      response.request().method() === 'POST' &&
      response.status() === 201,
  );
  await page.getByRole('radio', { name: /Diesen Monat aussetzen/ }).check();
  await page.getByRole('button', { name: 'Vorlage anlegen' }).click();
  const result = RecurrenceMutationResultSchema.parse(
    await capturedApiJson(await created),
  );
  expect(result.occurrence?.resolution).toBe('skipped');
  expect(result.recurrence.currentRevision.config.categoryId).toBe(
    category._id,
  );
});
