import { Injectable, inject } from "@angular/core";
import { HttpClient } from "@angular/common/http";
import { map } from "rxjs";
import { API_BASE_URL } from "@/core/api-base-url.token";
import { AccountMasterDataResponseSchema } from "@tobu/contracts/master-data";
import {
  RecurrenceMutationResultSchema,
  type CreateRecurrenceMvpDto,
} from "@tobu/contracts/recurrence-mvp";

@Injectable({ providedIn: "root" })
export class RecurrenceCreateDataService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);

  load(accountId: string) {
    return this.http
      .get<unknown>(`${this.baseUrl}/api/accounts/${accountId}/master-data`)
      .pipe(map((value) => AccountMasterDataResponseSchema.parse(value)));
  }

  create(accountId: string, body: CreateRecurrenceMvpDto) {
    return this.http
      .post<unknown>(
        `${this.baseUrl}/api/accounts/${accountId}/recurrences`,
        body,
      )
      .pipe(map((value) => RecurrenceMutationResultSchema.parse(value)));
  }
}
