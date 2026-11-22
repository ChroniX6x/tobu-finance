import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { map } from 'rxjs';
import {
  RecurrenceListQuerySchema,
  RecurrenceListSchema,
} from '@tobu/contracts/recurrence-mvp';
import { API_BASE_URL } from '@/core/api-base-url.token';

@Injectable({ providedIn: 'root' })
export class RecurrenceListService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);

  load(accountId: string, rawQuery: unknown) {
    const query = RecurrenceListQuerySchema.parse(rawQuery);
    let params = new HttpParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null)
        params = params.set(key, String(value));
    }
    return this.http
      .get<unknown>(`${this.baseUrl}/api/accounts/${accountId}/recurrences`, {
        params,
      })
      .pipe(
        map((body) => {
          const response = RecurrenceListSchema.parse(body);
          if (
            response.items.some(
              (item) => item.recurrence.accountId !== accountId.toLowerCase(),
            )
          )
            throw new Error('Recurrence list account mismatch');
          return response;
        }),
      );
  }
}
