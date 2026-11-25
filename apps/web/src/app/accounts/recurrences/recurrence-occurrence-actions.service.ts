import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { map } from 'rxjs';
import type { z } from 'zod';
import {
  RecurrenceMutationResultSchema,
  type RecurrenceSkipSchema,
  type RecurrenceUnskipSchema,
} from '@tobu/contracts/recurrence-mvp';
import { API_BASE_URL } from '@/core/api-base-url.token';

@Injectable({ providedIn: 'root' })
export class RecurrenceOccurrenceActionsService {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_BASE_URL);

  change(
    accountId: string,
    recurrenceId: string,
    month: string,
    action: 'skip' | 'unskip',
    request:
      | z.input<typeof RecurrenceSkipSchema>
      | z.input<typeof RecurrenceUnskipSchema>,
  ) {
    return this.http
      .post<unknown>(
        `${this.base}/api/accounts/${accountId}/recurrences/${recurrenceId}/occurrences/${month}/${action}`,
        request,
      )
      .pipe(map((result) => RecurrenceMutationResultSchema.parse(result)));
  }
}
