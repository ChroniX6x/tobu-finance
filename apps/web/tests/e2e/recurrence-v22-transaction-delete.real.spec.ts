import { randomUUID } from 'node:crypto';
import type { Page, Route } from '@playwright/test';
import { addMonthsToMonthKey } from '@tobu/contracts/calendar';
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

test.beforeEach(async ({ page }) => {
  await page.route(
    (url) =>
      url.pathname === '/api/transactions' ||
      /^\/api\/transactions\/[^/]+\/linked-delete-preview$/.test(url.pathname),
    (route) =>
      route.request().method() === 'GET'
        ? forwardValidatedApiResponse(route)
        : route.fallback(),
  );
});

async function setup(page: Page, historical = false) {
  const user = await registerRealUser(page, 'V22 booking owner');
  const { account } = await createRealAccount(page, user, 'V22 account');
  const base = `/api/accounts/${account._id}`;
  const route = `/accounts/${account._id}/transactions`;
  const category = await postJson<{ _id: string }>(
    page,
    user,
    '/api/categories',
    { accountId: account._id, name: 'Strom' },
  );
  const master = AccountMasterDataResponseSchema.parse(
    await getJson(page, user, `${base}/master-data`),
  );
  const current = master.account.calendar.currentMonth;
  const month = historical ? addMonthsToMonthKey(current, -1) : current;
  const template = await postJson<{ recurrence: { id: string } }>(
    page,
    user,
    `${base}/recurrences`,
    {
      config: {
        title: 'V22 Stromtermin',
        type: 'expense',
        expectedAmountMinor: 8000,
        categoryId: category._id,
        source: 'shared',
        paidByMemberId: null,
        startMonth: month,
        intervalMonths: 1,
        dayOfMonth: 14,
        notes: null,
      },
      currentChoice: 'create',
      commandId: randomUUID(),
    },
  );
  const make = (extra: Record<string, unknown> = {}) =>
    postJson<{ _id: string }>(page, user, '/api/transactions', {
      accountId: account._id,
      title: 'V22 Stromrechnung',
      type: 'expense',
      categoryId: category._id,
      isFromSharedAccount: true,
      status: 'booked',
      amountMinor: 9400,
      bookDate: `${month}-03T00:00:00.000Z`,
      ...extra,
    });
  const parent = await make();
  const child = await make({
    title: 'V22 Teilbuchung',
    parentTransactionId: parent._id,
    amountMinor: 450,
  });
  const root = `${base}/recurrences/${template.recurrence.id}`;
  const target = `${root}/occurrences/${month}`;
  const linkPreview = await getJson<{
    expectedVersion: number;
    proof: string;
    pending: object | null;
  }>(page, user, `${target}/link-preview?transactionId=${parent._id}`);
  await postJson(
    page,
    user,
    `${target}/link`,
    {
      commandId: randomUUID(),
      expectedVersion: linkPreview.expectedVersion,
      transactionId: parent._id,
      proof: linkPreview.proof,
      confirmPendingRemoval: !!linkPreview.pending,
    },
    200,
  );
  const transactionPath = `/api/transactions/${parent._id}`;
  const patchAmount = async (amountMinor: number) => {
    const request = { data: { amountMinor }, headers: user.headers };
    const challenge = await page.request.patch(transactionPath, request);
    expect(challenge.status(), await challenge.text()).toBe(428);
    const { mutationProof } = MutationProofRequiredSchema.parse(
      await challenge.json(),
    );
    const result = await page.request.patch(transactionPath, {
      ...request,
      headers: { ...user.headers, 'X-Tobu-Mutation': mutationProof },
    });
    expect(result.status(), await result.text()).toBe(200);
  };
  const readState = async () => {
    const [transactions, activity, history] = await Promise.all([
      getJson(page, user, `/api/transactions?accountId=${account._id}`),
      getJson(page, user, `${base}/activity`),
      getJson(page, user, `${root}/history`),
    ]);
    return { transactions, activity, history };
  };
  const pattern = (url: URL) => url.pathname === transactionPath;
  return { route, parent, child, pattern, readState, patchAmount, month };
}

function isCommittingDelete(route: Route): boolean {
  return (
    route.request().method() === 'DELETE' &&
    Boolean(route.request().headers()['x-tobu-mutation'])
  );
}

