import { z } from 'zod';
import { isValidIanaTimeZone, MonthKeySchema } from './calendar.js';

export const DEFAULT_ACCOUNT_TIME_ZONE = 'Europe/Berlin';
export const AccountTimeZoneSchema = z.string().refine(isValidIanaTimeZone, 'Valid IANA time zone required');
export const AccountVersionSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
export const AccountZoneStateSchema = z
    .strictObject({
        effectiveZone: AccountTimeZoneSchema,
        pendingZone: AccountTimeZoneSchema.nullable(),
        effectiveAtUTC: z.string().datetime().nullable(),
        accountVersion: AccountVersionSchema
    })
    .refine((value) => (value.pendingZone === null) === (value.effectiveAtUTC === null), 'Pending zone and boundary must be paired');
export const AccountCalendarSchema = z.strictObject({ zone: AccountZoneStateSchema, currentMonth: MonthKeySchema });
export const ChangeAccountTimeZoneSchema = z.strictObject({ timeZone: AccountTimeZoneSchema, expectedVersion: AccountVersionSchema, commandId: z.string().uuid() });
export const AccountZoneActivityParamsSchema = z
    .strictObject({
        previousEffectiveZone: AccountTimeZoneSchema,
        previousPendingZone: AccountTimeZoneSchema.nullable(),
        selectedZone: AccountTimeZoneSchema,
        pendingZone: AccountTimeZoneSchema.nullable(),
        effectiveAtUTC: z.string().datetime().nullable()
    })
    .refine((value) => (value.pendingZone === null) === (value.effectiveAtUTC === null), 'Pending zone and boundary must be paired');
export type AccountCalendar = z.output<typeof AccountCalendarSchema>;
export type ChangeAccountTimeZone = z.input<typeof ChangeAccountTimeZoneSchema>;
