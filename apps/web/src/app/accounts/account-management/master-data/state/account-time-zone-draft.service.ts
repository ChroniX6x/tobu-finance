import { Injectable, inject } from '@angular/core';
import {
  AccountTimeZoneSchema,
  ChangeAccountTimeZoneSchema,
  type ChangeAccountTimeZone,
} from '@tobu/contracts/account-time-zone';
import { AuthStore } from '@/core/auth/services/auth.store';

export interface AccountZoneDraft {
  selectedZone: string;
  message: string | null;
  pending: ChangeAccountTimeZone | null;
}

/** UI recovery only. The existing interceptor owns signed proofs; the server owns authorization and receipts. */
@Injectable({ providedIn: 'root' })
export class AccountTimeZoneDraftService {
  private readonly auth = inject(AuthStore);

  key(accountId: string): string | null {
    let actor = this.auth.user()?.id;
    if (!actor) {
      try {
        // Storage namespace only, never an authorization decision.
        const payload = this.auth.getAccessToken()?.split('.')[1];
        actor = payload
          ? JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))).sub
          : undefined;
      } catch {
        /* no restored identity */
      }
    }
    return typeof actor === 'string' && actor
      ? `tobu-account-zone-draft-v1:${encodeURIComponent(actor)}:${encodeURIComponent(accountId)}`
      : null;
  }

  load(key: string | null, fallback: string): AccountZoneDraft {
    const empty: AccountZoneDraft = {
      selectedZone: fallback,
      message: null,
      pending: null,
    };
    if (!key) return empty;
    try {
      const value: unknown = JSON.parse(sessionStorage.getItem(key) ?? 'null');
      if (!value || typeof value !== 'object') return empty;
      const raw = value as Record<string, unknown>;
      const selected = AccountTimeZoneSchema.safeParse(raw['selectedZone']);
      const pending = ChangeAccountTimeZoneSchema.safeParse(raw['pending']);
      return {
        selectedZone: pending.success
          ? pending.data.timeZone
          : selected.success
            ? selected.data
            : fallback,
        pending: pending.success ? pending.data : null,
        message:
          typeof raw['message'] === 'string'
            ? raw['message'].slice(0, 500)
            : pending.success
              ? 'Ein früherer Speichervorgang ist noch nicht bestätigt. Erneutes Speichern wiederholt denselben Auftrag.'
              : null,
      };
    } catch {
      return empty;
    }
  }

  store(key: string, draft: AccountZoneDraft): void {
    sessionStorage.setItem(key, JSON.stringify(draft));
  }

  prepare(accountId: string, selectedZone: string, expectedVersion: number) {
    const key = this.key(accountId);
    if (!key) throw new Error('Session identity is not restored');
    const current = this.load(key, selectedZone);
    // After an unknown response, keep the SAME version, UUID, body and signed-proof storage key.
    const body =
      current.pending ??
      ChangeAccountTimeZoneSchema.parse({
        timeZone: selectedZone,
        expectedVersion,
        commandId: crypto.randomUUID(),
      });
    this.store(key, {
      selectedZone: body.timeZone,
      pending: body,
      message: current.message,
    });
    return { key, body };
  }
}
