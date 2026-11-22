import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Store } from '@ngxs/store';
import { of, Subject } from 'rxjs';
import type { AccountCalendar } from '@tobu/contracts/account-time-zone';
import type { AccountMasterVm } from '@tobu/contracts/master-data';
import { AuthStore } from '@/core/auth/services/auth.store';
import { AccountTimeZoneSettingsComponent } from './account-time-zone-settings.component';
import { MasterDataApiService } from './services/master-data-api.service';

describe('P04 account time-zone settings', () => {
  let api: jasmine.SpyObj<MasterDataApiService>;
  let store: { dispatch: jasmine.Spy };
  const calendar: AccountCalendar = {
    zone: {
      effectiveZone: 'Europe/Berlin',
      pendingZone: null,
      effectiveAtUTC: null,
      accountVersion: 0,
    },
    currentMonth: '2026-10',
  };
  const account = (
    id = 'a'.repeat(24),
    callerRole: 'owner' | 'member' = 'owner',
    snapshot = calendar,
  ): AccountMasterVm => ({
    _id: id,
    name: 'Account',
    currency: 'EUR',
    memberCount: 1,
    callerRole,
    calendar: snapshot,
    settings: {
      dashboard: { historyMonths: 6, topKCategories: 5 },
      alerts: {
        lowBalanceForecastMinor: null,
        carryoverLargeMinor: null,
        stalenessDays: null,
      },
    },
  });
  beforeEach(() => {
    api = jasmine.createSpyObj<MasterDataApiService>('api', ['changeTimeZone']);
    store = {
      dispatch: jasmine.createSpy('dispatch').and.returnValue(of(null)),
    };
    TestBed.configureTestingModule({
      imports: [AccountTimeZoneSettingsComponent],
      providers: [
        AuthStore,
        { provide: Store, useValue: store },
        { provide: MasterDataApiService, useValue: api },
      ],
    });
    TestBed.inject(AuthStore).setAccessToken(
      'header.' +
        btoa(JSON.stringify({ sub: 'p04-component-user' })) +
        '.signature',
    );
  });
  afterEach(() => {
    for (const key of Object.keys(sessionStorage).filter((key) =>
      key.startsWith('tobu-account-zone-draft-v1:p04-component-user:'),
    ))
      sessionStorage.removeItem(key);
  });
  const mount = async (vm = account()) => {
    const fixture = TestBed.createComponent(AccountTimeZoneSettingsComponent);
    fixture.componentRef.setInput('account', vm);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
  };
  it('keeps exact intent, selected zone and error across component destruction and a newer readback version', async () => {
    const reply = new Subject<AccountCalendar>();
    api.changeTimeZone.and.returnValue(reply);
    const fixture = await mount();
    fixture.componentInstance.selectZone('America/New_York');
    fixture.componentInstance.save();
    const first = api.changeTimeZone.calls.mostRecent().args[1];
    reply.error(
      new HttpErrorResponse({ status: 503, statusText: 'Unknown commit' }),
    );
    fixture.destroy();
    const retryReply = new Subject<AccountCalendar>();
    api.changeTimeZone.and.returnValue(retryReply);
    const recreated = await mount(
      account('a'.repeat(24), 'owner', {
        ...calendar,
        zone: { ...calendar.zone, accountVersion: 9 },
      }),
    );
    const select = recreated.nativeElement.querySelector(
      'select',
    ) as HTMLSelectElement;
    expect(select.disabled).toBeTrue();
    expect(select.value).toBe('America/New_York');
    expect(recreated.nativeElement.textContent).toContain(
      'Speichern nicht bestätigt',
    );
    recreated.componentInstance.save();
    expect(api.changeTimeZone.calls.mostRecent().args[1]).toEqual(first);
    retryReply.next({
      ...calendar,
      zone: {
        ...calendar.zone,
        pendingZone: 'America/New_York',
        effectiveAtUTC: '2026-11-01T04:00:00.000Z',
        accountVersion: 9,
      },
    });
    recreated.detectChanges();
    expect(recreated.componentInstance.unresolved()).toBeFalse();
    expect(recreated.nativeElement.textContent).toContain(
      'Kontozeitzone gespeichert',
    );
  });
  it('blocks member saves and ignores a late response after account or role changes', async () => {
    const reply = new Subject<AccountCalendar>();
    api.changeTimeZone.and.returnValue(reply);
    const fixture = await mount();
    fixture.componentInstance.selectZone('America/New_York');
    fixture.componentInstance.save();
    fixture.componentRef.setInput('account', account('b'.repeat(24), 'member'));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.componentInstance.save();
    expect(api.changeTimeZone).toHaveBeenCalledTimes(1);
    expect(fixture.nativeElement.querySelector('select')).toBeNull();
    reply.next({ ...calendar, zone: { ...calendar.zone, accountVersion: 2 } });
    expect(store.dispatch).not.toHaveBeenCalled();
  });
  it('preserves the selection across a known conflict but starts no write when local recovery storage fails', async () => {
    const reply = new Subject<AccountCalendar>();
    api.changeTimeZone.and.returnValue(reply);
    const fixture = await mount();
    fixture.componentInstance.selectZone('Asia/Tokyo');
    fixture.componentInstance.save();
    reply.error(new HttpErrorResponse({ status: 409, statusText: 'Conflict' }));
    fixture.destroy();
    const recreated = await mount(
      account('a'.repeat(24), 'owner', {
        ...calendar,
        zone: { ...calendar.zone, accountVersion: 2 },
      }),
    );
    expect(recreated.componentInstance.selectedZone()).toBe('Asia/Tokyo');
    expect(recreated.componentInstance.unresolved()).toBeFalse();
    expect(recreated.nativeElement.textContent).toContain(
      'inzwischen geändert',
    );
    spyOn(Storage.prototype, 'setItem').and.throwError('storage unavailable');
    recreated.componentInstance.save();
    expect(api.changeTimeZone).toHaveBeenCalledTimes(1);
    expect(recreated.componentInstance.message()).toContain(
      'Speichern nicht gestartet',
    );
  });
});
