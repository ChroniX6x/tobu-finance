import { AccountMasterDataResponseSchema } from '@tobu/contracts/master-data';
import { MongoClient, ObjectId } from 'mongodb';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { capturedApiJson, test, expect } from './helpers/test-fixture';
import {
  registerRealUser,
  createRealAccount,
  postJson,
} from './helpers/real-api';

test.use({ storageState: { cookies: [], origins: [] } });
test.afterEach(async ({ page }, info) => {
  if (info.status === info.expectedStatus) return;
  console.log(
    'P02 DOM diagnostic',
    JSON.stringify(
      await page.evaluate(() => {
        const describe = (element: Element) => ({
          tag: element.tagName,
          class: element.className,
          style: element.getAttribute('style'),
          display: getComputedStyle(element).display,
          visibility: getComputedStyle(element).visibility,
          rect: element.getBoundingClientRect().toJSON(),
          parents: Array.from(
            (function* () {
              let parent = element.parentElement;
              while (parent) {
                yield parent;
                parent = parent.parentElement;
              }
            })(),
          )
            .slice(0, 9)
            .map((parent) => ({
              tag: parent.tagName,
              class: parent.className,
              style: parent.getAttribute('style'),
              visibility: getComputedStyle(parent).visibility,
            })),
        });
        return {
          pages: Array.from(
            document.querySelectorAll('tbf-master-data-page'),
          ).map(describe),
          sections: Array.from(
            document.querySelectorAll(
              'tbf-category-master-section, tbf-account-master-section',
            ),
          ).map(describe),
          panels: Array.from(
            document.querySelectorAll('p-accordion-panel, p-motion'),
          ).map(describe),
        };
      }),
    ),
  );
});
for (const role of ['owner', 'member'] as const) {
  test(`P02 real master data ${role}: rendered actions, server policy and category create`, async ({
    page,
  }) => {
    const angularErrors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error' && /NG\d{4,5}/.test(message.text()))
        angularErrors.push(message.text());
    });
    const user = await registerRealUser(page, `P02 ${role}`);
    const { account, owner } = await createRealAccount(
      page,
      user,
      `P02 ${role}`,
    );
    const uri = new URL(process.env['TEST_MONGODB_URI']!);
    expect(['localhost', '127.0.0.1', '[::1]']).toContain(uri.hostname);
    expect(uri.pathname).toMatch(/^\/tobu_test_[a-f0-9]{32}$/);
    const client = await new MongoClient(uri.toString()).connect();
    try {
      const db = client.db();
      if (role === 'member') {
        const ownerPage = await page
          .context()
          .browser()!
          .newPage({ storageState: { cookies: [], origins: [] } });
        let ownerMember: { _id: string };
        try {
          const otherOwner = await registerRealUser(
            ownerPage,
            'P02 other owner',
          );
          ownerMember = await postJson(ownerPage, otherOwner, '/api/members', {
            name: 'Other registered owner',
            userId: otherOwner.userId,
          });
        } finally {
          await ownerPage.close();
        }
        await db
          .collection<{
            _id: ObjectId;
            members: { memberId: ObjectId; role: 'owner' | 'member' }[];
          }>('accounts')
          .updateOne(
            { _id: new ObjectId(account._id) },
            {
              $set: {
                members: [
                  { memberId: new ObjectId(owner._id), role: 'member' },
                  { memberId: new ObjectId(ownerMember._id), role: 'owner' },
                ],
              },
            },
          );
      }
      const master = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname ===
            `/api/accounts/${account._id}/master-data` && response.ok(),
      );
      await page.goto(`/accounts/${account._id}/manage/master-data`);
      expect(
        AccountMasterDataResponseSchema.parse(
          await capturedApiJson(await master),
        ).account.callerRole,
      ).toBe(role);
      const section = page.locator('tbf-account-master-section');
      if (role === 'owner') {
        await section.getByRole('button', { name: /Bearbeiten$/ }).click();
        const input = section.locator('input').first();
        await input.fill('P02 renamed');
        const saved = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname ===
              `/api/accounts/${account._id}` &&
            response.request().method() === 'PATCH' &&
            response.status() !== 428,
        );
        await section.getByRole('button', { name: /Speichern$/ }).click();
        expect((await saved).status()).toBe(200);
        await expect(
          section.getByText('P02 renamed', { exact: true }),
        ).toBeVisible();
        await page
          .getByRole('button', { name: /Mitglied hinzufügen$/ })
          .click();
        await expect(page.locator('#mem-name')).toBeVisible();
        await expect(
          page.locator('.p-drawer:visible').getByRole('combobox'),
        ).toBeVisible();
        await page.locator('#mem-name').fill('P02 guest member');
        const memberAdded = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname ===
              `/api/accounts/${account._id}/members` &&
            response.request().method() === 'POST' &&
            response.status() !== 428,
        );
        await page.getByRole('button', { name: /Hinzufügen$/ }).click();
        expect((await memberAdded).status()).toBe(200);
        await expect(
          page.getByText('P02 guest member', { exact: true }),
        ).toBeVisible();
      } else {
        await expect(
          section.getByRole('button', { name: /Bearbeiten$/ }),
        ).toHaveCount(0);
        await expect(
          page.getByRole('button', {
            name: /Mitglied hinzufügen$/,
          }),
        ).toHaveCount(0);
        await expect(
          page.getByRole('button', {
            name: /Mitglied bearbeiten$/,
          }),
        ).toHaveCount(0);
        const snapshot = async () =>
          JSON.stringify(
            await Promise.all(
              ['accounts', 'members', 'categories', 'events'].map(
                async (name) => [
                  name,
                  await db.collection(name).find().sort({ _id: 1 }).toArray(),
                ],
              ),
            ),
          );
        const before = await snapshot();
        const denied = await page.request.patch(
          `/api/accounts/${account._id}`,
          { headers: user.headers, data: { name: 'forbidden' } },
        );
        expect(denied.status()).toBe(403);
        expect(await snapshot()).toBe(before);
      }
      const createCategory = page.getByRole('button', {
        name: /Kategorie hinzufügen$/,
      });
      await expect(createCategory).toHaveCount(1);
      await createCategory.click();
      await page.locator('#cat-name').fill(`P02 ${role} category`);
      const category = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === '/api/categories' &&
          response.status() === 201,
      );
      await page.getByRole('button', { name: /Hinzufügen$/ }).click();
      await category;
      await expect(
        page.getByText(`P02 ${role} category`, { exact: true }),
      ).toBeVisible();
      const output = resolve('../../docs/agents/runs/P02-evidence');
      await mkdir(output, { recursive: true });
      await page.screenshot({
        path: resolve(output, `master-data-${role}.png`),
        fullPage: true,
      });
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(section).toBeVisible();
      await expect(
        section.getByRole('button', { name: /Bearbeiten$/ }),
      ).toHaveCount(role === 'owner' ? 1 : 0);
      const categoriesHeader = page
        .locator('p-accordion-header')
        .filter({ hasText: 'Kategorien' });
      await expect(categoriesHeader).toHaveAttribute('aria-expanded', 'false');
      await categoriesHeader.focus();
      await categoriesHeader.press('Enter');
      await expect(categoriesHeader).toHaveAttribute('aria-expanded', 'true');
      const categoryButton = page.getByRole('button', {
        name: /Kategorie hinzufügen$/,
      });
      await categoryButton.focus();
      await categoryButton.press('Enter');
      await expect(page.locator('#cat-name')).toBeVisible();
      await page.getByRole('button', { name: /Abbrechen$/ }).click();
      await expect(page.locator('.p-drawer:visible')).toHaveCount(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: resolve(output, `master-data-${role}-mobile.png`),
        fullPage: true,
      });
      expect(angularErrors).toEqual([]);
    } finally {
      await client.close();
    }
  });
}
