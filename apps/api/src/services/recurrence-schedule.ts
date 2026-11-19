import { DateTime } from 'luxon';
import { z } from 'zod';
import { monthKeyFromAnchor, monthKeyToAnchorIso, type MonthKey } from '@tobu/contracts/calendar';
import { RecurrenceConfigSchema, RecurrenceIntervalSchema, type RecurrencePreviewSchema } from '@tobu/contracts/recurrence-mvp';

const scheduleSchema = z.strictObject({
    startMonth: RecurrenceConfigSchema.shape.startMonth,
    intervalMonths: RecurrenceIntervalSchema,
    dayOfMonth: RecurrenceConfigSchema.shape.dayOfMonth
});
const previewLimit = z.union([z.literal(3), z.literal(4)]);
export type RecurrenceSchedule = z.input<typeof scheduleSchema>;
export type ScheduledOccurrence = Pick<z.output<typeof RecurrencePreviewSchema>, 'occurrenceKey' | 'dayOfMonth'>;

const utcMonth = (month: MonthKey) => DateTime.fromISO(monthKeyToAnchorIso(month), { zone: 'utc' });
const distance = (month: DateTime, start: DateTime) => (month.year - start.year) * 12 + month.month - start.month;

/** Mathematical slot only. Payment dates, active state and sparse occurrence state are not schedule anchors. */
export function isDue(occurrenceMonth: MonthKey, startMonth: MonthKey, intervalMonths: number): boolean {
    const interval = RecurrenceIntervalSchema.parse(intervalMonths);
    const elapsed = distance(utcMonth(occurrenceMonth), utcMonth(startMonth));
    return elapsed >= 0 && elapsed % interval === 0;
}

/** Inclusive lower bound; O(limit), independent of the distance from the original start month. No writes or clock. */
export function listUpcoming(schedule: RecurrenceSchedule, fromMonth: MonthKey, limit: 3 | 4 = 3): ScheduledOccurrence[] {
    const parsed = scheduleSchema.parse(schedule);
    const count = previewLimit.parse(limit);
    const start = utcMonth(parsed.startMonth);
    const elapsed = distance(utcMonth(fromMonth), start);
    const firstOffset = Math.max(0, Math.ceil(elapsed / parsed.intervalMonths)) * parsed.intervalMonths;
    const result: ScheduledOccurrence[] = [];
    for (let index = 0; index < count; index++) {
        const month = start.plus({ months: firstOffset + index * parsed.intervalMonths });
        // The canonical conversion rejects invalid dates and years outside1000–9999, before any result is returned.
        const occurrenceKey = monthKeyFromAnchor(month.toJSDate());
        const lastDay = month.daysInMonth;
        if (lastDay === undefined) throw new RangeError('Invalid recurrence month');
        result.push({ occurrenceKey, dayOfMonth: parsed.dayOfMonth === null ? null : Math.min(parsed.dayOfMonth, lastDay) });
    }
    return result;
}
