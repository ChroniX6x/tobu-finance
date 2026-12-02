import type { ActivityItem } from '@tobu/contracts/activity';

type Target = NonNullable<ActivityItem['recurrenceTarget']>;

export function recurrenceDestination(accountId: string, target: Target) {
  const commands = [
    '/accounts',
    accountId,
    'transactions',
    'recurrences',
    target.recurrenceId,
  ];
  if (target.occurrenceKey) {
    return {
      commands: [...commands, 'history'],
      query: {
        historyFromMonth: target.occurrenceKey,
        historyToMonth: target.occurrenceKey,
      },
    };
  }
  if (target.revisionId)
    return {
      commands: [...commands, 'revisions'],
      query: { revisionId: target.revisionId },
    };
  return { commands, query: {} };
}
