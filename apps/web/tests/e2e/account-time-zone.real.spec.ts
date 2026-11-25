import { MongoClient, ObjectId } from 'mongodb';
import { randomUUID } from 'node:crypto';
import { test, expect } from './helpers/test-fixture';
import { registerRealUser, postJson, getJson } from './helpers/real-api';
import { MutationProofRequiredSchema } from '@tobu/contracts/creation-proof';
import type {
  AccountCalendar,
  ChangeAccountTimeZone,
} from '@tobu/contracts/account-time-zone';

test.use({
  storageState: { cookies: [], origins: [] },
  timezoneId: 'Pacific/Auckland',
});
function isolatedClient() {
  const uri = new URL(process.env['TEST_MONGODB_URI']!);
  expect(['localhost', '127.0.0.1', '[::1]']).toContain(uri.hostname);
  expect(uri.pathname).toMatch(/^\/tobu_test_[a-f0-9]{32}$/);
  return new MongoClient(uri.toString()).connect();
}

test('P04 real owner save and lost reply recovery', async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && /NG\d{4,5}/.test(message.text()))
      errors.push(message.text());
  });
  const user = await registerRealUser(page, 'P04 browser owner');
  const a = await postJson<{ _id: string }>(page, user, '/api/accounts', {
    name: 'P04 Berlin',
  });
  const client = await isolatedClient();
  try {
    await page.goto(`/accounts/${a._id}/manage/master-data`);
    const section = page.locator('tbf-account-time-zone-settings');
    const select = page.getByLabel('Neue Kontozeitzone', { exact: true });
    await expect(section).toContainText('Aktuell: Europe/Berlin');
    await select.selectOption('America/New_York');
    const bodies: ChangeAccountTimeZone[] = [];
    const proofs: string[] = [];
    let dropped = false;
    const path = `/api/accounts/${a._id}/time-zone`;
    await page.route(`**${path}`, async (route) => {
      const request = route.request();
      bodies.push(request.postDataJSON());
      const proof = request.headers()['x-tobu-mutation'];
      if (proof) proofs.push(proof);
      const response = await route.fetch(); // Real authentication, proof negotiation and Mongo commit.
      if (response.status() === 200 && !dropped) {
        dropped = true;
        await route.abort('connectionreset'); // Lose only the already committed response.
      } else await route.fulfill({ response });
    });
    await page
      .getByRole('button', { name: 'Zeitzone speichern', exact: true })
      .click();
    await expect(section.getByRole('status')).toContainText(
      'Speichern nicht bestätigt',
    );
    await expect(select).toBeDisabled();
    await page.reload();
    await expect(select).toBeDisabled();
    const replay = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === path && response.status() === 200,
    );
    await page
      .getByRole('button', { name: 'Zeitzone speichern', exact: true })
      .click();
    await replay;
    await expect(page.getByTestId('pending-account-zone')).toContainText(
      'America/New_York',
    );
    await expect(select).toBeEnabled();
    expect(dropped).toBe(true);
    expect(bodies.length).toBeGreaterThanOrEqual(3); // 428, signed write, signed readback.
    for (const body of bodies) expect(body).toEqual(bodies[0]);
    expect(proofs.length).toBeGreaterThanOrEqual(2);
    expect(new Set(proofs).size).toBe(1);
    const events = client.db().collection('events');
    expect(
      await events.countDocuments({
        accountId: new ObjectId(a._id),
        code: 'account.timezone.changed',
      }),
    ).toBe(1);
    const saved = await getJson<{ calendar: AccountCalendar }>(
      page,
      user,
      `/api/accounts/${a._id}`,
    );
    await expect(section).toContainText(saved.calendar.currentMonth);
    await page.screenshot({
      path: testInfo.outputPath('account-zone-owner.png'),
      fullPage: true,
    });
    expect(errors).toEqual([]);
  } finally {
    await client.close();
  }
});

