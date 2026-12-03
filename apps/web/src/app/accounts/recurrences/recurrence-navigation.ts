import { Injectable } from '@angular/core';
import type { ParamMap } from '@angular/router';
import type { ActivityItem } from '@tobu/contracts/activity';

type Target = NonNullable<ActivityItem['recurrenceTarget']>;

export function recurrenceListParams(params: ParamMap) {
  const filters: Record<string, string> = {};
  for (const key of [
    'q',
    'preset',
    'categoryId',
    'type',
    'source',
    'paidByMemberId',
    'intervalMonths',
    'sort',
    'direction',
    'cursor',
    'limit',
  ]) {
    const value = params.get(key);
    if (value !== null) filters[key] = value;
  }
  return filters;
}

@Injectable({ providedIn: 'root' })
export class RecurrenceListReturn {
  private origin?: {
    accountId: string;
    filters: string;
    scrollTop: number;
    recurrenceId: string | null;
  };

  remember(
    accountId: string,
    params: ParamMap,
    scrollTop: number,
    recurrenceId: string | null,
  ) {
    this.origin = {
      accountId,
      filters: JSON.stringify(recurrenceListParams(params)),
      scrollTop,
      recurrenceId,
    };
  }

  take(accountId: string, params: ParamMap) {
    const origin = this.origin;
    this.origin = undefined;
    if (
      origin?.accountId === accountId &&
      origin.filters === JSON.stringify(recurrenceListParams(params))
    )
      return origin;
    return undefined;
  }
}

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
