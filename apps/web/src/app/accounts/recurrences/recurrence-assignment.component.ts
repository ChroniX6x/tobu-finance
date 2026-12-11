import { HttpErrorResponse } from '@angular/common/http';
import { ButtonModule } from 'primeng/button';
import { Message } from 'primeng/message';
import { RadioButton } from 'primeng/radiobutton';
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
  RecurrenceAssignmentPreviewSchema,
  RecurrenceReassignSchema,
  RecurrenceUnlinkSchema,
} from '@tobu/contracts/recurrences';
import { monthKeyFromAnchor } from '@tobu/contracts/calendar';
import { bankDateOfStoredValue } from '@/shared/utils/calendar-picker';
import {
  catchError,
  distinctUntilChanged,
  filter,
  map,
  of,
  startWith,
  Subject,
  switchMap,
  tap,
} from 'rxjs';
import type { z } from 'zod';
import { RecurrenceDetailService } from './recurrence-detail.service';

type Preview = z.output<typeof RecurrenceAssignmentPreviewSchema>;
type Command =
  | z.output<typeof RecurrenceReassignSchema>
  | z.output<typeof RecurrenceUnlinkSchema>;
type Choice = 'generate' | 'release';
type Action = 'reassign' | 'unlink';
type PageScope = {
  accountId: string;
  recurrenceId: string;
  month: string;
  action: Action;
  targetRecurrenceId: string | null;
  targetOccurrenceKey: string | null;
  transactionId: string | null;
  fromBooking: boolean;
};

@Component({
  imports: [FormsModule, RouterLink, ButtonModule, Message, RadioButton],
  templateUrl: './recurrence-assignment.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecurrenceAssignmentComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly detail = inject(RecurrenceDetailService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly reloads = new Subject<void>();
  protected readonly scope = signal<PageScope | null>(null);
  protected readonly preview = signal<Preview | null>(null);
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly done = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly retry = signal<Command | null>(null);
  protected choice: Choice | null = null;
  protected readonly bookingDay = bankDateOfStoredValue;
  protected readonly financialMonth = monthKeyFromAnchor;

  protected amount(minor: number, currency: string): string {
    return `${(minor / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
  }

  constructor() {
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        startWith(null),
        map((): PageScope => {
          const { paramMap, queryParamMap } = this.route.snapshot;
          const action =
            queryParamMap.get('action') === 'reassign' ? 'reassign' : 'unlink';
          return {
            accountId:
              this.route.pathFromRoot
                .map((route) => route.snapshot.paramMap.get('accountId'))
                .find(Boolean) ?? '',
            recurrenceId: paramMap.get('recurrenceId') ?? '',
            month: paramMap.get('occurrenceKey') ?? '',
            action,
            targetRecurrenceId:
              action === 'reassign'
                ? queryParamMap.get('targetRecurrenceId')
                : null,
            targetOccurrenceKey:
              action === 'reassign'
                ? queryParamMap.get('targetOccurrenceKey')
                : null,
            transactionId: queryParamMap.get('transactionId'),
            fromBooking: queryParamMap.get('fromBooking') === '1',
          };
        }),
        distinctUntilChanged(
          (first, second) => JSON.stringify(first) === JSON.stringify(second),
        ),
        switchMap((scope) => {
          this.scope.set(scope);
          this.saving.set(false);
          this.done.set(false);
          this.retry.set(null);
          this.error.set(null);
          return this.reloads.pipe(
            startWith(undefined),
            tap(() => {
              this.preview.set(null);
              this.loading.set(true);
              this.choice = null;
            }),
            switchMap(() =>
              this.detail
                .previewAssignment(
                  scope.accountId,
                  scope.recurrenceId,
                  scope.month,
                  scope.targetRecurrenceId,
                  scope.targetOccurrenceKey,
                )
                .pipe(
                  map((preview) =>
                    scope.transactionId &&
                    preview.parent.id !== scope.transactionId
                      ? null
                      : preview,
                  ),
                  catchError(() => of(null)),
                ),
            ),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((preview) => {
        this.preview.set(preview);
        this.loading.set(false);
        if (!preview)
          this.error.set(
            'Die bisherige Zuordnung oder das neue Ziel ist nicht mehr verfügbar.',
          );
      });
  }

  protected reload(): void {
    this.error.set(null);
    this.reloads.next();
  }

  protected confirm(): void {
    const scope = this.scope();
    const preview = this.preview();
    if (!scope || !preview || this.saving() || this.done()) return;
    let request = this.retry();
    if (!request) {
      if (
        (preview.current && !this.choice) ||
        (scope.action === 'reassign' && !preview.target)
      )
        return;
      const base = {
        commandId: crypto.randomUUID(),
        expectedVersion: preview.source.expectedVersion,
        proof: preview.proof,
        currentChoice: this.choice ?? undefined,
      };
      request = preview.target
        ? {
            ...base,
            confirmPendingRemoval: !!preview.pending,
            target: {
              recurrenceId: preview.target.recurrenceId,
              occurrenceKey: preview.target.occurrenceKey,
              expectedVersion: preview.target.expectedVersion,
            },
          }
        : base;
    }
    const sent = request;
    this.saving.set(true);
    this.error.set(null);
    this.detail
      .correctAssignment(
        scope.accountId,
        scope.recurrenceId,
        scope.month,
        sent,
        scope.action,
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          if (scope !== this.scope()) return;
          this.saving.set(false);
          this.retry.set(null);
          this.done.set(true);
        },
        error: (error: unknown) => {
          if (scope !== this.scope()) return;
          this.saving.set(false);
          if (
            !(error instanceof HttpErrorResponse) ||
            error.status === 0 ||
            error.status >= 500
          ) {
            this.retry.set(sent);
            this.error.set(
              'Das Ergebnis ist unklar. Dieselbe Korrektur kann erneut geprüft werden.',
            );
          } else {
            this.retry.set(null);
            this.error.set(
              'Die Zuordnung hat sich geändert. Bitte die aktualisierte Vorschau prüfen und erneut bestätigen.',
            );
            this.reloads.next();
          }
        },
      });
  }
}
