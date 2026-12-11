import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { Message } from 'primeng/message';
import { InputText } from 'primeng/inputtext';
import { Select } from 'primeng/select';
import { Tag } from 'primeng/tag';
import {
  takeUntilDestroyed,
  toObservable,
  toSignal,
} from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ActivatedRoute,
  NavigationEnd,
  Router,
  RouterLink,
} from '@angular/router';
import { MonthKeySchema, monthKeyFromAnchor } from '@tobu/contracts/calendar';
import {
  RecurrenceCandidatesQuerySchema,
  RecurrenceCandidatesSchema,
  RecurrenceLinkPreviewSchema,
  RecurrenceLinkSchema,
} from '@tobu/contracts/recurrences';
import { bankDateOfStoredValue } from '@/shared/utils/calendar-picker';
import {
  catchError,
  distinctUntilChanged,
  filter,
  map,
  of,
  startWith,
  Subject,
  Subscription,
  switchMap,
  tap,
} from 'rxjs';
import { z } from 'zod';
import { CategoriesDataService } from '../domain/categories-data.service';
import { RecurrenceDetailService } from './recurrence-detail.service';

type Query = z.input<typeof RecurrenceCandidatesQuerySchema>;
type Result = z.output<typeof RecurrenceCandidatesSchema>;
type Candidate = Result['items'][number];
type Screen = { kind: 'loading' | 'error' } | { kind: 'ready'; result: Result };
type LinkPreview = z.output<typeof RecurrenceLinkPreviewSchema>;
type LinkRequest = z.output<typeof RecurrenceLinkSchema>;

function emptyFilters() {
  return {
    title: '',
    categoryId: '',
    amount: null as number | null,
    bookDate: '',
    fromMonth: '',
    toMonth: '',
    status: 'booked' as 'booked' | 'pending',
  };
}

