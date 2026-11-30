import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { defer, EMPTY, expand, map, reduce } from 'rxjs';
import {
  RecurrenceDetailSchema,
  RecurrenceHistoryQuerySchema,
  RecurrenceHistorySchema,
  RecurrenceRevisionsQuerySchema,
  RecurrenceRevisionsSchema,
} from '@tobu/contracts/recurrence-mvp';
import { API_BASE_URL } from '@/core/api-base-url.token';

@Injectable({ providedIn: 'root' })
export class RecurrenceDetailService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);

  loadDetail(accountId: string, recurrenceId: string) {
    return this.http
      .get<unknown>(
        `${this.baseUrl}/api/accounts/${accountId}/recurrences/${recurrenceId}`,
      )
      .pipe(
        map((body) => {
          const detail = RecurrenceDetailSchema.parse(body);
          if (
            detail.recurrence.accountId !== accountId.toLowerCase() ||
            detail.recurrence.id !== recurrenceId.toLowerCase()
          )
            throw new Error('Recurrence detail account mismatch');
          return detail;
        }),
      );
  }

  loadHistory(accountId: string, recurrenceId: string, rawQuery: unknown) {
    return defer(() => {
      const query = RecurrenceHistoryQuerySchema.parse(rawQuery);
      let params = new HttpParams();
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== null)
          params = params.set(key, String(value));
      }
      return this.http.get<unknown>(
        `${this.baseUrl}/api/accounts/${accountId}/recurrences/${recurrenceId}/history`,
        { params },
      );
    }).pipe(map((body) => RecurrenceHistorySchema.parse(body)));
  }

  loadPending(accountId: string, recurrenceId: string) {
    const page = (cursor?: string) =>
      this.loadHistory(accountId, recurrenceId, {
        status: 'pending',
        limit: 100,
        cursor,
      });
    return page().pipe(
      expand((value) => (value.nextCursor ? page(value.nextCursor) : EMPTY)),
      reduce(
        (items, value) => items.concat(value.items),
        [] as ReturnType<typeof RecurrenceHistorySchema.parse>['items'],
      ),
    );
  }

  loadRevisions(accountId: string, recurrenceId: string, rawQuery: unknown) {
    return defer(() => {
      const query = RecurrenceRevisionsQuerySchema.parse(rawQuery);
      let params = new HttpParams();
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== null)
          params = params.set(key, String(value));
      }
      return this.http.get<unknown>(
        `${this.baseUrl}/api/accounts/${accountId}/recurrences/${recurrenceId}/revisions`,
        { params },
      );
    }).pipe(map((body) => RecurrenceRevisionsSchema.parse(body)));
  }
}
