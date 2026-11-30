import type { AccountMasterDataResponse } from '@tobu/contracts/master-data';
import { DateTime } from 'luxon';
import { expect, test, type Page } from './helpers/test-fixture';
import {
  ACCOUNT_ID,
  CAT_1_ID,
  MEMBER_1_ID,
  mockAccount,
  mockCategories,
  mockMembers,
  mockTransactionsPageRoutes,
} from './helpers/mocks';

const recurrenceId = '500000000000000000000001';
const templatesPath = `/accounts/${ACCOUNT_ID}/transactions`;
const templateFilters = 'view=templates&preset=all&q=Miete&sort=title';

async function mockRecurrenceList(page: Page) {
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
  const skippedOccurrence = {
    id: '500000000000000000000003',
    accountId: ACCOUNT_ID,
    recurrenceId,
    occurrenceKey: '2026-11',
    sourceRevisionId: revisionId,
    resolution: 'skipped' as const,
    parent: null,
  };
  const detail = {
    recurrence: listItem.recurrence,
    callerRole: 'owner' as const,
    pendingCount: listItem.pendingCount,
    openTaskCount: listItem.openTaskCount,
    nextDue: listItem.nextDue,
    recent: [skippedOccurrence],
    upcoming: [
      {
        occurrenceKey: '2026-11',
        dayOfMonth: null,
        expectedAmountMinor: 85000,
        state: 'skipped' as const,
      },
      {
        occurrenceKey: '2026-12',
        dayOfMonth: null,
        expectedAmountMinor: 85000,
        state: 'planned' as const,
      },
      {
        occurrenceKey: '2027-01',
        dayOfMonth: null,
        expectedAmountMinor: 85000,
        state: 'planned' as const,
      },
    ],
  };
  const occurrenceIdPrefix = skippedOccurrence.id.slice(0, 22);
  const historyItems = Array.from({ length: 41 }, (_, index) => ({
    ...skippedOccurrence,
    id: `${occurrenceIdPrefix}${index.toString(16).padStart(2, '0')}`,
    occurrenceKey: DateTime.fromISO(`${mockAccount.calendar.currentMonth}-01`, {
      zone: 'utc',
    })
      .minus({ months: index })
      .toFormat('yyyy-MM'),
  }));
  const revisionIdPrefix = revisionId.slice(0, 22);
  const revisions = Array.from({ length: 41 }, (_, index) => ({
    ...listItem.recurrence.currentRevision,
    id: `${revisionIdPrefix}${(index + 1).toString(16).padStart(2, '0')}`,
    ordinal: 41 - index,
  }));
  const pageResponse = <T>(
    items: T[],
    cursor: string | null,
    prefix: 'history' | 'revisions',
  ) => {
    const offset = cursor ? Number(cursor.slice(1)) : 0;
    const previousOffset = Math.max(0, offset - 20);
    return {
      items: items.slice(offset, offset + 20),
      previousCursor:
        offset > 0 && (prefix === 'history' || previousOffset > 0)
          ? `${prefix === 'history' ? 'h' : 'r'}${previousOffset}`
          : null,
      nextCursor:
        offset + 20 < items.length
          ? `${prefix === 'history' ? 'h' : 'r'}${offset + 20}`
          : null,
    };
  };
  await page.route(
    `**/api/accounts/${ACCOUNT_ID}/recurrences**`,
    async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      if (path.endsWith(`/${recurrenceId}/history`))
        return route.fulfill({
          json: pageResponse(
            historyItems,
            url.searchParams.get('cursor'),
            'history',
          ),
        });
      if (path.endsWith(`/${recurrenceId}/revisions`))
        return route.fulfill({
          json: pageResponse(
            revisions,
            url.searchParams.get('cursor'),
            'revisions',
          ),
        });
      if (path.endsWith(`/${recurrenceId}`))
        return route.fulfill({ json: detail });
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

  return historyItems;
}

test('V11 mock browser: list filters and canceling creation keep the list state', async ({
  page,
}) => {
  await mockRecurrenceList(page);
  await page.goto(
    `${templatesPath}?view=templates&preset=unsupported&q=Miete&sort=title`,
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

test('V11 mock browser: list opens the detail and pages through occurrence history', async ({
  page,
}) => {
  const historyItems = await mockRecurrenceList(page);
  await page.goto(`${templatesPath}?${templateFilters}`);
  const rowActions = page.locator('.item-menu summary');
  await expect(rowActions).toHaveAttribute('aria-label', 'Aktionen für Miete');
  await rowActions.click();
  await page.getByRole('button', { name: 'Details anzeigen' }).click();
  await expect(page).toHaveURL(
    new RegExp(`/transactions/recurrences/${recurrenceId}`),
  );
  await expect(
    page
      .locator('.detail-panel')
      .getByRole('heading', { name: 'Miete', exact: true }),
  ).toBeVisible();
  const detailPanel = page.locator('.detail-panel');
  await expect(
    page.getByRole('region', { name: 'Nächste Termine' }),
  ).toContainText('Reine Vorschau');
  await expect(
    page
      .getByRole('region', { name: 'Nächste Termine' })
      .getByText('Ausgesetzt', { exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole('region', { name: 'Stammdaten' })
      .getByText('2026-01', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Alle anzeigen' }).click();
  await expect(page).toHaveURL(
    new RegExp(`/transactions/recurrences/${recurrenceId}/history`),
  );
  await expect(
    detailPanel.getByRole('heading', { name: 'Vorlagenverlauf' }),
  ).toBeVisible();
  const historyPages = page.getByRole('navigation', { name: 'Verlaufsseiten' });
  await historyPages.getByRole('button', { name: 'Weiter' }).click();
  await expect(page.getByText(historyItems[20]!.occurrenceKey)).toBeVisible();
  await historyPages.getByRole('button', { name: 'Weiter' }).click();
  await expect(page.getByText(historyItems[40]!.occurrenceKey)).toBeVisible();
  await page.goBack();
  await expect(page.getByText(historyItems[20]!.occurrenceKey)).toBeVisible();
  await historyPages.getByRole('button', { name: 'Zurück' }).click();
  await expect(page.getByText(historyItems[0]!.occurrenceKey)).toBeVisible();
});

test('V11 mock browser: version pages, overview and list preserve navigation state', async ({
  page,
}) => {
  await mockRecurrenceList(page);
  await page.goto(
    `${templatesPath}/recurrences/${recurrenceId}/history?${templateFilters}`,
  );
  const detailPanel = page.locator('.detail-panel');
  await page.getByRole('button', { name: 'Versionen' }).click();
  await expect(page).toHaveURL(
    new RegExp(`/transactions/recurrences/${recurrenceId}/revisions`),
  );
  await expect(
    detailPanel.getByRole('heading', { name: 'Versionshistorie' }),
  ).toBeVisible();
  const revisionPages = page.getByRole('navigation', {
    name: 'Versionsseiten',
  });
  await revisionPages.getByRole('button', { name: 'Weiter' }).click();
  await expect(page.getByText('Version 21')).toBeVisible();
  await revisionPages.getByRole('button', { name: 'Weiter' }).click();
  await expect(page.getByText('Version 1')).toBeVisible();
  await page.goBack();
  await expect(page.getByText('Version 21')).toBeVisible();
  await revisionPages.getByRole('button', { name: 'Zurück' }).click();
  await expect(page.getByText('Version 41')).toBeVisible();
  await page.getByRole('button', { name: 'Übersicht' }).click();
  await expect(
    detailPanel.getByRole('region', { name: 'Stammdaten' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Zurück zur Liste' }).click();
  await expect(page).toHaveURL(/transactions\?.*view=templates/);
  await expect(page.getByLabel('Titel suchen')).toHaveValue('Miete');
  await expect(page.getByRole('heading', { name: 'Miete' })).toBeVisible();
});