@Component({
  selector: 'tbf-recurrence-link-candidates',
  imports: [
    FormsModule,
    RouterLink,
    ButtonModule,
    Message,
    InputText,
    Select,
    Tag,
  ],
  templateUrl: './recurrence-link-candidates.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecurrenceLinkCandidatesComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly detail = inject(RecurrenceDetailService);
  private readonly categoryApi = inject(CategoriesDataService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly requests = new Subject<Query>();
  private previewRequest?: Subscription;
  private directTransactionId: string | null = null;
  protected readonly linkPreview = signal<LinkPreview | null>(null);
  protected readonly linkBusy = signal(false);
  protected readonly linkError = signal<string | null>(null);
  protected readonly retryLink = signal<LinkRequest | null>(null);
  protected readonly linked = signal(false);
  protected readonly sourceTransactionId = signal<string | null>(null);
  protected readonly directBooking = signal<Candidate | null>(null);
  protected readonly scope = signal({
    accountId: '',
    recurrenceId: '',
    month: '',
  });
  protected readonly screen = signal<Screen>({ kind: 'loading' });
  protected readonly selected = signal<Candidate | null>(null);
  protected readonly query = signal<Query>({ mode: 'suggestions' });
  protected readonly priorPages = signal<(string | null)[]>([]);
  protected readonly filterError = signal(false);
  protected filters = emptyFilters();
  protected targetMonth = '';
  protected readonly financialMonth = monthKeyFromAnchor;
  protected readonly bookingDay = bankDateOfStoredValue;
  protected readonly categories = toSignal(
    toObservable(computed(() => this.scope().accountId)).pipe(
      distinctUntilChanged(),
      switchMap((id) =>
        id
          ? this.categoryApi.getCategoriesForAccountId(id).pipe(
              startWith([]),
              catchError(() => of([])),
            )
          : of([]),
      ),
    ),
    { initialValue: [] },
  );
  protected readonly categoryOptions = computed(() => [
    { label: 'Alle', value: '' },
    ...this.categories().map(({ _id, name }) => ({ label: name, value: _id })),
  ]);
  protected readonly statusOptions = [
    { label: 'Gebucht', value: 'booked' },
    { label: 'Offen', value: 'pending' },
  ];
  protected readonly historyLink = computed(() => {
    const scope = this.scope();
    return [
      '/accounts',
      scope.accountId,
      'transactions',
      'recurrences',
      scope.recurrenceId,
      'history',
    ];
  });

  constructor() {
    // Read all route parameters together at NavigationEnd. Partial updates from an
    // ancestor must not start a search with a new account and the previous target.
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        startWith(null),
        map(() => ({
          accountId:
            this.route.pathFromRoot
              .map((route) => route.snapshot.paramMap.get('accountId'))
              .find(Boolean) ?? '',
          recurrenceId: this.route.snapshot.paramMap.get('recurrenceId') ?? '',
          month: this.route.snapshot.paramMap.get('occurrenceKey') ?? '',
          transactionId:
            this.route.snapshot.queryParamMap.get('linkTransactionId'),
        })),
        distinctUntilChanged(
          (a, b) =>
            a.accountId === b.accountId &&
            a.recurrenceId === b.recurrenceId &&
            a.month === b.month &&
            a.transactionId === b.transactionId,
        ),
        switchMap((scope) => {
          this.scope.set(scope);
          this.directTransactionId = scope.transactionId;
          this.sourceTransactionId.set(scope.transactionId);
          this.directBooking.set(null);
          this.targetMonth = scope.month;
          this.filters = emptyFilters();
          this.priorPages.set([]);
          this.filterError.set(false);
          return this.requests.pipe(
            startWith<Query>({ mode: 'suggestions' }),
            tap((query) => {
              this.clearLink();
              this.query.set(query);
              this.selected.set(null);
              this.screen.set({ kind: 'loading' });
            }),
            switchMap((query) =>
              this.detail
                .loadCandidates(
                  scope.accountId,
                  scope.recurrenceId,
                  scope.month,
                  query,
                )
                .pipe(
                  map((result): Screen => ({ kind: 'ready', result })),
                  catchError(() => of<Screen>({ kind: 'error' })),
                ),
            ),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((screen) => {
        this.screen.set(screen);
        const transactionId = this.directTransactionId;
        if (
          screen.kind === 'ready' &&
          screen.result.linkEnabled &&
          transactionId &&
          (screen.result.target.state === 'open' ||
            screen.result.target.state === 'generatedPending')
        ) {
          this.directTransactionId = null;
          this.openLinkPreview(transactionId);
        }
      });
  }

  protected selectCandidate(item: Candidate): void {
    if (this.linkBusy() || this.retryLink()) return;
    this.clearLink();
    this.selected.set(item);
  }

  protected openLinkPreview(transactionId: string): void {
    this.clearLink();
    const { accountId, recurrenceId, month } = this.scope();
    this.linkBusy.set(true);
    this.previewRequest = this.detail
      .previewLink(accountId, recurrenceId, month, transactionId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (preview) => {
          if (this.sourceTransactionId())
            this.directBooking.set(preview.transaction);
          this.linkPreview.set(preview);
          this.linkBusy.set(false);
        },
        error: () => {
          this.linkBusy.set(false);
          this.linkError.set(
            'Die Vorschau konnte nicht geladen werden. Bitte Buchung und Vorkommen erneut prüfen.',
          );
        },
      });
  }

  protected clearLink(): void {
    this.previewRequest?.unsubscribe();
    this.linkPreview.set(null);
    this.linkBusy.set(false);
    this.retryLink.set(null);
    this.linkError.set(null);
    this.linked.set(false);
  }

  protected confirmLink(): void {
    if (this.linkBusy()) return;
    const preview = this.linkPreview();
    const request =
      this.retryLink() ??
      (preview && {
        expectedVersion: preview.expectedVersion,
        transactionId: preview.transaction.id,
        confirmPendingRemoval: Boolean(preview.pending),
        commandId: crypto.randomUUID(),
        proof: preview.proof,
      });
    if (!request) return;
    const scope = this.scope();
    this.linkBusy.set(true);
    this.detail
      .link(scope.accountId, scope.recurrenceId, scope.month, request)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          if (this.scope() !== scope) return;
          this.clearLink();
          this.selected.set(null);
          this.linked.set(true);
        },
        error: (error: unknown) => {
          if (this.scope() !== scope) return;
          this.linkBusy.set(false);
          this.linkPreview.set(null);
          if (
            !(error instanceof HttpErrorResponse) ||
            error.status === 0 ||
            error.status >= 500
          ) {
            this.retryLink.set(request);
            this.linkError.set(
              'Das Ergebnis ist unklar. Dieselbe Zuordnung kann erneut geprüft werden.',
            );
          } else {
            this.retryLink.set(null);
            this.linkError.set(
              'Die Buchung oder das Vorkommen hat sich geändert. Bitte eine neue Vorschau öffnen.',
            );
          }
        },
      });
  }

  protected chooseMonth(): void {
    const month = MonthKeySchema.safeParse(this.targetMonth);
    if (!month.success) return;
    const scope = this.scope();
    void this.router.navigate(
      [
        '/accounts',
        scope.accountId,
        'transactions',
        'recurrences',
        scope.recurrenceId,
        'occurrences',
        month.data,
        'link-candidates',
      ],
      { queryParamsHandling: 'preserve' },
    );
  }

  protected showSuggestions(): void {
    this.filterError.set(false);
    this.priorPages.set([]);
    this.requests.next({ mode: 'suggestions' });
  }

  protected search(): void {
    const { title, amount, categoryId, fromMonth, toMonth, bookDate, status } =
      this.filters;
    const query: Query = {
      mode: 'search',
      status,
      q: title.trim() || undefined,
      categoryId: categoryId || undefined,
      bookDate: bookDate || undefined,
      fromMonth: fromMonth || undefined,
      toMonth: toMonth || undefined,
      amountMinor:
        amount === null ? undefined : String(Math.round(amount * 100)),
    };
    const valid = RecurrenceCandidatesQuerySchema.safeParse(query).success;
    this.filterError.set(!valid);
    if (!valid) return;
    this.priorPages.set([]);
    this.requests.next(query);
  }

  protected next(cursor: string): void {
    this.priorPages.update((pages) => [...pages, this.query().cursor ?? null]);
    this.requests.next({ ...this.query(), cursor });
  }

  protected previous(): void {
    const pages = this.priorPages();
    if (!pages.length) return;
    this.priorPages.set(pages.slice(0, -1));
    this.requests.next({ ...this.query(), cursor: pages.at(-1) });
  }

  protected retry(): void {
    this.requests.next(this.query());
  }

  protected amount(minor: number, currency: string): string {
    return `${(minor / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
  }
}
