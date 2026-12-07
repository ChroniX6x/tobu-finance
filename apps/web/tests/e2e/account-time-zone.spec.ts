import { fulfillMockJson, test, expect } from './helpers/test-fixture';
import {
  ACCOUNT_ID,
  MEMBER_1_ID,
  mockAccountOverviewRoutes,
} from './helpers/mocks';
import { accountCalendarFixture } from './helpers/account-calendar';
import type { AccountMasterDataResponse } from '@tobu/contracts/master-data';
import type { ChangeAccountTimeZone } from '@tobu/contracts/account-time-zone';

test('P04 unknown save result survives reload and retries the identical intention; role loss removes the action', async ({
  page,
}) => {
  let calendar = accountCalendarFixture();
  let role: 'owner' | 'member' = 'owner';
  await mockAccountOverviewRoutes(page, true, () => calendar);
  await page.route(`**/api/accounts/${ACCOUNT_ID}/master-data`, (route) => {
    const vm: AccountMasterDataResponse = {
      account: {
        _id: ACCOUNT_ID,
        name: 'Zone fixture',
        currency: 'EUR',
        calendar,
        memberCount: 1,
        callerRole: role,
        settings: {
          dashboard: { historyMonths: 6, topKCategories: 5 },
          alerts: {
            lowBalanceForecastMinor: null,
            carryoverLargeMinor: null,
            stalenessDays: null,
          },
        },
      },
      members: [
        {
          memberId: MEMBER_1_ID,
          name: 'Self',
          email: null,
          avatar: null,
          role,
          hasUserAccount: true,
          canRemoveFromAccount: false,
          canChangeRole: false,
          usageHints: [],
        },
      ],
      categories: [],
      meta: {
        uncategorizedTransactionCount: 0,
        hasSingleMemberInfo: true,
        infoHints: [],
        warningHints: [],
      },
    };
    return fulfillMockJson(route, { json: vm });
  });
  const bodies: ChangeAccountTimeZone[] = [];
  await page.route(`**/api/accounts/${ACCOUNT_ID}/time-zone`, async (route) => {
    expect(route.request().method()).toBe('POST');
    bodies.push(route.request().postDataJSON());
    if (bodies.length === 1)
      return fulfillMockJson(route, {
        status: 503,
        json: { code: 'UNAVAILABLE' },
      });
    expect(bodies[1]).toEqual(bodies[0]);
    calendar = {
      ...calendar,
      zone: {
        ...calendar.zone,
        accountVersion: 2,
        pendingZone: 'America/New_York',
        effectiveAtUTC: '2026-12-01T05:00:00.000Z',
      },
    };
    return fulfillMockJson(route, { json: calendar });
  });
  await page.goto(`/accounts/${ACCOUNT_ID}/manage/master-data`);
  const select = page.getByLabel('Neue Kontozeitzone', { exact: true });
  await select.selectOption('America/New_York');
  await page
    .getByRole('button', { name: 'Zeitzone speichern', exact: true })
    .click();
  await expect(page.getByRole('status')).toContainText(
    'Speichern nicht bestätigt',
  );
  await expect(select).toBeDisabled();
  await page.reload();
  await expect(select).toHaveValue('America/New_York');
  await expect(select).toBeDisabled();
  await page
    .getByRole('button', { name: 'Zeitzone speichern', exact: true })
    .click();
  await expect(page.getByTestId('pending-account-zone')).toContainText(
    'America/New_York',
  );
  await expect(select).toBeEnabled();
  expect(bodies).toHaveLength(2);
  role = 'member';
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Kontozeitzone', exact: true }),
  ).toBeVisible();
  await expect(select).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Zeitzone speichern', exact: true }),
  ).toHaveCount(0);
  expect(bodies).toHaveLength(2);
});
