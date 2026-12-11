import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { Message } from 'primeng/message';
import { InputText } from 'primeng/inputtext';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import {
  ActivatedRoute,
  NavigationEnd,
  Router,
  RouterLink,
} from '@angular/router';
import { MonthKeySchema } from '@tobu/contracts/calendar';
import { RecurrenceListSchema } from '@tobu/contracts/recurrences';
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
import { RecurrenceListService } from './recurrence-list.service';
import { RecurrenceDetailService } from './recurrence-detail.service';

type Results = ReturnType<typeof RecurrenceListSchema.parse>;
type Search = { q?: string; cursor?: string };
type View =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; results: Results };

@Component({
  imports: [FormsModule, RouterLink, ButtonModule, Message, InputText],
  templateUrl: './recurrence-link-target.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecurrenceLinkTargetComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly recurrences = inject(RecurrenceListService);
  private readonly detail = inject(RecurrenceDetailService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searches = new Subject<Search>();
  protected readonly context = signal({ accountId: '', transactionId: '' });
  protected readonly search = signal<Search>({});
  protected readonly checking = signal(false);
  protected readonly targetError = signal<string | null>(null);
  protected readonly checkedTarget = signal<{
    recurrenceId: string;
    month: string;
    title: string;
  } | null>(null);
  protected query = '';
  protected month = '';
  protected invalidMonth = false;
  protected readonly view = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      startWith(null),
      map(() => ({
        accountId:
          this.route.pathFromRoot
            .map((route) => route.snapshot.paramMap.get('accountId'))
            .find(Boolean) ?? '',
        transactionId: this.route.snapshot.paramMap.get('transactionId') ?? '',
      })),
      distinctUntilChanged(
        (a, b) =>
          a.accountId === b.accountId && a.transactionId === b.transactionId,
      ),
      switchMap((context) => {
        this.context.set(context);
        this.month =
          MonthKeySchema.safeParse(
            this.route.snapshot.queryParamMap.get('month'),
          ).data ?? '';
        this.query = (
          this.route.snapshot.queryParamMap.get('title') ?? ''
        ).slice(0, 200);
        this.invalidMonth = false;
        this.checking.set(false);
        this.targetError.set(null);
        this.checkedTarget.set(null);
        return this.searches.pipe(
          startWith<Search>({ q: this.query.trim() || undefined }),
          tap((query) => this.search.set(query)),
          switchMap((query) =>
            this.recurrences
              .load(context.accountId, {
                ...query,
                preset: 'all',
                sort: 'title',
              })
              .pipe(
                map((results): View => ({ kind: 'ready', results })),
                catchError(() => of<View>({ kind: 'error' })),
                startWith<View>({ kind: 'loading' }),
              ),
          ),
        );
      }),
    ),
  );

  protected searchByTitle(): void {
    this.searches.next({ q: this.query.trim() || undefined });
  }

  protected page(cursor: string): void {
    this.searches.next({ ...this.search(), cursor });
  }

  protected selectOccurrence(recurrenceId: string): void {
    if (this.checking()) return;
    const month = MonthKeySchema.safeParse(this.month);
    this.invalidMonth = !month.success;
    this.checkedTarget.set(null);
    this.targetError.set(null);
    if (!month.success) return;
    const context = this.context();
    this.checking.set(true);
    this.detail
      .loadCandidates(context.accountId, recurrenceId, month.data, { limit: 1 })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ target, linkEnabled }) => {
          if (context !== this.context()) return;
          this.checking.set(false);
          if (
            linkEnabled &&
            (target.state === 'open' || target.state === 'generatedPending')
          ) {
            this.checkedTarget.set({
              recurrenceId,
              month: month.data,
              title: target.title,
            });
          } else {
            this.targetError.set(
              target.state === 'filled'
                ? 'Dieses Vorkommen ist bereits erfüllt.'
                : 'Dieses Vorkommen steht nicht zur Zuordnung bereit.',
            );
          }
        },
        error: () => {
          if (context !== this.context()) return;
          this.checking.set(false);
          this.targetError.set('Das Vorkommen konnte nicht geprüft werden.');
        },
      });
  }

  protected openComparison(): void {
    const target = this.checkedTarget();
    if (!target || target.month !== this.month) return;
    const { accountId, transactionId } = this.context();
    const sourceId =
      this.route.snapshot.queryParamMap.get('sourceRecurrenceId');
    const sourceMonth = this.route.snapshot.queryParamMap.get(
      'sourceOccurrenceKey',
    );
    if (sourceId && sourceMonth) {
      void this.router.navigate(
        [
          '/accounts',
          accountId,
          'transactions',
          'recurrences',
          sourceId,
          'occurrences',
          sourceMonth,
          'assignment',
        ],
        {
          queryParams: {
            action: 'reassign',
            targetRecurrenceId: target.recurrenceId,
            targetOccurrenceKey: target.month,
            transactionId,
            fromBooking: this.route.snapshot.queryParamMap.get('fromBooking'),
          },
        },
      );
      return;
    }
    void this.router.navigate(
      [
        '/accounts',
        accountId,
        'transactions',
        'recurrences',
        target.recurrenceId,
        'occurrences',
        target.month,
        'link-candidates',
      ],
      { queryParams: { linkTransactionId: transactionId } },
    );
  }
}
