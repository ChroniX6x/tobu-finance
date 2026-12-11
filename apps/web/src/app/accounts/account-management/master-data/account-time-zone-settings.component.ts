import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Store } from '@ngxs/store';
import { DateTime } from 'luxon';
import type { AccountMasterVm } from '@tobu/contracts/master-data';
import { AccountTimeZoneSchema } from '@tobu/contracts/account-time-zone';
import { MasterDataApiService } from './services/master-data-api.service';
import { ReloadMasterData } from './state/master-data-page.actions';
import { LoadAccountOverview } from '../../state/account-overview.actions';
import { AccountTimeZoneDraftService } from './state/account-time-zone-draft.service';

@Component({
  selector: 'tbf-account-time-zone-settings',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (account().calendar; as calendar) {
      <section
        class="my-4 p-4 rounded-xl border border-surface-200 dark:border-surface-700"
        aria-labelledby="account-zone-heading"
      >
        <h3 id="account-zone-heading" class="font-semibold">Kontozeitzone</h3>
        <p>
          Aktuell: {{ calendar.zone.effectiveZone }} · Kontomonat:
          {{ calendar.currentMonth }}
        </p>
        @if (calendar.zone.pendingZone) {
          <p data-testid="pending-account-zone">
            Geplant: {{ calendar.zone.pendingZone }} ab {{ boundaryLabel() }}
          </p>
        }
        <p class="text-sm text-muted-color">
          Änderungen gelten erst ab einer sicheren zukünftigen Monatsgrenze.
          Bestehende Buchungen bleiben erhalten.
        </p>
        @if (account().callerRole === 'owner') {
          <form
            (ngSubmit)="save()"
            class="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end"
          >
            <div class="min-w-0 flex-1">
              <label for="account-time-zone" class="block"
                >Neue Kontozeitzone</label
              >
              <select
                id="account-time-zone"
                name="accountTimeZone"
                class="w-full p-2 border rounded bg-surface-0 dark:bg-surface-900"
                [ngModel]="selectedZone()"
                (ngModelChange)="selectZone($event)"
                [disabled]="saving() || unresolved()"
                aria-describedby="account-zone-help"
              >
                @for (zone of zones(); track zone) {
                  <option [value]="zone">{{ zone }}</option>
                }
              </select>
              <p id="account-zone-help" class="text-sm">
                Eine neue Auswahl ersetzt die Planung. Die aktuelle Zone hebt
                eine Planung auf.
              </p>
            </div>
            <button
              type="submit"
              class="p-2 border rounded"
              [disabled]="saving() || !valid()"
            >
              {{ saving() ? 'Speichern …' : 'Zeitzone speichern' }}
            </button>
          </form>
        }
        @if (message()) {
          <p role="status" aria-live="polite">{{ message() }}</p>
        }
      </section>
    }
  `,
})
export class AccountTimeZoneSettingsComponent {
  readonly account = input.required<AccountMasterVm>();
  readonly selectedZone = signal('Europe/Berlin');
  readonly saving = signal(false);
  readonly unresolved = signal(false);
  readonly message = signal<string | null>(null);
  private readonly api = inject(MasterDataApiService);
  private readonly store = inject(Store);
  private readonly drafts = inject(AccountTimeZoneDraftService);
  private readonly destroyRef = inject(DestroyRef);
  private draftKey: string | null = null;
  private role: string | null = null;
  private epoch = 0;
  readonly valid = computed(
    () => AccountTimeZoneSchema.safeParse(this.selectedZone()).success,
  );
  readonly zones = computed(() =>
    [
      ...new Set(
        [
          'UTC',
          this.account().calendar.zone.effectiveZone,
          this.account().calendar.zone.pendingZone,
          ...Intl.supportedValuesOf('timeZone'),
        ].filter((zone): zone is string => !!zone),
      ),
    ].sort(),
  );
  readonly boundaryLabel = computed(() => {
    const boundary = this.account().calendar.zone.effectiveAtUTC;
    return boundary
      ? DateTime.fromISO(boundary, { zone: 'utc' }).toFormat(
          'dd.LL.yyyy HH:mm',
        ) + ' UTC'
      : '';
  });
  constructor() {
    effect(() => {
      const account = this.account();
      const key = this.drafts.key(account._id);
      if (this.draftKey !== key || this.role !== account.callerRole) {
        this.draftKey = key;
        this.role = account.callerRole;
        this.epoch++;
        this.saving.set(false);
        const fallback =
          account.calendar.zone.pendingZone ??
          account.calendar.zone.effectiveZone;
        const draft = this.drafts.load(key, fallback);
        this.message.set(draft.message);
        this.unresolved.set(!!draft.pending);
        this.selectedZone.set(
          account.callerRole === 'owner' ? draft.selectedZone : fallback,
        );
      }
    });
  }
  selectZone(zone: string) {
    if (
      this.saving() ||
      this.unresolved() ||
      this.account().callerRole !== 'owner'
    )
      return;
    this.selectedZone.set(zone);
    if (this.draftKey && AccountTimeZoneSchema.safeParse(zone).success) {
      try {
        this.drafts.store(this.draftKey, {
          selectedZone: zone,
          pending: null,
          message: null,
        });
      } catch {
        this.message.set(
          'Die Auswahl konnte lokal nicht gesichert werden. Vor dem Speichern muss die Sitzungsablage verfügbar sein.',
        );
      }
    }
  }
  save() {
    const account = this.account();
    if (
      account.callerRole !== 'owner' ||
      !account.calendar ||
      this.saving() ||
      !this.valid()
    )
      return;
    const epoch = this.epoch;
    let intent: ReturnType<AccountTimeZoneDraftService['prepare']>;
    try {
      intent = this.drafts.prepare(
        account._id,
        this.selectedZone(),
        account.calendar.zone.accountVersion,
      );
    } catch {
      this.message.set(
        'Speichern nicht gestartet: Sitzung oder lokale Wiederholungsablage ist nicht verfügbar.',
      );
      return;
    }
    this.saving.set(true);
    this.message.set(null);
    this.api
      .changeTimeZone(account._id, intent.body)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          const selectedZone =
            result.zone.pendingZone ?? result.zone.effectiveZone;
          try {
            this.drafts.store(intent.key, {
              selectedZone,
              pending: null,
              message: 'Kontozeitzone gespeichert.',
            });
          } catch {
            /* Retaining the old intent remains safe: a future retry replays the committed action. */
          }
          if (
            epoch !== this.epoch ||
            this.account()._id !== account._id ||
            this.account().callerRole !== 'owner'
          )
            return;
          this.saving.set(false);
          this.unresolved.set(false);
          this.selectedZone.set(selectedZone);
          this.message.set('Kontozeitzone gespeichert.');
          this.store.dispatch([
            new ReloadMasterData(),
            new LoadAccountOverview(account._id),
          ]);
        },
        error: (error) => {
          const unknown =
            error.status === 0 ||
            error.status >= 500 ||
            error.status === undefined;
          const message = unknown
            ? 'Speichern nicht bestätigt. Die Auswahl bleibt gesperrt, damit derselbe Auftrag sicher wiederholt werden kann.'
            : error.status === 409
              ? 'Das Konto wurde inzwischen geändert. Bitte den aktualisierten Stand prüfen und erneut entscheiden.'
              : error.status === 401 ||
                  error.status === 403 ||
                  error.status === 404
                ? 'Diese Änderung ist nicht mehr erlaubt. Der Kontostand wird neu geladen.'
                : 'Die Änderung wurde abgelehnt. Bitte die Auswahl prüfen.';
          try {
            this.drafts.store(intent.key, {
              selectedZone: intent.body.timeZone,
              pending: unknown ? intent.body : null,
              message,
            });
          } catch {
            /* Original intent was saved before HTTP; preserve it rather than inventing a new action. */
          }
          if (epoch !== this.epoch || this.account()._id !== account._id)
            return;
          this.saving.set(false);
          this.unresolved.set(unknown);
          this.message.set(message);
          this.store.dispatch(new ReloadMasterData());
        },
      });
  }
}
