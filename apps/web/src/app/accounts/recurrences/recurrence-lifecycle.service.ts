import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { map } from 'rxjs';
import { RecurrenceMutationResultSchema } from '@tobu/contracts/recurrence-mvp';
import { API_BASE_URL } from '@/core/api-base-url.token';

@Injectable({ providedIn: 'root' })
export class RecurrenceLifecycleService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);

  change(
    accountId: string,
    recurrenceId: string,
    activate: boolean,
    body: {
      expectedVersion: number;
      commandId: string;
      currentChoice?: 'create' | 'skip';
    },
  ) {
    const path = activate ? 'activate' : 'deactivate';
    return this.http
      .post<unknown>(
        `${this.baseUrl}/api/accounts/${accountId}/recurrences/${recurrenceId}/${path}`,
        body,
      )
      .pipe(map((value) => RecurrenceMutationResultSchema.parse(value)));
  }
}