test('V22 keeps a cancelled or uncommitted delete intact and then releases the current slot', async ({
  page,
}) => {
  const { route, parent, child, pattern, readState } = await setup(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${route}?transactionId=${parent._id}`);
  const open = page.getByRole('link', { name: 'Buchung löschen', exact: true });
  await expect(open).toBeVisible();
  const before = await readState();
  await open.press('Enter');
  const consequences = page.getByRole('region', {
    name: 'Folgen der Löschung',
  });
  await expect(consequences).toContainText('1 Teilbuchungen');
  await expect(consequences).toContainText('V22 Stromtermin');
  await consequences.getByRole('link', { name: 'Abbrechen' }).press('Enter');
  await expect(open).toBeVisible();
  expect(await readState()).toEqual(before);
  await open.press('Enter');
  const confirm = page.getByRole('button', { name: 'Löschen bestätigen' });
  await expect(confirm).toBeDisabled();
  await page.route(pattern, async (route) => {
    if (isCommittingDelete(route)) await route.abort();
    else await route.continue();
  });
  await page.getByRole('radio', { name: 'Termin aussetzen' }).check();
  await confirm.press('Enter');
  await expect(page.getByRole('alert')).toContainText('noch nicht bestätigt');
  expect(await readState()).toEqual(before);
  await page.unroute(pattern);
  await page.getByRole('button', { name: 'Vorschau neu laden' }).click();
  await expect(confirm).toBeDisabled();
  await page.getByRole('radio', { name: 'Ohne Buchung freigeben' }).check();
  await confirm.press('Enter');
  await expect(page.getByText('Die Buchung wurde gelöscht.')).toBeVisible();
  const result = await readState();
  expect(JSON.stringify(result.transactions)).not.toContain(parent._id);
  expect(JSON.stringify(result.transactions)).not.toContain(child._id);
  expect(JSON.stringify(result.history)).toContain('intentionallyReleased');
  expect(
    JSON.stringify(result.activity).match(/"transaction\.deleted"/g),
  ).toHaveLength(1);
});

test('V22 refreshes a conflicted list deletion and verifies the commit after a lost response', async ({
  page,
}) => {
  const { route, parent, pattern, readState, patchAmount } = await setup(page);
  await page.goto(route);
  const row = page.getByRole('row').filter({ hasText: 'V22 Stromrechnung' });
  await row.getByRole('button', { name: 'Buchung löschen' }).click();
  const confirm = page.getByRole('button', { name: 'Löschen bestätigen' });
  let commits = 0;
  await page.route(pattern, async (route) => {
    if (!isCommittingDelete(route)) {
      await route.continue();
      return;
    }
    commits++;
    if (commits === 1) {
      await patchAmount(9750);
      await route.continue();
      return;
    }
    const committed = await route.fetch();
    expect(committed.status()).toBe(204);
    await route.abort();
  });
  await page.getByRole('radio', { name: 'Termin aussetzen' }).check();
  await confirm.click();
  await expect(page.getByRole('alert')).toContainText(
    'Stand hat sich geändert',
  );
  await expect(
    page.getByRole('region', { name: 'Folgen der Löschung' }),
  ).toContainText('97,50 EUR');
  await expect(confirm).toBeDisabled();
  await page.getByRole('radio', { name: 'Termin aussetzen' }).check();
  await confirm.click();
  await expect(page.getByText('Die Buchung wurde gelöscht.')).toBeVisible();
  expect(commits).toBe(2);
  const result = await readState();
  expect(JSON.stringify(result.transactions)).not.toContain(parent._id);
  expect(JSON.stringify(result.history)).toContain('skipped');
  expect(
    JSON.stringify(result.activity).match(/"transaction\.deleted"/g),
  ).toHaveLength(1);
});

test('V22 deletes a historical link without offering a current-slot decision', async ({
  page,
}) => {
  const { route, parent, month, readState } = await setup(page, true);
  await page.goto(`${route}?transactionId=${parent._id}`);
  await page
    .getByRole('link', { name: 'Buchung löschen', exact: true })
    .click();
  const preview = page.getByRole('region', { name: 'Folgen der Löschung' });
  await expect(preview).toContainText(month);
  await expect(preview.getByRole('radio')).toHaveCount(0);
  await preview.getByRole('button', { name: 'Löschen bestätigen' }).click();
  await expect(page.getByText('Die Buchung wurde gelöscht.')).toBeVisible();
  const result = await readState();
  expect(JSON.stringify(result.transactions)).not.toContain(parent._id);
  expect(JSON.stringify(result.history)).not.toContain(
    `"occurrenceKey":"${month}"`,
  );
});
