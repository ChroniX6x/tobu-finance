import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { defer, EMPTY, expand, map, reduce } from 'rxjs';
import {
  RecurrenceCandidatesQuerySchema,
  RecurrenceAssignmentPreviewSchema,
  RecurrenceCandidatesSchema,
  RecurrenceDetailSchema,
  RecurrenceDiscardPreviewSchema,
  RecurrenceDiscardSchema,
  RecurrenceDeletePreviewResultSchema,
  RecurrenceDeleteSchema,
  RecurrenceHistoryQuerySchema,
  RecurrenceHistorySchema,
  RecurrenceLinkPreviewSchema,
  RecurrenceLinkSchema,
  RecurrenceMutationResultSchema,
  RecurrenceReassignSchema,
  RecurrenceUnlinkSchema,
  RecurrenceRevisionsQuerySchema,
  RecurrenceRevisionsSchema,
} from '@tobu/contracts/recurrence-mvp';
import { API_BASE_URL } from '@/core/api-base-url.token';

@Injectable({ providedIn: 'root' })
export class RecurrenceDetailService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);

  previewDiscard(accountId: string, recurrenceId: string) {
    return this.http
      .get<unknown>(
        `${this.baseUrl}/api/accounts/${accountId}/recurrences/${recurrenceId}/revisions/latest/discard-preview`,
      )
      .pipe(map((body) => RecurrenceDiscardPreviewSchema.parse(body)));
  }

  discardRevision(
    accountId: string,
    recurrenceId: string,
    request: ReturnType<typeof RecurrenceDiscardSchema.parse>,
  ) {
    return this.http
      .post<unknown>(
        `${this.baseUrl}/api/accounts/${accountId}/recurrences/${recurrenceId}/revisions/latest/discard`,
        request,
      )
      .pipe(map((body) => RecurrenceMutationResultSchema.parse(body)));
  }

  previewDelete(accountId: string, recurrenceId: string, proof?: string) {
    return this.http
      .get<unknown>(
        `${this.baseUrl}/api/accounts/${accountId}/recurrences/${recurrenceId}/delete-preview`,
        { params: proof ? { proof } : {} },
      )
      .pipe(
        map((body) => {
          const result = RecurrenceDeletePreviewResultSchema.parse(body);
          if (
            proof
              ? result.state === 'ready'
              : result.state !== 'ready' || result.recurrenceId !== recurrenceId
          )
            throw new Error('Unpassende Löschvorschau');
          return result;
        }),
      );
  }

  deleteRecurrence(
    accountId: string,
    recurrenceId: string,
    confirmation: ReturnType<typeof RecurrenceDeleteSchema.parse>,
  ) {
    return this.http.delete<void>(
      `${this.baseUrl}/api/accounts/${accountId}/recurrences/${recurrenceId}`,
      { body: confirmation },
    );
  }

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

  loadCandidates(
    accountId: string,
    recurrenceId: string,
    month: string,
    rawQuery: unknown,
  ) {
    return defer(() => {
      const filters = RecurrenceCandidatesQuerySchema.parse(rawQuery);
      let params = new HttpParams();
      for (const [key, value] of Object.entries(filters)) {
        if (value !== undefined && value !== null)
          params = params.set(key, String(value));
      }
      return this.http.get<unknown>(
        `${this.baseUrl}/api/accounts/${accountId}/recurrences/${recurrenceId}/occurrences/${month}/link-candidates`,
        { params },
      );
    }).pipe(
      map((body) => {
        const result = RecurrenceCandidatesSchema.parse(body);
        if (
          result.target.accountId !== accountId.toLowerCase() ||
          result.target.recurrenceId !== recurrenceId.toLowerCase() ||
          result.target.occurrenceKey !== month
        ) {
          throw new Error('Candidate search context mismatch');
        }
        return result;
      }),
    );
  }

  previewLink(
    accountId: string,
    recurrenceId: string,
    month: string,
    transactionId: string,
  ) {
    return this.http
      .get<unknown>(
        this.occurrenceUrl(accountId, recurrenceId, month) + '/link-preview',
        { params: { transactionId } },
      )
      .pipe(
        map((body) => {
          const preview = RecurrenceLinkPreviewSchema.parse(body);
          if (preview.transaction.id !== transactionId)
            throw new Error('Link preview transaction mismatch');
          return preview;
        }),
      );
  }

  link(accountId: string, recurrenceId: string, month: string, raw: unknown) {
    const request = RecurrenceLinkSchema.parse(raw);
    return this.http
      .post<unknown>(
        this.occurrenceUrl(accountId, recurrenceId, month) + '/link',
        request,
      )
      .pipe(
        map((body) => {
          const result = RecurrenceMutationResultSchema.parse(body);
          if (
            result.recurrence.accountId !== accountId ||
            result.recurrence.id !== recurrenceId ||
            result.occurrence?.occurrenceKey !== month ||
            result.occurrence.resolution !== 'manualLinked' ||
            result.occurrence.parent.id !== request.transactionId
          )
            throw new Error('Link result context mismatch');
          return result;
        }),
      );
  }

  previewAssignment(
    accountId: string,
    recurrenceId: string,
    month: string,
    targetRecurrenceId: string | null,
    targetOccurrenceKey: string | null,
  ) {
    const params =
      targetRecurrenceId && targetOccurrenceKey
        ? { targetRecurrenceId, targetOccurrenceKey }
        : undefined;
    return this.http
      .get<unknown>(
        this.occurrenceUrl(accountId, recurrenceId, month) +
          '/assignment-preview',
        { params },
      )
      .pipe(
        map((body) => {
          const preview = RecurrenceAssignmentPreviewSchema.parse(body);
          if (
            preview.source.recurrenceId !== recurrenceId ||
            preview.source.occurrenceKey !== month ||
            preview.parent.accountId !== accountId ||
            (preview.target?.recurrenceId ?? null) !== targetRecurrenceId ||
            (preview.target?.occurrenceKey ?? null) !== targetOccurrenceKey
          )
            throw new Error('Assignment preview context mismatch');
          return preview;
        }),
      );
  }

  correctAssignment(
    accountId: string,
    recurrenceId: string,
    month: string,
    raw: unknown,
    action: 'unlink' | 'reassign',
  ) {
    const request =
      action === 'unlink'
        ? RecurrenceUnlinkSchema.parse(raw)
        : RecurrenceReassignSchema.parse(raw);
    return this.http
      .post<unknown>(
        this.occurrenceUrl(accountId, recurrenceId, month) + '/' + action,
        request,
      )
      .pipe(
        map((body) => {
          const result = RecurrenceMutationResultSchema.parse(body);
          if (result.recurrence.accountId !== accountId)
            throw new Error('Assignment result account mismatch');
          return result;
        }),
      );
  }

  private occurrenceUrl(
    accountId: string,
    recurrenceId: string,
    month: string,
  ) {
    return `${this.baseUrl}/api/accounts/${accountId}/recurrences/${recurrenceId}/occurrences/${month}`;
  }
}
