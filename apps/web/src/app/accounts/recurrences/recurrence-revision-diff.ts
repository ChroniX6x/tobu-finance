import type { RecurrenceConfig } from '@tobu/contracts/recurrence-mvp';

export const revisionLabels = {
  title: 'Titel',
  type: 'Art',
  expectedAmountMinor: 'Sollbetrag',
  categoryId: 'Kategorie',
  source: 'Zahlungsquelle',
  paidByMemberId: 'Zahlendes Mitglied',
  startMonth: 'Startmonat',
  intervalMonths: 'Rhythmus',
  dayOfMonth: 'Fälligkeitstag',
  notes: 'Notiz',
} satisfies Record<keyof RecurrenceConfig, string>;

export const revisionFields = Object.keys(
  revisionLabels,
) as (keyof RecurrenceConfig)[];

export function revisionDiff(
  previous: RecurrenceConfig,
  current: RecurrenceConfig,
) {
  return revisionFields.filter((field) => previous[field] !== current[field]);
}
