import { TestBed } from '@angular/core/testing';
import { AuthStore } from '@/core/auth/services/auth.store';
import { AccountTimeZoneDraftService } from './account-time-zone-draft.service';

describe('P04 zone intent recovery', () => {
  const account = 'a'.repeat(24);
  const otherAccount = 'b'.repeat(24);
  let auth: AuthStore;
  let drafts: AccountTimeZoneDraftService;
  const actor = (id: string) =>
    auth.setAccessToken(
      'header.' + btoa(JSON.stringify({ sub: id })) + '.signature',
    );
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [AuthStore, AccountTimeZoneDraftService],
    });
    auth = TestBed.inject(AuthStore);
    actor('p04-draft-user');
    drafts = TestBed.inject(AccountTimeZoneDraftService);
  });
  afterEach(() => {
    for (const key of Object.keys(sessionStorage).filter((key) =>
      key.startsWith('tobu-account-zone-draft-v1:p04-'),
    ))
      sessionStorage.removeItem(key);
  });
  it('retains the exact version and UUID across reload and unknown-result retries', () => {
    const first = drafts.prepare(account, 'America/New_York', 0);
    const recreated = TestBed.runInInjectionContext(
      () => new AccountTimeZoneDraftService(),
    );
    const retry = recreated.prepare(account, 'Asia/Tokyo', 17);
    expect(retry).toEqual(first);
    expect(recreated.load(first.key, 'Europe/Berlin').selectedZone).toBe(
      'America/New_York',
    );
    expect(recreated.load(first.key, 'Europe/Berlin').message).toContain(
      'nicht bestätigt',
    );
    recreated.store(first.key, {
      selectedZone: 'America/New_York',
      pending: null,
      message: 'Known conflict: decide again',
    });
    const newDecision = recreated.prepare(account, 'Asia/Tokyo', 17);
    expect(newDecision.body.expectedVersion).toBe(17);
    expect(newDecision.body.commandId).not.toBe(first.body.commandId);
  });
  it('isolates accounts and signed-in users, and fails before sending when storage is unavailable', () => {
    const first = drafts.prepare(account, 'America/New_York', 1);
    const other = drafts.prepare(otherAccount, 'Asia/Tokyo', 3);
    expect(other.key).not.toBe(first.key);
    actor('p04-second-user');
    const otherUser = drafts.prepare(account, 'UTC', 5);
    expect(otherUser.key).not.toBe(first.key);
    expect(otherUser.body.timeZone).toBe('UTC');
    spyOn(Storage.prototype, 'setItem').and.throwError('storage unavailable');
    expect(() => drafts.prepare(otherAccount, 'UTC', 7)).toThrowError(
      'storage unavailable',
    );
  });
});
