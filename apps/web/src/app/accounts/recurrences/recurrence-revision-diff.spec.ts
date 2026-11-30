import type { RecurrenceConfig } from '@tobu/contracts/recurrence-mvp';
import { revisionDiff } from './recurrence-revision-diff';

const original: RecurrenceConfig = {
  title: 'Miete',
  type: 'expense',
  expectedAmountMinor: 80000,
  categoryId: 'a'.repeat(24),
  source: 'shared',
  paidByMemberId: null,
  startMonth: '2026-01',
  intervalMonths: 1,
  dayOfMonth: null,
  notes: 'Alt',
};

describe('revisionDiff', () => {
  it('compares saved fields and preserves null transitions without modifying the snapshots', () => {
    const changed = {
      ...original,
      expectedAmountMinor: 85000,
      dayOfMonth: 15,
      notes: null,
    };
    expect(
      revisionDiff(Object.freeze(original), Object.freeze(changed)),
    ).toEqual(['expectedAmountMinor', 'dayOfMonth', 'notes']);
    expect(revisionDiff(changed, { ...changed })).toEqual([]);
  });
});
