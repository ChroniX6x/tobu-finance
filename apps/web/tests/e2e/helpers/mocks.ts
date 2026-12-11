import type { Page } from '@playwright/test';
import { fulfillMockJson } from './test-fixture';
import {
  accountCalendarFixture,
  MOCK_ACCOUNT_INSTANT,
} from './account-calendar';
import type { AccountCalendar } from '@tobu/contracts/account-time-zone';
type CalendarSource = AccountCalendar | (() => AccountCalendar);
const resolveCalendar = (source: CalendarSource) =>
  typeof source === 'function' ? source() : source;

// ─── Shared mock IDs ────────────────────────────────────────────────────────
export const ACCOUNT_ID = '100000000000000000000001';
export const MEMBER_1_ID = '200000000000000000000001';
export const MEMBER_2_ID = '200000000000000000000002';
export const CAT_1_ID = '300000000000000000000001';
export const CAT_2_ID = '300000000000000000000002';

// ─── Shared mock data ────────────────────────────────────────────────────────
export const mockMembers = [
  {
    _id: MEMBER_1_ID,
    name: 'Caro',
    email: 'caro@example.com',
    userId: null,
    avatar: null,
  },
  {
    _id: MEMBER_2_ID,
    name: 'Tobi',
    email: 'tobi@example.com',
    userId: null,
    avatar: null,
  },
];

export const mockCategories = [
  {
    _id: CAT_1_ID,
    accountId: ACCOUNT_ID,
    name: 'Lebensmittel',
    customSplit: [],
  },
  { _id: CAT_2_ID, accountId: ACCOUNT_ID, name: 'Freizeit', customSplit: [] },
];

export const mockAccount = {
  calendar: accountCalendarFixture(),
  _id: ACCOUNT_ID,
  name: 'E2E Konto',
  currency: 'EUR',
  settings: {},
  members: [
    { memberId: MEMBER_1_ID, role: 'owner' },
    { memberId: MEMBER_2_ID, role: 'member' },
  ],
};

export const mockAccountsSummary = [
  {
    id: ACCOUNT_ID,
    name: 'E2E Konto',
    memberCount: 2,
    currentBalanceMinor: 250000,
    balanceHistoryMinor: [200000, 220000, 250000],
    currentMonth: '2026-02-01T00:00:00.000Z',
    stalenessDays: 0,
    isStale: false,
    missingMonths: [],
  },
];

export const mockAccountOverview = {
  account: {
    id: ACCOUNT_ID,
    name: 'E2E Konto',
    currentMonth: '2026-02-01T00:00:00.000Z',
    currentBalanceMinor: 250000,
    balanceChangePct: 5,
    forecastMinor: 263000,
    warning: null,
    stalenessDays: 0,
    isStale: false,
    missingMonths: [],
  },
  members: [
    {
      id: MEMBER_1_ID,
      name: 'Caro',
      role: 'member',
      avatar: null,
      monthlyDueMinor: 50000,
      paidAmountMinor: 50000,
      paid: true,
    },
    {
      id: MEMBER_2_ID,
      name: 'Tobi',
      role: 'member',
      avatar: null,
      monthlyDueMinor: 50000,
      paidAmountMinor: 0,
      paid: false,
    },
  ],
  quickStats: {
    openDuesCount: 1,
    pendingRecurringCount: 0,
    extraContributionsCount: 0,
    extraContributionsSumMinor: 0,
    warningsCount: 0,
  },
  charts: {
    history: {
      labels: ['2025-12', '2026-01', '2026-02'],
      data: [200000, 220000, 250000],
    },
    incomeVsExpenseMinor: { incomeMinor: 150000, expenseMinor: 80000 },
    topCategories: [{ name: 'Lebensmittel', sumMinor: 50000 }],
  },
  insights: [],
  timeline: [
    {
      id: 'evt1',
      date: '2026-02-01T00:00:00.000Z',
      user: 'Caro',
      text: 'Konto erstellt',
    },
  ],
};

export const mockTransaction = {
  _id: '400000000000000000000001',
  accountId: ACCOUNT_ID,
  type: 'expense',
  amountMinor: 4500,
  status: 'booked',
  bookDate: '2026-02-10T00:00:00.000Z',
  month: '2026-02-01T00:00:00.000Z',
  title: 'Aldi Einkauf',
  notes: null,
  categoryId: CAT_1_ID,
  isFromSharedAccount: true,
  paidByMemberId: MEMBER_1_ID,
  parentTransactionId: null,
  children: [],
};

// ─── Route mock helpers ──────────────────────────────────────────────────────

/** Unsigned JWT-shaped token: the wizard reads the signed-in user's id and e-mail from its claims. */
const E2E_ACCESS_TOKEN = `e30.${Buffer.from(JSON.stringify({ sub: '000000000000000000000abc', email: 'e2e@example.test' })).toString('base64url')}.e2e`;

/** Mock the auth/refresh endpoint so the app initializer sets a token and the auth guard passes. */
export async function mockAuth(page: Page, useMocks = true): Promise<void> {
  if (!useMocks) return; // real-api mode: rely on the storageState refresh cookie
  await page.route('**/api/auth/refresh', (route) =>
    fulfillMockJson(route, {
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ accessToken: E2E_ACCESS_TOKEN }),
    }),
  );
}

/** Mock all endpoints needed by the accounts list page. */
export async function mockAccountsListRoutes(
  page: Page,
  useMocks = true,
  calendar: CalendarSource = accountCalendarFixture(),
): Promise<void> {
  await mockAccountOverviewRoutes(page, useMocks, calendar);
  if (!useMocks) return;
  await page.route('**/api/accounts/summary**', (route) =>
    fulfillMockJson(route, {
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(mockAccountsSummary),
    }),
  );
}

