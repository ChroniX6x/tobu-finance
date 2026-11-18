import { currentMonthKey } from "@tobu/contracts/calendar";
import type { AccountCalendar } from "@tobu/contracts/account-time-zone";

/** Explicit mock-server instant; never derive an account month from the browser's zone or locale. */
export const MOCK_ACCOUNT_INSTANT = "2026-11-01T03:30:00.000Z";
export function accountCalendarFixture(
  zone = "Europe/Berlin",
  instant = MOCK_ACCOUNT_INSTANT,
  accountVersion = 0,
): AccountCalendar {
  return {
    zone: {
      effectiveZone: zone,
      pendingZone: null,
      effectiveAtUTC: null,
      accountVersion,
    },
    currentMonth: currentMonthKey(zone, new Date(instant)),
  };
}
