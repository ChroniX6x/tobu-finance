import type { AccountMasterDataResponse } from '@tobu/contracts/master-data';
import { expect, test } from './helpers/test-fixture';
import {
  ACCOUNT_ID,
  CAT_1_ID,
  MEMBER_1_ID,
  mockAccount,
  mockCategories,
  mockMembers,
  mockTransactionsPageRoutes,
} from './helpers/mocks';

test('V10 mock browser: invalid URL recovers, filter chips and row details work, and creation restores the list state', async ({
  page,
}) => {
  await mockTransactionsPageRoutes(page, true, { listEnabled: true });
  const masterData: AccountMasterDataResponse = {
    account: {
      _id: ACCOUNT_ID,
      name: mockAccount.name,
      currency: 'EUR',
      calendar: mockAccount.calendar,
      memberCount: 2,
      callerRole: 'owner',
      settings: {
        dashboard: { historyMonths: 6, topKCategories: 5 },
        alerts: {
          lowBalanceForecastMinor: 100000,
          carryoverLargeMinor: 10000,
          stalenessDays: 30,
        },
      },
    },
    members: mockMembers.map((member, index) => ({
      memberId: member._id,
      name: member.name,
      email: member.email,
      avatar: null,
      role: index === 0 ? 'owner' : 'member',
      hasUserAccount: false,
      canRemoveFromAccount: false,
      canChangeRole: false,
      usageHints: [],
    })),
    categories: mockCategories.map((category) => ({
      categoryId: category._id,
      name: category.name,
      customSplit: [],
      hasCustomSplit: false,
      customSplitLabel: null,
      transactionCount: 0,
      recurrenceCount: 1,
      hasBudget: false,
      canDelete: false,
      usageHints: [],
    })),
    meta: {
      uncategorizedTransactionCount: 0,
      hasSingleMemberInfo: false,
      infoHints: [],
      warningHints: [],
    },
  };
  await page.route(`**/api/accounts/${ACCOUNT_ID}/master-data`, (route) =>
    route.fulfill({ json: masterData }),
  );
  const recurrenceId = '500000000000000000000001';
  const revisionId = '500000000000000000000002';
  const listItem = {
    recurrence: {
      id: recurrenceId,
      accountId: ACCOUNT_ID,
      isActive: true,
      mutationVersion: 1,
      nextRevisionOrdinal: 2,
      currentRevision: {
        id: revisionId,
        accountId: ACCOUNT_ID,
        recurrenceId,
        ordinal: 1,
        config: {
          title: 'Miete',
          type: 'expense' as const,
          expectedAmountMinor: 85000,
          categoryId: CAT_1_ID,
          source: 'shared' as const,
          paidByMemberId: null,
          startMonth: '2026-01',
          intervalMonths: 1,
          dayOfMonth: null,
          notes: null,
        },
        createdAt: '2026-01-01T10:00:00.000Z',
        actorUserId: MEMBER_1_ID,
        discardedAt: null,
      },
      createdAt: '2026-01-01T10:00:00.000Z',
      updatedAt: '2026-11-01T10:00:00.000Z',
    },
    pendingCount: 2,
    openTaskCount: 1,
    nextDue: {
      occurrenceKey: '2026-12',
      dayOfMonth: null,
      expectedAmountMinor: 85000,
      state: 'planned' as const,
    },
  };
  await page.route(
    `**/api/accounts/${ACCOUNT_ID}/recurrences**`,
    async (route) => {
      const url = new URL(route.request().url());
      const q = url.searchParams.get('q')?.toLowerCase();
      const items =
        !q ||
        listItem.recurrence.currentRevision.config.title
          .toLowerCase()
          .includes(q)
          ? [listItem]
          : [];
      return route.fulfill({
        json: {
          callerRole: 'owner',
          items,
          totalCount: items.length,
          previousCursor: null,
          nextCursor: null,
        },
      });
    },
  );

  await page.goto(
    `/accounts/${ACCOUNT_ID}/transactions?view=templates&preset=unsupported&q=Miete&sort=title`,
  );
  await expect(page.locator('.inline-error')).toContainText(
    'Filterwert war ungültig',
  );
  await page.getByRole('tab', { name: 'Vorlagen' }).click();
  await page.getByRole('button', { name: 'Alle', exact: true }).click();
  await expect(page.locator('.inline-error')).toHaveCount(0);
  await expect(
    page.getByRole('heading', { name: 'Buchungsvorlagen' }),
  ).toBeVisible();
  await expect(page.getByText('2 Pending')).toBeVisible();
  await expect(page.getByText('1 offene Aufgaben')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Aktive Filter' })).toContainText(
    'Titel: Miete',
  );
  const rowActions = page.locator('.item-menu summary');
  await expect(rowActions).toHaveAttribute('aria-label', 'Aktionen für Miete');
  await rowActions.click();
  await page.getByRole('button', { name: 'Details anzeigen' }).click();
  await expect(
    page.getByRole('region', { name: 'Details für Miete' }),
  ).toBeVisible();
  await expect(page.getByText('2026-01')).toBeVisible();
  await page.getByRole('button', { name: 'Titel: Miete entfernen' }).click();
  await expect(page).not.toHaveURL(/(?:\?|&)q=Miete(?:&|$)/);
  await page.getByLabel('Titel suchen').fill('Miete');
  await page.getByRole('button', { name: 'Filter anwenden' }).click();
  await expect(page).toHaveURL(/q=Miete/);
  await expect(page.getByRole('tab', { name: 'Vorlagen' })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  await page.getByRole('button', { name: 'Neue Vorlage' }).first().click();
  await expect(page).toHaveURL(/returnTo=recurrence-list/);
  await page
    .locator('footer')
    .getByRole('button', { name: 'Abbrechen' })
    .click();
  await expect(page).toHaveURL(/transactions\?.*view=templates/);
  await expect(page.getByLabel('Titel suchen')).toHaveValue('Miete');
  await expect(page.getByRole('heading', { name: 'Miete' })).toBeVisible();
});
