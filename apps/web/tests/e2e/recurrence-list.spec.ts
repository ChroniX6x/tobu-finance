import type { AccountMasterDataResponse } from '@tobu/contracts/master-data';
import { DateTime } from 'luxon';
import {
  fulfillMockJson,
  expect,
  test,
  type Page,
} from './helpers/test-fixture';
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
    fulfillMockJson(route, { json: masterData }),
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
    lastExecutionDate: '2026-11-18T00:00:00.000Z',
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
        return fulfillMockJson(route, {
          json: pageResponse(
            url.searchParams.get('status') === 'pending' ? [] : historyItems,
            url.searchParams.get('cursor'),
            'history',
          ),
        });
      if (path.endsWith(`/${recurrenceId}/revisions`))
        return fulfillMockJson(route, {
          json: pageResponse(
            revisions,
            url.searchParams.get('cursor'),
            'revisions',
          ),
        });
      if (path.endsWith(`/${recurrenceId}`))
        return fulfillMockJson(route, { json: detail });
      const q = url.searchParams.get('q')?.toLowerCase();
      const items =
        !q ||
        listItem.recurrence.currentRevision.config.title
          .toLowerCase()
          .includes(q)
          ? [listItem]
          : [];
      return fulfillMockJson(route, {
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

test('V26 an expired token recovers the edit form after refreshing the session', async ({
  page,
}) => {
  await mockRecurrenceList(page);
  let expired = false;
  await page.route(
    `**/api/accounts/${ACCOUNT_ID}/recurrences/${recurrenceId}`,
    (route) => {
      if (expired) return route.fallback();
      expired = true;
      return fulfillMockJson(route, {
        status: 401,
        json: { message: 'Expired token' },
      });
    },
  );
  await page.goto(`${templatesPath}/recurrences/${recurrenceId}/edit`);
  await expect(page.getByLabel('Titel *')).toHaveValue('Miete');
  expect(expired).toBe(true);
});

for (const width of [1440, 800, 390]) {
  test(`V26 keyboard navigation and edit layout at ${width}px`, async ({
    page,
  }, testInfo) => {
    await mockRecurrenceList(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${templatesPath}?${templateFilters}`);
    const row = page.getByRole('button', { name: 'Miete', exact: true });
    await row.press('Enter');
    const detail = page.getByRole('complementary', { name: 'Vorlagendetails' });
    await expect(
      detail.getByRole('button', { name: 'Schließen' }),
    ).toBeFocused();
    await detail.getByRole('button', { name: 'Vorlage bearbeiten' }).click();
    await expect(page.getByLabel('Titel *')).toHaveValue('Miete');
    if (width === 1440) {
      await expect(page.getByRole('radio', { name: 'Ausgabe' })).toBeChecked();
      const kind = page.getByRole('group', { name: 'Art *' });
      const expense = await kind
        .getByText('Ausgabe', { exact: true })
        .boundingBox();
      const income = await kind
        .getByText('Einnahme', { exact: true })
        .boundingBox();
      expect(expense?.y).toBe(income?.y);
      expect(income?.x).toBeGreaterThan(expense!.x);
      await page
        .getByRole('radio', { name: 'Privat bezahlt oder empfangen' })
        .check();
      await expect(page.getByLabel('Zahlendes Mitglied *')).toBeVisible();
      await page.getByRole('radio', { name: 'Gemeinschaftskonto' }).check();
      await expect(page.getByLabel('Zahlendes Mitglied *')).toHaveCount(0);
      const interval = page.getByRole('combobox', {
        name: 'Wiederholungsintervall *',
      });
      await interval.click();
      await page.getByRole('option', { name: 'Benutzerdefiniert' }).click();
      const custom = page.getByLabel('Alle X Monate *');
      await custom.fill('601');
      await expect(custom).toHaveAttribute('aria-invalid', 'true');
      await expect(custom).toHaveAccessibleDescription(
        'Gib eine ganze Zahl zwischen 1 und 600 ein.',
      );
      await expect(
        page.getByRole('button', { name: 'Änderungen speichern' }),
      ).toBeDisabled();
      await interval.click();
      await page
        .getByRole('option', { name: 'Monatlich', exact: true })
        .click();
      await expect(custom).toHaveCount(0);
      await page.screenshot({
        path: testInfo.outputPath('v26-form-desktop-final.png'),
      });
    }
    const group = page.locator('.card.fields').first();
    expect(
      await group.evaluate(
        (node) => getComputedStyle(node).gridTemplateColumns.split(' ').length,
      ),
    ).toBe(width <= 720 ? 1 : 2);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.getByRole('button', { name: 'Abbrechen' }).click();
    await detail.getByRole('button', { name: 'Schließen' }).click();
    await expect(detail).toHaveCount(0);
    await expect(row).toHaveCount(1);
    await expect(row).toBeFocused();
    if (width === 1440) {
      await expect(page.locator('html')).toHaveClass(/app-dark/);
      await page.screenshot({
        path: testInfo.outputPath('vorlagen-dunkel.png'),
      });
      await page.locator('.config-button').click();
      const settings = page.locator('.layout-config-sidebar');
      await settings
        .getByRole('button', { name: 'Light', exact: true })
        .click();
      await expect(page.locator('html')).not.toHaveClass(/app-dark/);
      await settings.locator('.p-drawer-close-button').click();
      await expect(settings).toBeHidden();
      await expect(row).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath('vorlagen-hell.png') });
    }
    if (width === 390) {
      // Capture after navigation because resetting page scale can retain a pan offset.
      const zoom = await page.context().newCDPSession(page);
      await zoom.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
      await expect
        .poll(() => page.evaluate(() => window.visualViewport?.scale))
        .toBe(2);
      await page.screenshot({ path: testInfo.outputPath('v26-list-zoom.png') });
    }
  });
}

for (const { status, text } of [
  { status: 403, text: 'Du hast keine Berechtigung' },
  { status: 404, text: 'ist nicht mehr verfügbar' },
]) {
  test(`V26 edit read error ${status} shows a safe message and retry`, async ({
    page,
  }) => {
    await mockRecurrenceList(page);
    await page.route(
      `**/api/accounts/${ACCOUNT_ID}/recurrences/${recurrenceId}`,
      (route) =>
        fulfillMockJson(route, {
          status,
          json: { message: 'Internal fixture text' },
        }),
    );
    await page.goto(`${templatesPath}/recurrences/${recurrenceId}/edit`);
    await expect(page.getByRole('alert')).toContainText(text);
    await expect(page.getByRole('alert')).not.toContainText(
      'Internal fixture text',
    );
    await expect(
      page.getByRole('button', { name: 'Erneut versuchen' }),
    ).toBeVisible();
    await expect(page.getByLabel('Titel *')).toHaveCount(0);
  });
}

for (const { status, text } of [
  { status: 409, text: 'zwischenzeitlich geändert' },
  { status: 422, text: 'Die Angaben konnten nicht übernommen werden' },
  { status: 0, text: 'Verbindung unterbrochen' },
]) {
  test(`V26 edit save error ${status} keeps the draft`, async ({ page }) => {
    await mockRecurrenceList(page);
    await page.route(
      `**/api/accounts/${ACCOUNT_ID}/recurrences/${recurrenceId}`,
      (route) => {
        if (route.request().method() !== 'PATCH') return route.fallback();
        if (status === 0) return route.abort('internetdisconnected');
        return fulfillMockJson(route, {
          status,
          json: { code: status === 409 ? 'VERSION_STALE' : 'VALIDATION_ERROR' },
        });
      },
    );
    await page.goto(
      `${templatesPath}/recurrences/${recurrenceId}/edit?${templateFilters}`,
    );
    const title = page.getByLabel('Titel *');
    await title.fill('Miete Entwurf');
    const currentChoice = page.getByRole('radio', {
      name: /Diesen Monat aussetzen/,
    });
    if (await currentChoice.isVisible()) await currentChoice.check();
    const save = page.getByRole('button', { name: 'Änderungen speichern' });
    await save.click();
    await expect(page.getByRole('alert')).toContainText(text);
    await expect(title).toHaveValue('Miete Entwurf');
    if (status === 409) {
      await expect(save).toBeDisabled();
      await expect(
        page.getByRole('button', { name: 'Aktuellen Stand neu laden' }),
      ).toBeVisible();
    } else await expect(save).toBeEnabled();
  });
}

for (const form of [
  {
    name: 'create',
    path: `/accounts/${ACCOUNT_ID}/recurrences/create`,
    heading: 'Buchungsvorlage anlegen',
  },
  {
    name: 'edit',
    path: `${templatesPath}/recurrences/${recurrenceId}/edit`,
    heading: 'Vorlage bearbeiten',
  },
]) {
  test(`template form layout in both themes: ${form.name}`, async ({
    page,
  }, testInfo) => {
    await mockRecurrenceList(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(form.path);
    await expect(
      page.getByRole('heading', { name: form.heading, exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Vorschau der nächsten Termine' }),
    ).toBeVisible();
    const formFields = page.locator('form.form-grid');
    const capture = async (theme: string) => {
      for (const [size, width] of [
        ['desktop', 1440],
        ['mobil', 390],
      ] as const) {
        await page.setViewportSize({ width, height: 900 });
        await expect
          .poll(() =>
            formFields.evaluate(
              (element) => element.scrollWidth - element.clientWidth,
            ),
          )
          .toBeLessThanOrEqual(1);
        await page.screenshot({
          fullPage: true,
          path: testInfo.outputPath(`form-${form.name}-${size}-${theme}.png`),
        });
      }
    };

    await expect(page.locator('html')).toHaveClass(/app-dark/);
    await capture('dunkel');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator('.config-button').click();
    const settings = page.locator('.layout-config-sidebar');
    await settings.getByRole('button', { name: 'Light', exact: true }).click();
    await expect(page.locator('html')).not.toHaveClass(/app-dark/);
    await settings.locator('.p-drawer-close-button').click();
    await expect(settings).toBeHidden();
    await capture('hell');
  });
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
  await expect(page.getByText('2 offene Buchungen')).toBeVisible();
  await expect(page.getByText('1 offene Aufgabe')).toBeVisible();
  const lastExecution = page.locator('.item-last-execution');
  await expect(
    lastExecution.getByText('Letzte Ausführung', { exact: true }),
  ).toBeVisible();
  await expect(
    lastExecution.getByText('18.11.2026', { exact: true }),
  ).toBeVisible();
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
  await expect(page.getByRole('tab', { name: /Buchungen$/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page
    .locator('footer')
    .getByRole('button', { name: 'Abbrechen' })
    .click();
  await expect(page).toHaveURL(/transactions\/recurrences(?:\?|$)/);
  await expect(page.getByLabel('Titel suchen')).toHaveValue('Miete');
  await expect(page.getByRole('heading', { name: 'Miete' })).toBeVisible();
  await page.getByRole('tab', { name: 'Transaktionen' }).click();
  await expect(page).toHaveURL(/transactions\?.*q=Miete/);
  await page.getByRole('tab', { name: 'Vorlagen' }).click();
  await expect(page).toHaveURL(/transactions\/recurrences\?.*q=Miete/);
  await expect(page.getByLabel('Titel suchen')).toHaveValue('Miete');
  const amount = await page
    .locator('.recurrence-item .item-amount')
    .boundingBox();
  expect(amount).not.toBeNull();
  if (!amount) throw new Error('Vorlagenbetrag ist nicht sichtbar');
  await page.mouse.click(
    amount.x + amount.width / 2,
    amount.y + amount.height / 2,
  );
  await expect(
    page.getByRole('complementary', { name: 'Vorlagendetails' }),
  ).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Vorlagen' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('detail overview keeps data aligned in both themes and viewport sizes', async ({
  page,
}, testInfo) => {
  await mockRecurrenceList(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(
    `${templatesPath}/recurrences/${recurrenceId}?${templateFilters}`,
  );
  const detail = page.getByRole('complementary', { name: 'Vorlagendetails' });
  await expect(detail.getByRole('heading', { name: 'Miete' })).toBeVisible();
  await expect(
    detail.getByRole('region', { name: 'Stammdaten' }),
  ).toContainText('Zahlungsquelle');
  await expect(
    detail.getByRole('region', { name: 'Nächste Termine' }),
  ).toContainText('Virtuell geplant');
  await expect(
    detail.getByRole('region', { name: 'Letzte Ausführungen' }),
  ).toContainText('Ausgesetzt');

  const capture = async (theme: string) => {
    for (const [size, width] of [
      ['desktop', 1440],
      ['mobil', 390],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      await expect
        .poll(() =>
          detail
            .locator('.recurrence-detail')
            .evaluate((element) => element.scrollWidth - element.clientWidth),
        )
        .toBeLessThanOrEqual(1);
      await page.screenshot({
        path: testInfo.outputPath(`detail-${size}-${theme}.png`),
      });
    }
  };

  await expect(page.locator('html')).toHaveClass(/app-dark/);
  await capture('dunkel');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('.config-button').click();
  const settings = page.locator('.layout-config-sidebar');
  await settings.getByRole('button', { name: 'Light', exact: true }).click();
  await expect(page.locator('html')).not.toHaveClass(/app-dark/);
  await settings.locator('.p-drawer-close-button').click();
  await expect(settings).toBeHidden();
  await capture('hell');
});

for (const view of [
  { route: 'history', heading: 'Vorlagenverlauf' },
  { route: 'revisions', heading: 'Versionshistorie' },
] as const) {
  test(`V11 mock browser: ${view.route} layout in both themes`, async ({
    page,
  }, testInfo) => {
    await mockRecurrenceList(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(
      `${templatesPath}/recurrences/${recurrenceId}/${view.route}?${templateFilters}`,
    );
    const detail = page
      .getByRole('complementary', { name: 'Vorlagendetails' })
      .locator('.recurrence-detail');
    await expect(
      detail.getByRole('heading', { name: view.heading }),
    ).toBeVisible();
    const capture = async (theme: string) => {
      for (const [size, width] of [
        ['desktop', 1440],
        ['mobil', 390],
      ] as const) {
        await page.setViewportSize({ width, height: 900 });
        await expect
          .poll(() =>
            detail.evaluate(
              (element) => element.scrollWidth - element.clientWidth,
            ),
          )
          .toBeLessThanOrEqual(1);
        await page.screenshot({
          path: testInfo.outputPath(`${view.route}-${size}-${theme}.png`),
          animations: 'disabled',
        });
      }
    };
    await expect(page.locator('html')).toHaveClass(/app-dark/);
    await capture('dunkel');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator('.config-button').click();
    const settings = page.locator('.layout-config-sidebar');
    await settings.getByRole('button', { name: 'Light', exact: true }).click();
    await settings.locator('.p-drawer-close-button').click();
    await expect(settings).toBeHidden();
    await expect(page.locator('html')).not.toHaveClass(/app-dark/);
    await capture('hell');
  });
}

test('V11 mock browser: list opens the detail and pages through occurrence history', async ({
  page,
}) => {
  const historyItems = await mockRecurrenceList(page);
  await page.goto(`${templatesPath}?${templateFilters}`);
  const rowActions = page.getByRole('button', { name: 'Aktionen für Miete' });
  await expect(rowActions).toHaveAttribute('aria-label', 'Aktionen für Miete');
  await rowActions.click();
  await page.getByRole('menuitem', { name: 'Details anzeigen' }).click();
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
  const history = page.getByRole('region', { name: 'Vorlagenverlauf' });
  await history.getByLabel('Von Monat').fill('2026-11');
  await history.getByLabel('Bis Monat').fill('2026-10');
  await history.getByRole('button', { name: 'Filter anwenden' }).click();
  await expect(history.getByRole('alert')).toContainText('gültigen Zeitraum');
  await history.getByRole('button', { name: 'Filter zurücksetzen' }).click();
  await expect(history).toHaveCount(1);
  await expect(history.getByLabel('Von Monat')).toHaveValue('');
  await expect(history.getByLabel('Bis Monat')).toHaveValue('');
  await expect(history.getByRole('alert')).toHaveCount(0);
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
  await page.getByRole('button', { name: 'Schließen' }).click();
  await expect(page).toHaveURL(/transactions\/recurrences(?:\?|$)/);
  await expect(detailPanel).toHaveCount(0);
  const search = page.getByRole('searchbox', { name: 'Titel suchen' });
  await expect(search).toHaveCount(1);
  await expect(search).toHaveValue('Miete');
  await expect(page.getByRole('heading', { name: 'Miete' })).toBeVisible();
});
