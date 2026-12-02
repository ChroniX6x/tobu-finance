import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { map, Observable } from 'rxjs';
import {
  LinkedDeletePreviewSchema,
  QueryLinkedDeletePreviewSchema,
  QueryTransactionDeleteSchema,
} from '@tobu/contracts/transactions';
import type { z } from 'zod';
import {
  CreateTransactionDto,
  PatchTransactionDto,
  TransactionModel,
  TransactionsFilters,
  TransactionsPagedResponse,
} from './transaction.model';
import { API_BASE_URL } from '@/core/api-base-url.token';

@Injectable({ providedIn: 'root' })
export class TransactionsApiService {
  private http = inject(HttpClient);
  private baseUrl = inject(API_BASE_URL);
  private readonly url = `${this.baseUrl}/api/transactions`;

  getTransactions(
    filters: Partial<TransactionsFilters>,
  ): Observable<TransactionsPagedResponse> {
    let params = new HttpParams();
    if (filters.accountId) params = params.set('accountId', filters.accountId);
    if (filters.transactionId)
      params = params.set('transactionId', filters.transactionId);
    if (filters.monthFrom) params = params.set('monthFrom', filters.monthFrom);
    if (filters.monthTo) params = params.set('monthTo', filters.monthTo);
    if (filters.q) params = params.set('q', filters.q);
    if (
      filters.parentTransactionId !== undefined &&
      filters.parentTransactionId !== null
    ) {
      params = params.set('parentTransactionId', filters.parentTransactionId);
    }
    if (filters.categoryIds && filters.categoryIds.length > 0) {
      // Use array notation: categoryIds[]=val1&categoryIds[]=val2
      filters.categoryIds.forEach((id) => {
        params = params.append('categoryIds[]', id);
      });
    }
    if (filters.status) params = params.set('status', filters.status);
    if (filters.page != null) params = params.set('page', String(filters.page));
    if (filters.pageSize != null)
      params = params.set('pageSize', String(filters.pageSize));
    if (filters.sort) params = params.set('sort', filters.sort);
    return this.http.get<TransactionsPagedResponse>(this.url, { params });
  }

  createTransaction(dto: CreateTransactionDto): Observable<TransactionModel> {
    return this.http.post<TransactionModel>(this.url, dto);
  }

  patchTransaction(
    id: string,
    patch: PatchTransactionDto,
  ): Observable<TransactionModel> {
    return this.http.patch<TransactionModel>(`${this.url}/${id}`, patch);
  }

  deleteTransaction(id: string): Observable<void> {
    return this.http.delete<void>(`${this.url}/${id}`);
  }

  linkedDeletePreview(
    accountId: string,
    id: string,
    query: z.input<typeof QueryTransactionDeleteSchema> = {},
  ) {
    const parsed = QueryLinkedDeletePreviewSchema.parse({
      accountId,
      ...query,
    });
    const params = new HttpParams({
      fromObject: {
        accountId: parsed.accountId,
        ...(parsed.proof ? { proof: parsed.proof } : {}),
        ...(parsed.currentChoice
          ? { currentChoice: parsed.currentChoice }
          : {}),
      },
    });
    return this.http
      .get<unknown>(`${this.url}/${id}/linked-delete-preview`, { params })
      .pipe(
        map((body) => {
          const result = LinkedDeletePreviewSchema.parse(body);
          if (result.state === 'ready' && result.transactionId !== id)
            throw new Error('Delete preview transaction mismatch');
          return result;
        }),
      );
  }

  deleteLinkedTransaction(
    id: string,
    query: z.input<typeof QueryTransactionDeleteSchema>,
  ) {
    const parsed = QueryTransactionDeleteSchema.parse(query);
    if (!parsed.proof) throw new Error('Missing linked delete confirmation');
    return this.http.delete<void>(`${this.url}/${id}`, {
      params: {
        proof: parsed.proof,
        ...(parsed.currentChoice
          ? { currentChoice: parsed.currentChoice }
          : {}),
      },
    });
  }
}
