import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { ResolveFn } from '@angular/router';
import { catchError, map, of, switchMap } from 'rxjs';
import {
  RecurrenceAvailabilitySchema,
  RecurrenceEnsureResultSchema,
} from '@tobu/contracts/recurrence-mvp';
import { API_BASE_URL } from '@/core/api-base-url.token';

export type AccountEntryEnsureState =
  | 'disabled'
  | 'complete'
  | 'partial'
  | 'failed';
export interface AccountEntryEnsureResult {
  accountId: string;
  state: AccountEntryEnsureState;
  listEnabled: boolean;
}

@Injectable({ providedIn: 'root' })
export class AccountEntryEnsureService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);

  run(accountId: string) {
    const result = (
      state: AccountEntryEnsureState,
      listEnabled = false,
    ): AccountEntryEnsureResult => ({ accountId, state, listEnabled });
    if (!accountId) return of(result('failed'));

    return this.http
      .get<unknown>(
        `${this.baseUrl}/api/accounts/${accountId}/recurrence-availability`,
      )
      .pipe(
        map((value) => RecurrenceAvailabilitySchema.parse(value)),
        switchMap((availability) => {
          if (
            !availability.accountEntryEnabled ||
            !availability.autoEnsureEnabled
          )
            return of(result('disabled', availability.listEnabled));
          return this.http
            .post<unknown>(
              `${this.baseUrl}/api/accounts/${accountId}/recurrences/ensure-current`,
              {},
            )
            .pipe(
              map((value) => {
                const response = RecurrenceEnsureResultSchema.parse(value);
                if (response.accountId !== accountId.toLowerCase())
                  throw new Error('Ensure account mismatch');
                const partial = response.outcomes.some(
                  (outcome) =>
                    outcome.result === 'blocked' || outcome.result === 'error',
                );
                return result(
                  partial ? 'partial' : 'complete',
                  availability.listEnabled,
                );
              }),
              catchError(() => of(result('failed', availability.listEnabled))),
            );
        }),
        catchError(() => of(result('failed'))),
      );
  }
}

export const accountEntryEnsureResolver: ResolveFn<AccountEntryEnsureResult> = (
  route,
) =>
  inject(AccountEntryEnsureService).run(route.paramMap.get('accountId') ?? '');