test('P04 real account isolation, keyboard/mobile and read-only member', async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && /NG\d{4,5}/.test(message.text()))
      errors.push(message.text());
  });
  const user = await registerRealUser(page, 'P04 mobile owner');
  const a = await postJson<{ _id: string }>(page, user, '/api/accounts', {
    name: 'P04 mobile Berlin',
  });
  const b = await postJson<{ _id: string }>(page, user, '/api/accounts', {
    name: 'P04 Tokyo',
    timeZone: 'Asia/Tokyo',
  });
  const { calendar } = await getJson<{ calendar: AccountCalendar }>(
    page,
    user,
    `/api/accounts/${a._id}`,
  );
  const path = `/api/accounts/${a._id}/time-zone`;
  const data = {
    timeZone: 'America/New_York',
    expectedVersion: calendar.zone.accountVersion,
    commandId: randomUUID(),
  };
  const challenge = await page.request.post(path, {
    headers: user.headers,
    data,
  });
  expect(challenge.status(), await challenge.text()).toBe(428);
  const proof = MutationProofRequiredSchema.parse(await challenge.json());
  const pending = await page.request.post(path, {
    headers: { ...user.headers, 'X-Tobu-Mutation': proof.mutationProof },
    data,
  });
  expect(pending.status(), await pending.text()).toBe(200);
  const client = await isolatedClient();
  try {
    const section = page.locator('tbf-account-time-zone-settings');
    const select = page.getByLabel('Neue Kontozeitzone', { exact: true });
    await page.goto(`/accounts/${a._id}/manage/master-data`);
    await expect(page.getByTestId('pending-account-zone')).toContainText(
      'America/New_York',
    );
    await page.goto(`/accounts/${b._id}/manage/master-data`);
    await expect(section).toContainText('Aktuell: Asia/Tokyo');
    await expect(select).toHaveValue('Asia/Tokyo');
    await expect(page.getByTestId('pending-account-zone')).toHaveCount(0);
    await page.goto(`/accounts/${a._id}/manage/master-data`);
    await page.setViewportSize({ width: 390, height: 844 });
    const header = page
      .locator('p-accordion-header')
      .filter({ hasText: 'Account' });
    if (
      (await header.count()) &&
      (await header.getAttribute('aria-expanded')) === 'false'
    ) {
      await header.focus();
      await header.press('Enter');
    }
    await expect(select).toBeVisible();
    await select.focus();
    await expect(select).toBeFocused();
    await select.selectOption('Europe/Berlin');
    const cancelled = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === path && response.status() === 200,
    );
    const button = page.getByRole('button', {
      name: 'Zeitzone speichern',
      exact: true,
    });
    const reloaded = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
          `/api/accounts/${a._id}/master-data` && response.ok(),
    );
    await button.focus();
    await button.press('Enter');
    await cancelled;
    await reloaded;
    const reloadedHeader = page
      .locator('p-accordion-header')
      .filter({ hasText: 'Account' });
    if (
      (await reloadedHeader.count()) &&
      (await reloadedHeader.getAttribute('aria-expanded')) === 'false'
    )
      await reloadedHeader.click();
    await expect(select).toBeVisible();
    await expect(select).toBeEnabled();
    await expect(select).toHaveValue('Europe/Berlin');
    await expect(page.getByTestId('pending-account-zone')).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath('account-zone-owner-mobile.png'),
      fullPage: true,
    });
    // Isolated role fixture: no production authorization bypass or foreign database.
    await client
      .db()
      .collection('accounts')
      .updateOne(
        { _id: new ObjectId(a._id) },
        { $set: { 'members.$[].role': 'member' } },
      );
    await page.reload();
    const memberHeader = page
      .locator('p-accordion-header')
      .filter({ hasText: 'Account' });
    if (
      (await memberHeader.count()) &&
      (await memberHeader.getAttribute('aria-expanded')) === 'false'
    )
      await memberHeader.click();
    await expect(
      section.getByRole('heading', { name: 'Kontozeitzone' }),
    ).toBeVisible();
    await expect(select).toHaveCount(0);
    await expect(button).toHaveCount(0);
    await page.screenshot({
      path: testInfo.outputPath('account-zone-member-mobile.png'),
      fullPage: true,
    });
    expect(errors).toEqual([]);
  } finally {
    await client.close();
  }
});
