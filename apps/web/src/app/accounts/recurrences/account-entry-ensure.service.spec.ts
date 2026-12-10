import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { API_BASE_URL } from '@/core/api-base-url.token';
import { AccountEntryEnsureService } from './account-entry-ensure.service';

describe('AccountEntryEnsureService', () => {
  const accountId = 'a'.repeat(24);
  let service: AccountEntryEnsureService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: '' },
        AccountEntryEnsureService,
      ],
    });
    service = TestBed.inject(AccountEntryEnsureService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('does not call ensure unless both independent switches are enabled', (done) => {
    service.run(accountId).subscribe((result) => {
      expect(result).toEqual({
        accountId,
        state: 'disabled',
        listEnabled: false,
      });
      http.expectNone(`/api/accounts/${accountId}/recurrences/ensure-current`);
      done();
    });
    http.expectOne(`/api/accounts/${accountId}/recurrence-availability`).flush({
      implemented: false,
      enabled: false,
      accountEntryEnabled: true,
      autoEnsureEnabled: false,
      listEnabled: false,
    });
  });

  it('exposes the list switch without enabling account-entry writes', (done) => {
    service.run(accountId).subscribe((result) => {
      expect(result).toEqual({
        accountId,
        state: 'disabled',
        listEnabled: true,
      });
      http.expectNone(`/api/accounts/${accountId}/recurrences/ensure-current`);
      done();
    });
    http.expectOne(`/api/accounts/${accountId}/recurrence-availability`).flush({
      implemented: false,
      enabled: false,
      accountEntryEnabled: false,
      autoEnsureEnabled: false,
      listEnabled: true,
    });
  });

  it('accepts a confirmed empty CURRENT result with booking templates enabled', (done) => {
    service.run(accountId).subscribe((result) => {
      expect(result).toEqual({
        accountId,
        state: 'complete',
        listEnabled: true,
      });
      done();
    });
    http.expectOne(`/api/accounts/${accountId}/recurrence-availability`).flush({
      implemented: true,
      enabled: true,
      accountEntryEnabled: true,
      autoEnsureEnabled: true,
      listEnabled: true,
    });
    http
      .expectOne({
        method: 'POST',
        url: `/api/accounts/${accountId}/recurrences/ensure-current`,
      })
      .flush({
        accountId,
        currentMonth: '2026-11',
        outcomes: [],
      });
  });

  it('does not turn blocked outcomes into a successful all-current state', (done) => {
    service.run(accountId).subscribe((result) => {
      expect(result.state).toBe('partial');
      done();
    });
    http.expectOne(`/api/accounts/${accountId}/recurrence-availability`).flush({
      implemented: false,
      enabled: false,
      accountEntryEnabled: true,
      autoEnsureEnabled: true,
      listEnabled: false,
    });
    http
      .expectOne({
        method: 'POST',
        url: `/api/accounts/${accountId}/recurrences/ensure-current`,
      })
      .flush({
        accountId,
        currentMonth: '2026-11',
        outcomes: [
          {
            recurrenceId: 'b'.repeat(24),
            occurrenceKey: '2026-11',
            result: 'blocked',
            transactionId: null,
            code: 'INVALID_REFERENCE',
          },
        ],
      });
  });

  it('reports a failed HTTP ensure for a deliberate retry', (done) => {
    service.run(accountId).subscribe((result) => {
      expect(result.state).toBe('failed');
      done();
    });
    http.expectOne(`/api/accounts/${accountId}/recurrence-availability`).flush({
      implemented: false,
      enabled: false,
      accountEntryEnabled: true,
      autoEnsureEnabled: true,
      listEnabled: false,
    });
    http
      .expectOne({
        method: 'POST',
        url: `/api/accounts/${accountId}/recurrences/ensure-current`,
      })
      .flush(
        { code: 'VERSION_STALE' },
        { status: 409, statusText: 'Conflict' },
      );
  });
});
