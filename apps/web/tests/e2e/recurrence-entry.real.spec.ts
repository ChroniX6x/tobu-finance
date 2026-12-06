import { MongoClient, ObjectId } from 'mongodb';
import { capturedApiText, test, expect } from './helpers/test-fixture';
import {
  getJson,
  postJson,
  createRealAccount,
  registerRealUser,
} from './helpers/real-api';
import { AccountMasterDataResponseSchema } from '@tobu/contracts/master-data';

test.use({ storageState: { cookies: [], origins: [] } });

test('V09 real browser: account entry ensures CURRENT before reads, reports partial outcomes, and isolates account changes', async ({
  page,
}) => {
  const user = await registerRealUser(page, 'V09 entry owner');
  const { account: accountA } = await createRealAccount(
    page,
    user,
    'V09 account A',
  );
  const { account: accountB } = await createRealAccount(
    page,
    user,
    'V09 account B',
  );
  const categoryA = await postJson<{ _id: string }>(
    page,
    user,
    '/api/categories',
    { accountId: accountA._id, name: 'V09 category A' },
  );
  const categoryB = await postJson<{ _id: string }>(
    page,
    user,
    '/api/categories',
    { accountId: accountB._id, name: 'V09 category B' },
  );
  const monthA = AccountMasterDataResponseSchema.parse(
    await getJson(page, user, `/api/accounts/${accountA._id}/master-data`),
  ).account.calendar.currentMonth;
  const monthB = AccountMasterDataResponseSchema.parse(
    await getJson(page, user, `/api/accounts/${accountB._id}/master-data`),
  ).account.calendar.currentMonth;
  const uri = new URL(process.env['TEST_MONGODB_URI']!);
  expect(['localhost', '127.0.0.1', '[::1]']).toContain(uri.hostname);
  expect(uri.pathname).toMatch(/^\/tobu_test_[a-f0-9]{32}$/);
  const client = await new MongoClient(uri.toString()).connect();

  const seed = async (
    accountId: string,
    categoryId: string,
    title: string,
    startMonth: string,
  ) => {
    const accountObjectId = new ObjectId(accountId);
    const recurrenceId = new ObjectId();
    const revisionId = new ObjectId();
    const timestamp = new Date();
    await client.db().collection('recurrence_roots').insertOne({
      _id: recurrenceId,
      accountId: accountObjectId,
      isActive: true,
      mutationVersion: 1,
      nextRevisionOrdinal: 2,
      currentRevisionId: revisionId,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    await client
      .db()
      .collection('recurrence_revisions')
      .insertOne({
        _id: revisionId,
        accountId: accountObjectId,
        recurrenceId,
        ordinal: 1,
        config: {
          title,
          type: 'expense',
          expectedAmountMinor: 4200,
          categoryId: new ObjectId(categoryId),
          source: 'shared',
          paidByMemberId: null,
          startMonth,
          intervalMonths: 1,
          dayOfMonth: null,
          notes: null,
        },
        actorUserId: new ObjectId(user.userId),
        createdAt: timestamp,
        discardedAt: null,
      });
    return recurrenceId;
  };

  const recurrenceA = await seed(
    accountA._id,
    categoryA._id,
    'A current bill',
    '2024-01',
  );
  await seed(
    accountA._id,
    new ObjectId().toHexString(),
    'A blocked bill',
    '2024-01',
  );
  const recurrenceB = await seed(
    accountB._id,
    categoryB._id,
    'B current bill',
    '2024-01',
  );
  const requestOrder: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.includes('/ensure-current') || path === '/api/transactions')
      requestOrder.push(`${request.method()} ${path}`);
  });

  try {
    const firstEnsure = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
          `/api/accounts/${accountA._id}/recurrences/ensure-current` &&
        response.request().method() === 'POST',
    );
    await page.goto(`/accounts/${accountA._id}/transactions`);
    const firstResponse = await firstEnsure;
    expect(firstResponse.status()).toBe(200);
    await expect(page.getByRole('alert')).toContainText(
      'nicht vollständig bestätigt',
    );
    await expect(page.getByText('A current bill')).toBeVisible();
    expect(
      requestOrder.findIndex((entry) => entry.includes('/ensure-current')),
    ).toBeGreaterThanOrEqual(0);
    expect(
      requestOrder.findIndex((entry) => entry.includes('/ensure-current')),
    ).toBeLessThan(
      requestOrder.findIndex((entry) => entry === `GET /api/transactions`),
    );

    const retry = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
          `/api/accounts/${accountA._id}/recurrences/ensure-current` &&
        response.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Erneut versuchen' }).click();
    expect((await retry).status()).toBe(200);
    await expect(page.getByRole('alert')).toContainText(
      'nicht vollständig bestätigt',
    );

    const accountAId = new ObjectId(accountA._id);
    const rowsA = await client
      .db()
      .collection('recurrence_occurrences')
      .find({ accountId: accountAId })
      .toArray();
    expect(rowsA).toHaveLength(1);
    expect(rowsA[0].recurrenceId.toHexString()).toBe(recurrenceA.toHexString());
    expect(rowsA[0].occurrenceKey).toBe(monthA);
    expect(
      await client.db().collection('transactions').countDocuments({
        accountId: accountAId,
        'provenance.currentAssignment.recurrenceId': recurrenceA,
      }),
    ).toBe(1);
    const event = await client
      .db()
      .collection('events')
      .findOne({ accountId: accountAId, code: 'occurrence.generated' });
    expect(event?.actor).toEqual({ kind: 'system' });
    expect(event?.trigger).toEqual({
      kind: 'account_open',
      initiatedByUserId: user.userId,
    });

    const switchEnsure = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
          `/api/accounts/${accountB._id}/recurrences/ensure-current` &&
        response.request().method() === 'POST',
    );
    const switchOverview = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
          `/api/accounts/${accountB._id}/overview` &&
        response.request().method() === 'GET',
    );
    await page.evaluate(async (target) => {
      const debug = (
        window as unknown as { ng: { getComponent(element: Element): unknown } }
      ).ng;
      const shellElement = document.querySelector('tbf-account-shell')!;
      const leafElement = document.querySelector('tbf-transactions-page')!;
      const shell = debug.getComponent(shellElement) as {
        router: { navigateByUrl(url: string): Promise<boolean> };
      };
      const leaf = debug.getComponent(leafElement);
      if (!(await shell.router.navigateByUrl(target)))
        throw new Error('SPA account switch failed');
      if (
        debug.getComponent(shellElement) !== shell ||
        debug.getComponent(leafElement) !== leaf
      )
        throw new Error(
          'Expected the account shell and leaf route to be reused',
        );
    }, `/accounts/${accountB._id}/transactions`);
    expect((await switchEnsure).status()).toBe(200);
    await expect(page.getByText('B current bill')).toBeVisible();
    await expect(page.getByText('A current bill')).toHaveCount(0);
    expect(
      await client
        .db()
        .collection('transactions')
        .countDocuments({
          accountId: new ObjectId(accountB._id),
          'provenance.currentAssignment.recurrenceId': recurrenceB,
        }),
    ).toBe(1);

    // Keep the current document alive until the overview body is available to the contract checker.
    const overview = await switchOverview;
    expect(overview.status()).toBe(200);
    expect(await overview.finished()).toBeNull();
    expect((await capturedApiText(overview)).length).toBeGreaterThan(0);

    const reloadEnsure = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
          `/api/accounts/${accountB._id}/recurrences/ensure-current` &&
        response.request().method() === 'POST',
    );
    await page.reload();
    expect((await reloadEnsure).status()).toBe(200);
    expect(
      await client
        .db()
        .collection('recurrence_occurrences')
        .countDocuments({
          accountId: new ObjectId(accountB._id),
          recurrenceId: recurrenceB,
          occurrenceKey: monthB,
        }),
    ).toBe(1);
    expect(
      await client
        .db()
        .collection('events')
        .countDocuments({
          accountId: new ObjectId(accountB._id),
          code: 'occurrence.generated',
        }),
    ).toBe(1);
  } finally {
    await client.close();
  }
});
