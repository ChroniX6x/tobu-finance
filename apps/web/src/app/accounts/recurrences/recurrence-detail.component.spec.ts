import { registerLocaleData } from '@angular/common';
import localeDe from '@angular/common/locales/de';
import { provideHttpClient } from '@angular/common/http';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NgModel } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { RecurrenceHistorySchema } from '@tobu/contracts/recurrences';
import { of } from 'rxjs';
import { API_BASE_URL } from '@/core/api-base-url.token';
import { RecurrenceDetailComponent } from './recurrence-detail.component';
import { RecurrenceDetailService } from './recurrence-detail.service';

describe('V16 recurrence execution history', () => {
  const accountId = 'a'.repeat(24);
  const recurrenceId = 'b'.repeat(24);
  const sourceRevisionId = 'c'.repeat(24);
  const parentId = 'd'.repeat(24);
  const assignment = {
    recurrenceId,
    sourceRevisionId,
    occurrenceKey: '2026-10',
  };
  let fixture: ComponentFixture<RecurrenceDetailComponent>;
  let service: jasmine.SpyObj<RecurrenceDetailService>;

  beforeEach(() => {
    registerLocaleData(localeDe);
    service = jasmine.createSpyObj<RecurrenceDetailService>('detailService', [
      'loadHistory',
    ]);
    TestBed.configureTestingModule({
      imports: [RecurrenceDetailComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideRouter([]),
        { provide: API_BASE_URL, useValue: '' },
        { provide: RecurrenceDetailService, useValue: service },
      ],
    });
  });

  async function render(body: unknown): Promise<HTMLElement> {
    service.loadHistory.and.returnValue(
      of(RecurrenceHistorySchema.parse(body)),
    );
    fixture = TestBed.createComponent(RecurrenceDetailComponent);
    fixture.componentRef.setInput('accountId', accountId);
    fixture.componentRef.setInput('recurrenceId', recurrenceId);
    fixture.componentRef.setInput('section', 'history');
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('separates planned data from actual bank date, financial month and parent link', async () => {
    const root = await render({
      items: [
        {
          id: 'e'.repeat(24),
          accountId,
          ...assignment,
          resolution: 'manualLinked',
          planned: {
            dueDate: '2026-10-31',
            amountMinor: 42000,
            revisionOrdinal: 2,
          },
          parent: {
            id: parentId,
            accountId,
            title: 'November rent',
            categoryId: null,
            type: 'expense',
            status: 'booked',
            amountMinor: 45000,
            bookDate: '2026-11-03T00:00:00.000Z',
            month: '2026-11-01T00:00:00.000Z',
            isFromSharedAccount: true,
            paidByMemberId: null,
            mutationVersion: 1,
            provenance: {
              origin: 'manual',
              generatedFrom: null,
              currentAssignment: assignment,
            },
          },
        },
      ],
      totalCount: 1,
      hasHistory: true,
      nextCursor: null,
      previousCursor: null,
    });
    const row = root.querySelector('.history-row');
    for (const value of [
      '2026-10-31',
      '2026-11-03',
      'Buchungsmonat: 2026-11',
      '420,00',
      '450,00',
      'Quellrevision: 2',
      'Manuell zugeordnet',
    ]) {
      expect(row?.textContent).toContain(value);
    }
    const links = Array.from(row?.querySelectorAll('a') ?? []);
    const link = (label: string) =>
      links.find((item) => item.textContent.trim() === label);
    expect(link('Buchung öffnen')?.getAttribute('href')).toBe(
      `/accounts/${accountId}/transactions?transactionId=${parentId}`,
    );
    expect(link('Quellversion ansehen')?.getAttribute('href')).toBe(
      `/accounts/${accountId}/transactions/recurrences/${recurrenceId}/revisions?revisionId=${sourceRevisionId}`,
    );
    expect(row?.querySelector('button')).toBeNull();
  });

  it('distinguishes filtered empty results and resets the cursor for a sort change', async () => {
    const root = await render({
      items: [],
      totalCount: 0,
      hasHistory: true,
      nextCursor: null,
      previousCursor: null,
    });
    expect(root.textContent).toContain('Keine passenden Verlaufseinträge.');
    const router = TestBed.inject(Router);
    const navigate = spyOn(router, 'navigate').and.resolveTo(true);
    const sort = fixture.debugElement.query(
      By.css('p-select[name="historyDirection"]'),
    );
    sort.injector.get(NgModel).viewToModelUpdate('asc');
    await fixture.whenStable();
    root.querySelector<HTMLFormElement>('.history-filters')!.requestSubmit();
    expect(navigate).toHaveBeenCalledWith(
      [],
      jasmine.objectContaining({
        queryParams: jasmine.objectContaining({
          historyDirection: 'asc',
          historyCursor: null,
        }),
      }),
    );
  });

  it('shows a separate empty state for a template without occurrences', async () => {
    const root = await render({
      items: [],
      totalCount: 0,
      hasHistory: false,
      nextCursor: null,
      previousCursor: null,
    });
    expect(root.textContent).toContain(
      'Für diese Vorlage gibt es noch keinen Verlauf.',
    );
  });
});
