import { CurrencyPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import {
  RecurrenceDetailSchema,
  RecurrenceHistorySchema,
  RecurrenceRevisionsSchema,
} from '@tobu/contracts/recurrence-mvp';
import type { AccountMasterDataResponse } from '../account-management/master-data/account-master-data.models';
import {
  catchError,
  combineLatest,
  distinctUntilChanged,
  map,
  type Observable,
  of,
  switchMap,
  tap,
} from 'rxjs';
import { RecurrenceDetailService } from './recurrence-detail.service';

type Section = 'detail' | 'history' | 'revisions';
type Category = AccountMasterDataResponse['categories'][number];
type Member = AccountMasterDataResponse['members'][number];
type Detail = ReturnType<typeof RecurrenceDetailSchema.parse>;
type History = ReturnType<typeof RecurrenceHistorySchema.parse>;
type Revisions = ReturnType<typeof RecurrenceRevisionsSchema.parse>;
type Screen =
  | { kind: 'detail'; data: Detail }
  | { kind: 'history'; data: History }
  | { kind: 'revisions'; data: Revisions }
  | { kind: 'missing' }
  | { kind: 'error' };

@Component({
  selector: 'tbf-recurrence-detail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CurrencyPipe, FormsModule],
  templateUrl: './recurrence-detail.component.html',
  styleUrl: './recurrence-detail.component.scss',
})
export class RecurrenceDetailComponent {
  readonly accountId = input.required<string>();
  readonly recurrenceId = input.required<string>();
  readonly section = input.required<Section>();
  readonly categories = input<Category[]>([]);
  readonly members = input<Member[]>([]);
  readonly currency = input('EUR');

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly service = inject(RecurrenceDetailService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly loading = signal(true);
  protected readonly screen = signal<Screen | null>(null);
  protected readonly historyStatus = signal('');
  protected readonly historySource = signal('');
  protected readonly historyFromMonth = signal('');
  protected readonly historyToMonth = signal('');
  protected readonly detail = computed(() => {
    const value = this.screen();
    return value?.kind === 'detail' ? value.data : null;
  });
  protected readonly history = computed(() => {
    const value = this.screen();
    return value?.kind === 'history' ? value.data : null;
  });
  protected readonly revisions = computed(() => {
    const value = this.screen();
    return value?.kind === 'revisions' ? value.data : null;
  });
  protected readonly error = computed(() => this.screen()?.kind === 'error');
  protected readonly missing = computed(
    () => this.screen()?.kind === 'missing',
  );

  constructor() {
    combineLatest([
      toObservable(this.accountId),
      toObservable(this.recurrenceId),
      toObservable(this.section),
      this.route.queryParamMap,
    ])
      .pipe(
        map(([accountId, recurrenceId, section, params]) => ({
          accountId,
          recurrenceId,
          section,
          historyCursor: params.get('historyCursor') ?? undefined,
          historyStatus: params.get('historyStatus') ?? undefined,
          historySource: params.get('historySource') ?? undefined,
          historyFromMonth: params.get('historyFromMonth') ?? undefined,
          historyToMonth: params.get('historyToMonth') ?? undefined,
          revisionsCursor: params.get('revisionsCursor') ?? undefined,
        })),
        distinctUntilChanged(
          (left, right) => JSON.stringify(left) === JSON.stringify(right),
        ),
        tap((value) => {
          this.loading.set(true);
          this.historyStatus.set(value.historyStatus ?? '');
          this.historySource.set(value.historySource ?? '');
          this.historyFromMonth.set(value.historyFromMonth ?? '');
          this.historyToMonth.set(value.historyToMonth ?? '');
        }),
        switchMap((value) => {
          if (!value.accountId || !value.recurrenceId)
            return of({ kind: 'missing' } as const);
          let result: Observable<Screen>;
          if (value.section === 'history') {
            result = this.service
              .loadHistory(value.accountId, value.recurrenceId, {
                cursor: value.historyCursor,
                status: value.historyStatus,
                source: value.historySource,
                fromMonth: value.historyFromMonth,
                toMonth: value.historyToMonth,
              })
              .pipe(map((data): Screen => ({ kind: 'history', data })));
          } else if (value.section === 'revisions') {
            result = this.service
              .loadRevisions(value.accountId, value.recurrenceId, {
                cursor: value.revisionsCursor,
              })
              .pipe(map((data): Screen => ({ kind: 'revisions', data })));
          } else {
            result = this.service
              .loadDetail(value.accountId, value.recurrenceId)
              .pipe(map((data): Screen => ({ kind: 'detail', data })));
          }
          return result.pipe(catchError(() => of<Screen>({ kind: 'error' })));
        }),
        tap(() => this.loading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((value) => this.screen.set(value));
  }

  protected categoryName(categoryId: string): string {
    return (
      this.categories().find((category) => category.categoryId === categoryId)
        ?.name ?? 'Unbekannte Kategorie'
    );
  }

  protected memberName(memberId: string): string {
    return (
      this.members().find((member) => member.memberId === memberId)?.name ??
      'Unbekanntes Mitglied'
    );
  }

  protected signedAmount(
    amountMinor: number,
    type: 'income' | 'expense',
  ): number {
    return type === 'expense' ? -amountMinor / 100 : amountMinor / 100;
  }

  protected plannedDate(month: string, dayOfMonth: number | null): string {
    const [year, monthNumber] = month.split('-');
    return dayOfMonth === null
      ? `${monthNumber}/${year}`
      : `${String(dayOfMonth).padStart(2, '0')}.${monthNumber}.${year}`;
  }

  protected statusLabel(status: string): string {
    return (
      {
        generated: 'Erzeugt',
        manualLinked: 'Manuell zugeordnet',
        skipped: 'Ausgesetzt',
        intentionallyReleased: 'Freigegeben',
      }[status] ?? status
    );
  }

  protected actualStatus(occurrence: Detail['recent'][number]): string {
    if (occurrence.parent?.status === 'booked' && occurrence.parent.bookDate) {
      const date = occurrence.parent.bookDate.slice(0, 10);
      return `Gebucht am ${date}`;
    }
    return occurrence.parent?.status === 'pending'
      ? 'Noch offen'
      : this.statusLabel(occurrence.resolution);
  }

  protected actualDate(occurrence: Detail['recent'][number]): string | null {
    const parent = occurrence.parent;
    return parent?.status === 'booked' && parent.bookDate
      ? parent.bookDate.slice(0, 10)
      : null;
  }

  protected allIntervalMonths(intervalMonths: number): string {
    return `alle ${intervalMonths} Monate`;
  }

  protected routeHasHistoryCursor(): boolean {
    return this.route.snapshot.queryParamMap.has('historyCursor');
  }

  protected routeHasRevisionsCursor(): boolean {
    return this.route.snapshot.queryParamMap.has('revisionsCursor');
  }

  protected applyHistoryFilters(): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        historyStatus: this.historyStatus() || null,
        historySource: this.historySource() || null,
        historyFromMonth: this.historyFromMonth() || null,
        historyToMonth: this.historyToMonth() || null,
        historyCursor: null,
      },
      queryParamsHandling: 'merge',
    });
  }

  protected nextHistoryPage(): void {
    const next = this.history()?.nextCursor;
    if (!next) return;
    void this.navigateQuery({ historyCursor: next });
  }

  protected previousHistoryPage(): void {
    if (!this.routeHasHistoryCursor()) return;
    void this.navigateQuery({
      historyCursor: this.history()?.previousCursor ?? null,
    });
  }

  protected nextRevisionPage(): void {
    const next = this.revisions()?.nextCursor;
    if (next) void this.navigateQuery({ revisionsCursor: next });
  }

  protected previousRevisionPage(): void {
    if (!this.routeHasRevisionsCursor()) return;
    void this.navigateQuery({
      revisionsCursor: this.revisions()?.previousCursor ?? null,
    });
  }

  protected openSection(section: Section): void {
    const suffix = section === 'detail' ? [] : [section];
    void this.router.navigate(
      [
        '/accounts',
        this.accountId(),
        'transactions',
        'recurrences',
        this.recurrenceId(),
        ...suffix,
      ],
      { queryParamsHandling: 'preserve' },
    );
  }

  protected closeDetails(): void {
    void this.router.navigate(['/accounts', this.accountId(), 'transactions'], {
      queryParamsHandling: 'preserve',
    });
  }

  protected edit(): void {
    void this.router.navigate([
      '/accounts',
      this.accountId(),
      'transactions',
      'recurrences',
      this.recurrenceId(),
      'edit',
    ]);
  }

  private navigateQuery(queryParams: Record<string, string | null>): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams,
      queryParamsHandling: 'merge',
    });
  }
}
