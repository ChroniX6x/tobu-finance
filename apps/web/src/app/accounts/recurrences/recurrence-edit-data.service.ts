import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { map } from 'rxjs';
import { API_BASE_URL } from '@/core/api-base-url.token';
import { AccountMasterDataResponseSchema } from '@tobu/contracts/master-data';
import {
  RecurrenceDetailSchema,
  RecurrenceHistorySchema,
  RecurrenceMutationResultSchema,
  type UpdateRecurrenceMvpDto,
} from '@tobu/contracts/recurrence-mvp';

@Injectable({ providedIn: 'root' })
export class RecurrenceEditDataService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);

  loadMaster(accountId: string) {
    return this.http
      .get<unknown>(`${this.baseUrl}/api/accounts/${accountId}/master-data`)
      .pipe(map((value) => AccountMasterDataResponseSchema.parse(value)));
  }

  loadDetail(accountId: string, recurrenceId: string) {
    return this.http
      .get<unknown>(
        `${this.baseUrl}/api/accounts/${accountId}/recurrences/${recurrenceId}`,
      )
      .pipe(map((value) => RecurrenceDetailSchema.parse(value)));
  }

  loadPending(
    accountId: string,
    recurrenceId: string,
    fromMonth: string,
    cursor?: string,
  ) {
    const query = new URLSearchParams({
      status: 'pending',
      fromMonth,
      limit: '100',
    });
    if (cursor) query.set('cursor', cursor);
    return this.http
      .get<unknown>(
        `${this.baseUrl}/api/accounts/${accountId}/recurrences/${recurrenceId}/history?${query}`,
      )
      .pipe(map((value) => RecurrenceHistorySchema.parse(value)));
  }

  loadCurrentSlot(accountId: string, recurrenceId: string, month: string) {
    const query = new URLSearchParams({
      fromMonth: month,
      toMonth: month,
      limit: '100',
    });
    return this.http
      .get<unknown>(
        `${this.baseUrl}/api/accounts/${accountId}/recurrences/${recurrenceId}/history?${query}`,
      )
      .pipe(map((value) => RecurrenceHistorySchema.parse(value)));
  }

  update(
    accountId: string,
    recurrenceId: string,
    body: UpdateRecurrenceMvpDto,
  ) {
    return this.http
      .patch<unknown>(
        `${this.baseUrl}/api/accounts/${accountId}/recurrences/${recurrenceId}`,
        body,
      )
      .pipe(map((value) => RecurrenceMutationResultSchema.parse(value)));
  }
}
