import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import {
  ActivatedRoute,
  NavigationEnd,
  Router,
  RouterLink,
} from '@angular/router';
import {
  catchError,
  defer,
  distinctUntilChanged,
  filter,
  map,
  of,
  startWith,
  Subject,
  switchMap,
  tap,
} from 'rxjs';
import {
  LinkedDeletePreviewSchema,
  QueryTransactionDeleteSchema,
} from '@tobu/contracts/transactions';
import type { z } from 'zod';
import { formatBankDate } from '@/shared/utils/calendar-picker';
import { TransactionsApiService } from '../../domain/transactions-api.service';

type Preview = Extract<
  z.output<typeof LinkedDeletePreviewSchema>,
  { state: 'ready' }
>;
type Confirmation = z.input<typeof QueryTransactionDeleteSchema>;
type Scope = { accountId: string; id: string };

@Component({
  imports: [FormsModule, RouterLink],
  templateUrl: './linked-delete.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LinkedDeleteComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(TransactionsApiService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly reloads = new Subject<void>();
  protected readonly scope = signal<Scope | null>(null);
  protected readonly preview = signal<Preview | null>(null);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly done = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly unresolved = signal<Confirmation | null>(null);
  protected readonly mayReload = signal(false);
  protected choice: Confirmation['currentChoice'];
  protected readonly bankDate = formatBankDate;

  constructor() {
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        startWith(null),
        map(() => ({
          accountId:
            this.route.pathFromRoot
              .map((part) => part.snapshot.paramMap.get('accountId'))
              .find(Boolean) ?? '',
          id: this.route.snapshot.paramMap.get('transactionId') ?? '',
        })),
        distinctUntilChanged(
          (a, b) => a.accountId === b.accountId && a.id === b.id,
        ),
        switchMap((scope) => {
          this.scope.set(scope);
          this.done.set(false);
          this.busy.set(false);
          this.unresolved.set(null);
          this.mayReload.set(false);
          this.error.set(null);
          return this.reloads.pipe(
            startWith(undefined),
            tap(() => {
              this.preview.set(null);
              this.choice = undefined;
              this.loading.set(true);
            }),
            switchMap(() =>
              defer(() =>
                this.api.linkedDeletePreview(scope.accountId, scope.id),
              ).pipe(catchError(() => of(null))),
            ),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((response) => {
        this.loading.set(false);
        this.preview.set(response?.state === 'ready' ? response : null);
        if (!response || response.state !== 'ready')
          this.error.set(
            'Für diese Buchung ist keine Löschvorschau verfügbar.',
          );
      });
  }

  protected money(amountMinor: number, currency: string): string {
    return `${(amountMinor / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
  }

  protected reload(): void {
    if (this.busy() || (this.unresolved() && !this.mayReload())) return;
    this.unresolved.set(null);
    this.mayReload.set(false);
    this.error.set(null);
    this.reloads.next();
  }

  protected remove(): void {
    const scope = this.scope();
    const preview = this.preview();
    if (
      !scope ||
      !preview ||
      this.busy() ||
      this.done() ||
      this.unresolved() ||
      (preview.isCurrent && !this.choice)
    )
      return;
    const confirmation = { proof: preview.proof, currentChoice: this.choice };
    this.error.set(null);
    this.busy.set(true);
    this.api
      .deleteLinkedTransaction(scope.id, confirmation)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          if (scope !== this.scope()) return;
          this.busy.set(false);
          this.done.set(true);
        },
        error: (error: unknown) => {
          if (scope !== this.scope()) return;
          this.busy.set(false);
          if (
            error instanceof HttpErrorResponse &&
            error.status >= 400 &&
            error.status < 500 &&
            error.status !== 404
          ) {
            this.error.set(
              'Der Stand hat sich geändert. Bitte die aktualisierte Vorschau prüfen und erneut bestätigen.',
            );
            this.reloads.next();
          } else {
            this.unresolved.set(confirmation);
            this.verify();
          }
        },
      });
  }

  protected verify(): void {
    const scope = this.scope();
    const confirmation = this.unresolved();
    if (!scope || !confirmation || this.busy()) return;
    this.busy.set(true);
    this.api
      .linkedDeletePreview(scope.accountId, scope.id, confirmation)
      .pipe(
        catchError(() => of(null)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((result) => {
        if (scope !== this.scope()) return;
        this.busy.set(false);
        if (result?.state === 'deleted') {
          this.unresolved.set(null);
          this.error.set(null);
          this.done.set(true);
        } else {
          this.mayReload.set(result?.state === 'unconfirmed');
          this.error.set(
            'Die Löschung konnte noch nicht bestätigt werden. Der gespeicherte Auftrag kann erneut geprüft werden.',
          );
        }
      });
  }
}
