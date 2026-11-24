import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideStore } from '@ngxs/store';
import { of } from 'rxjs';
import { RecurrenceListComponent } from './recurrence-list.component';
import {
  RecurrenceListState,
  RecurrenceListStateModel,
} from './recurrence-list.state';
import { RecurrenceListService } from './recurrence-list.service';
import { MasterDataApiService } from '../account-management/master-data/services/master-data-api.service';
import { RecurrenceLifecycleService } from './recurrence-lifecycle.service';
import type { AccountMasterDataResponse } from '../account-management/master-data/account-master-data.models';

describe('V10 recurrence list filters and selectors', () => {
  let fixture: ComponentFixture<RecurrenceListComponent>;
  let router: jasmine.SpyObj<Router>;
  let listService: jasmine.SpyObj<RecurrenceListService>;

  beforeEach(async () => {
    const queryParamMap = convertToParamMap({ q: 'Miete', preset: 'active' });
    router = jasmine.createSpyObj<Router>('Router', ['navigate']);
    router.navigate.and.returnValue(Promise.resolve(true));
    listService = jasmine.createSpyObj<RecurrenceListService>('listService', [
      'load',
    ]);
    listService.load.and.returnValue(
      of({
        callerRole: 'owner',
        items: [],
        totalCount: 0,
        previousCursor: null,
        nextCursor: null,
      }),
    );
    const masterData = jasmine.createSpyObj<MasterDataApiService>(
      'masterData',
      ['getMasterData'],
    );
    const response: AccountMasterDataResponse = {
      account: {
        _id: 'a'.repeat(24),
        name: 'Testkonto',
        currency: 'EUR',
        memberCount: 1,
        callerRole: 'owner',
        calendar: {
          zone: {
            effectiveZone: 'Europe/Berlin',
            pendingZone: null,
            effectiveAtUTC: null,
            accountVersion: 0,
          },
          currentMonth: '2026-11',
        },
        settings: {
          dashboard: { historyMonths: 6, topKCategories: 5 },
          alerts: {
            lowBalanceForecastMinor: null,
            carryoverLargeMinor: null,
            stalenessDays: null,
          },
        },
      },
      categories: [],
      members: [],
      meta: {
        uncategorizedTransactionCount: 0,
        hasSingleMemberInfo: true,
        infoHints: [],
        warningHints: [],
      },
    };
    masterData.getMasterData.and.returnValue(of(response));
    await TestBed.configureTestingModule({
      imports: [RecurrenceListComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideStore([RecurrenceListState]),
        {
          provide: ActivatedRoute,
          useValue: {
            queryParamMap: of(queryParamMap),
            snapshot: { queryParamMap },
          },
        },
        { provide: Router, useValue: router },
        { provide: RecurrenceListService, useValue: listService },
        { provide: MasterDataApiService, useValue: masterData },
        {
          provide: RecurrenceLifecycleService,
          useValue: { change: () => of(null) },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(RecurrenceListComponent);
    fixture.componentRef.setInput('accountId', 'a'.repeat(24));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('restores the URL title filter and removes it through its chip', async () => {
    const search = fixture.nativeElement.querySelector(
      'input[name="q"]',
    ) as HTMLInputElement;
    expect(search.value).toBe('Miete');
    expect(fixture.nativeElement.textContent).toContain('Titel: Miete');

    const remove = fixture.nativeElement.querySelector(
      'button[aria-label="Titel: Miete entfernen"]',
    ) as HTMLButtonElement;
    remove.click();
    await fixture.whenStable();

    expect(router.navigate).toHaveBeenCalled();
    const navigation = router.navigate.calls.mostRecent().args[1];
    expect(navigation?.queryParams?.['q']).toBeNull();
  });

  it('exposes list values through pure NGXS selectors', () => {
    const state: RecurrenceListStateModel = {
      accountId: 'a'.repeat(24),
      items: [],
      totalCount: 7,
      previousCursor: 'previous',
      nextCursor: 'next',
      loading: true,
      error: false,
    };
    expect(RecurrenceListState.items(state)).toEqual([]);
    expect(RecurrenceListState.totalCount(state)).toBe(7);
    expect(RecurrenceListState.previousCursor(state)).toBe('previous');
    expect(RecurrenceListState.nextCursor(state)).toBe('next');
    expect(RecurrenceListState.loading(state)).toBeTrue();
    expect(RecurrenceListState.error(state)).toBeFalse();
  });
});
