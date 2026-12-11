import { DateTime } from 'luxon';

import { currentMonthKey, monthKeyToAnchorIso, isValidIanaTimeZone } from '@tobu/contracts/calendar';
import { DEFAULT_ACCOUNT_TIME_ZONE, AccountVersionSchema, type AccountCalendar } from '@tobu/contracts/account-time-zone';

export class AccountZonePolicyError extends Error {
    constructor(
        readonly status: number,
        readonly code: string
    ) {
        super(code);
    }
}
function reject(status: number, code: string): never {
    throw new AccountZonePolicyError(status, code);
}
export type ZoneAccount = { effectiveZone?: string | null; pendingZone?: string | null; effectiveAtUTC?: Date | string | null; __v?: number };
export function accountResponse<T extends ZoneAccount>(account: T | null, instant: Date) {
    return account ? { ...account, calendar: accountCalendar(account, instant) } : null;
}
/** One immutable account/clock snapshot. GET never materializes an expired pending boundary. */
export function accountCalendar(account: ZoneAccount, instant: Date): AccountCalendar {
    const base = account.effectiveZone ?? DEFAULT_ACCOUNT_TIME_ZONE;
    if (!isValidIanaTimeZone(base)) reject(409, 'ACCOUNT_TIME_ZONE_INVALID');
    const pending = account.pendingZone ?? null;
    if (account.effectiveAtUTC instanceof Date && Number.isNaN(account.effectiveAtUTC.getTime())) reject(409, 'ACCOUNT_TIME_ZONE_INVALID');
    const boundary = account.effectiveAtUTC == null ? null : DateTime.fromISO(account.effectiveAtUTC instanceof Date ? account.effectiveAtUTC.toISOString() : account.effectiveAtUTC, { zone: 'utc' });
    if ((pending === null) !== (boundary === null) || (pending !== null && !isValidIanaTimeZone(pending)) || (boundary !== null && !boundary.isValid)) reject(409, 'ACCOUNT_TIME_ZONE_INVALID');
    const applied = boundary !== null && instant.getTime() >= boundary.toMillis();
    const effectiveZone = applied ? pending! : base;
    const version = AccountVersionSchema.safeParse(account.__v ?? 0);
    if (!version.success) reject(409, 'ACCOUNT_REVISION_INVALID');
    return { zone: { effectiveZone, pendingZone: applied ? null : pending, effectiveAtUTC: applied ? null : (boundary?.toUTC().toISO() ?? null), accountVersion: version.data }, currentMonth: currentMonthKey(effectiveZone, instant) };
}
export function planAccountTimeZone(account: ZoneAccount, instant: Date, selectedZone: string) {
    if (!isValidIanaTimeZone(selectedZone)) reject(422, 'INVALID_TIME_ZONE');
    const previous = accountCalendar(account, instant);
    let pendingZone: string | null = null;
    let effectiveAtUTC: string | null = null;
    if (selectedZone !== previous.zone.effectiveZone) {
        const target = DateTime.fromISO(monthKeyToAnchorIso(previous.currentMonth), { zone: 'utc' }).plus({ months: 1 }).toFormat('yyyy-MM');
        const start = (zone: string) => {
            const local = DateTime.fromISO(target + '-01', { zone }).startOf('day');
            return local.getPossibleOffsets().reduce((first, candidate) => (candidate.toMillis() < first.toMillis() ? candidate : first), local);
        };
        const oldStart = start(previous.zone.effectiveZone);
        const newStart = start(selectedZone);
        if (!oldStart.isValid || !newStart.isValid) reject(422, 'INVALID_TIME_ZONE');
        pendingZone = selectedZone;
        effectiveAtUTC = DateTime.fromMillis(Math.max(oldStart.toMillis(), newStart.toMillis()), { zone: 'utc' }).toISO();
    }
    const next = { effectiveZone: previous.zone.effectiveZone, pendingZone, effectiveAtUTC };
    const changed = next.pendingZone !== previous.zone.pendingZone || next.effectiveAtUTC !== previous.zone.effectiveAtUTC;
    return { previous, next, changed };
}