/** Mock all endpoints needed by the account overview page. */
export async function mockAccountOverviewRoutes(
  page: Page,
  useMocks = true,
  calendar: CalendarSource = accountCalendarFixture(),
  listEnabled = false,
): Promise<void> {
  await mockAuth(page, useMocks);
  if (!useMocks) return;
  await page.route('**/api/accounts/*/recurrence-availability', (route) =>
    fulfillMockJson(route, {
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        implemented: false,
        enabled: false,
        accountEntryEnabled: false,
        autoEnsureEnabled: false,
        listEnabled,
      }),
    }),
  );
  await page.route(`**/api/accounts/${ACCOUNT_ID}/overview`, (route) =>
    fulfillMockJson(route, {
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(mockAccountOverview),
    }),
  );
  // The overview component loads the basic account shape for the AccountState too
  await page.route(`**/api/accounts/${ACCOUNT_ID}`, (route) => {
    // Don't intercept /overview sub-path
    if (route.request().url().includes('/overview')) {
      return route.fallback();
    }
    return fulfillMockJson(route, {
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ...mockAccount,
        calendar: resolveCalendar(calendar),
      }),
    });
  });
  await page.route('**/api/members**', (route) =>
    fulfillMockJson(route, {
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(mockMembers),
    }),
  );
}

/** Mock all endpoints needed by the transactions page. */
export async function mockTransactionsPageRoutes(
  page: Page,
  useMocks = true,
  options: { listEnabled?: boolean } = {},
): Promise<void> {
  await mockAccountOverviewRoutes(
    page,
    useMocks,
    accountCalendarFixture(),
    options.listEnabled ?? false,
  );
  if (!useMocks) return;
  await page.route(`**/api/accounts/${ACCOUNT_ID}`, (route) => {
    if (route.request().url().includes('/overview')) return route.fallback();
    return fulfillMockJson(route, {
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(mockAccount),
    });
  });
  await page.route('**/api/members**', (route) =>
    fulfillMockJson(route, {
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(mockMembers),
    }),
  );
  await page.route(`**/api/categories?accountId=${ACCOUNT_ID}`, (route) =>
    fulfillMockJson(route, {
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(mockCategories),
    }),
  );
  await page.route('**/api/transactions?**', (route) =>
    fulfillMockJson(route, {
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        items: [mockTransaction],
        total: 1,
        page: 1,
        pageSize: 50,
      }),
    }),
  );
  await page.route('**/api/transactions', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const payload = route.request().postDataJSON() as Record<string, unknown>;
    return fulfillMockJson(route, {
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        ...mockTransaction,
        _id: '400000000000000000000009',
        title: payload['title'] ?? 'created',
      }),
    });
  });
}

/** Mock all endpoints needed by the wizard flow. */
export async function mockWizardRoutes(
  page: Page,
  useMocks = true,
  options: { instant?: string } = {},
): Promise<void> {
  let wizardCalendar = accountCalendarFixture(
    'Europe/Berlin',
    options.instant ?? MOCK_ACCOUNT_INSTANT,
  );
  await mockAccountsListRoutes(page, useMocks, () => wizardCalendar);
  if (!useMocks) return;
  await mockWizardBaseline(page);
  let memberCounter = 0;
  await page.route('**/api/members', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    return fulfillMockJson(route, {
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        _id: (++memberCounter).toString(16).padStart(24, '0'),
        name: null,
        email: null,
        userId: null,
        avatar: null,
        ...route.request().postDataJSON(),
      }),
    });
  });
  await page.route('**/api/accounts', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const payload = route.request().postDataJSON();
    wizardCalendar = accountCalendarFixture(
      payload.timeZone ?? 'Europe/Berlin',
      options.instant ?? MOCK_ACCOUNT_INSTANT,
    );
    return fulfillMockJson(route, {
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        ...mockAccount,
        ...payload,
        calendar: wizardCalendar,
        members: (payload.members ?? []).map(
          (member: { memberId: string; role?: string }) => ({
            ...member,
            role: member.role ?? 'member',
          }),
        ),
      }),
    });
  });
  let catCounter = 0;
  await page.route('**/api/categories', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    return fulfillMockJson(route, {
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        _id: (100 + ++catCounter).toString(16).padStart(24, '0'),
        customSplit: [],
        ...route.request().postDataJSON(),
      }),
    });
  });
  await page.route('**/api/categories/**', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    return fulfillMockJson(route, { status: 200, body: '{}' });
  });
  // PATCH /api/accounts/:id for monthly planned contributions
  await page.route('**/api/accounts/**', (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    return fulfillMockJson(route, {
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ...mockAccount, calendar: wizardCalendar }),
    });
  });
}

export async function mockWizardBaseline(page: Page): Promise<void> {
  for (const resource of [
    'member-incomes',
    'category-budgets',
    'account-balances',
  ]) {
    await page.route('**/api/' + resource, (route) => {
      const body = route.request().postDataJSON();
      return fulfillMockJson(route, {
        status: resource === 'account-balances' ? 200 : 201,
        contentType: 'application/json',
        body: JSON.stringify({
          _id: '500000000000000000000001',
          fromMonth: null,
          toMonth: null,
          ...body,
          month: body.month ? body.month + '-01T00:00:00.000Z' : undefined,
        }),
      });
    });
  }
}
