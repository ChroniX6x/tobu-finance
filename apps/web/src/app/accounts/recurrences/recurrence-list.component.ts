import { CurrencyPipe, registerLocaleData } from '@angular/common';
import localeDe from '@angular/common/locales/de';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import type { MenuItem } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { MenuModule } from 'primeng/menu';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { TagModule } from 'primeng/tag';
import { select, Store } from '@ngxs/store';
import { formatBankDate } from '@/shared/utils/calendar-picker';
import {
  catchError,
  combineLatest,
  distinctUntilChanged,
  EMPTY,
  map,
  of,
  switchMap,
} from 'rxjs';
import {
  RecurrenceListQuerySchema,
  RecurrenceMutationResultSchema,
} from '@tobu/contracts/recurrences';
import { MasterDataApiService } from '../account-management/master-data/services/master-data-api.service';
import type { AccountMasterDataResponse } from '../account-management/master-data/account-master-data.models';
import {
  LoadRecurrenceList,
  RecurrenceListState,
} from './recurrence-list.state';
import { RecurrenceDetailComponent } from './recurrence-detail.component';
import { RecurrenceLifecycleService } from './recurrence-lifecycle.service';
import {
  RecurrenceListReturn,
  recurrenceListParams,
} from './recurrence-navigation';

registerLocaleData(localeDe);

type Query = ReturnType<typeof RecurrenceListQuerySchema.parse>;
type Preset = Query['preset'];
type Sort = Query['sort'];
type FilterKey =
  | 'q'
  | 'preset'
  | 'categoryId'
  | 'type'
  | 'source'
  | 'paidByMemberId'
  | 'intervalMonths';
type Category = AccountMasterDataResponse['categories'][number];
type Member = AccountMasterDataResponse['members'][number];

function parseListQuery(raw: Record<string, string | undefined>): {
  query: Query;
  invalid: boolean;
} {
  const candidate = { ...raw };
  let parsed = RecurrenceListQuerySchema.safeParse(candidate);
  const invalid = !parsed.success;
  while (!parsed.success) {
    const invalidKeys = new Set(
      parsed.error.issues
        .map((issue) => issue.path[0])
        .filter(
          (key): key is string =>
            typeof key === 'string' && Object.hasOwn(candidate, key),
        ),
    );
    if (invalidKeys.size === 0)
      return { query: RecurrenceListQuerySchema.parse({}), invalid: true };
    for (const key of invalidKeys) delete candidate[key];
    parsed = RecurrenceListQuerySchema.safeParse(candidate);
  }
  return { query: parsed.data, invalid };
}

@Component({
  selector: 'tbf-recurrence-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CurrencyPipe,
    FormsModule,
    ButtonModule,
    InputTextModule,
    MenuModule,
    MessageModule,
    SelectModule,
    TagModule,
    RecurrenceDetailComponent,
  ],
  templateUrl: './recurrence-list.component.html',
  styleUrl: './recurrence-list.component.scss',
})
export class RecurrenceListComponent {
  readonly accountId = input.required<string>();
  readonly selectedRecurrenceId = input<string | null>(null);
  readonly detailSection = input<'detail' | 'history' | 'revisions'>('detail');
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly store = inject(Store);
  private readonly masterData = inject(MasterDataApiService);
  private readonly lifecycle = inject(RecurrenceLifecycleService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly listReturn = inject(RecurrenceListReturn);
  private readonly listAccount = signal('');

  protected readonly items = select(RecurrenceListState.items);
  protected readonly totalCount = select(RecurrenceListState.totalCount);
  protected readonly previousCursor = select(
    RecurrenceListState.previousCursor,
  );
  protected readonly nextCursor = select(RecurrenceListState.nextCursor);
  protected readonly loading = select(RecurrenceListState.loading);
  protected readonly loadError = select(RecurrenceListState.error);
  protected readonly categories = signal<Category[]>([]);
  protected readonly members = signal<Member[]>([]);
  protected readonly currency = signal('EUR');
  protected readonly query = signal<Query>(RecurrenceListQuerySchema.parse({}));
  protected readonly searchText = signal('');
  protected readonly preset = signal<Preset>('active');
  protected readonly categoryId = signal('');
  protected readonly type = signal<'' | 'income' | 'expense'>('');
  protected readonly source = signal<'' | 'shared' | 'private'>('');
  protected readonly paidByMemberId = signal('');
  protected readonly intervalMonths = signal('');
  protected readonly sort = signal<Sort>('nextDue');
  protected readonly direction = signal<'asc' | 'desc'>('asc');
  protected readonly filterError = signal(false);
  protected readonly lifecycleError = signal('');
  protected readonly lifecycleBusyId = signal<string | null>(null);
  protected readonly categoryOptions = computed(() => [
    { label: 'Alle Kategorien', value: '' },
    ...this.categories().map(({ categoryId, name }) => ({
      label: name ?? 'Ohne Namen',
      value: categoryId,
    })),
  ]);
  protected readonly memberOptions = computed(() => [
    { label: 'Alle Mitglieder', value: '' },
    ...this.members().map(({ memberId, name }) => ({
      label: name,
      value: memberId,
    })),
  ]);
  protected readonly typeOptions = [
    { label: 'Einnahmen und Ausgaben', value: '' },
    { label: 'Einnahme', value: 'income' },
    { label: 'Ausgabe', value: 'expense' },
  ];
  protected readonly sourceOptions = [
    { label: 'Gemeinschaftlich und privat', value: '' },
    { label: 'Gemeinschaftlich', value: 'shared' },
    { label: 'Privat', value: 'private' },
  ];
  protected readonly sortOptions = [
    { label: 'Nächster Termin', value: 'nextDue' },
    { label: 'Name', value: 'title' },
    { label: 'Betrag', value: 'amount' },
    { label: 'Kategorie', value: 'category' },
    { label: 'Letzte Änderung', value: 'updated' },
    { label: 'Offene Aufgaben', value: 'openTasks' },
  ];
  protected readonly directionOptions = [
    { label: 'Aufsteigend', value: 'asc' },
    { label: 'Absteigend', value: 'desc' },
  ];
  protected readonly rowMenus = computed(() => {
    const busy = this.lifecycleBusyId();
    return new Map(
      this.items().map((item) => {
        const { id, isActive } = item.recurrence;
        const entries: MenuItem[] = [
          {
            label: 'Details anzeigen',
            icon: 'pi pi-eye',
            command: () => this.showDetails(id),
          },
          {
            label:
              busy === id
                ? 'Wird gespeichert …'
                : isActive
                  ? 'Deaktivieren'
                  : 'Aktivieren',
            icon: isActive ? 'pi pi-pause' : 'pi pi-play',
            disabled: busy !== null,
            command: () => this.changeLifecycle(item),
          },
        ];
        return [id, entries];
      }),
    );
  });
  protected readonly canGoBack = computed(() => !!this.query().cursor);
  protected readonly hasSearchFilters = computed(() =>
    this.filterChips().some((chip) => chip.key !== 'preset'),
  );
  protected readonly filterChips = computed(() => {
    const query = this.query();
    const chips: { key: FilterKey; label: string }[] = [];
    if (query.q) chips.push({ key: 'q', label: `Titel: ${query.q}` });
    if (query.preset !== 'active')
      chips.push({
        key: 'preset',
        label: `Ansicht: ${this.presetLabel(query.preset)}`,
      });
    if (query.categoryId) {
      const name = this.categories().find(
        (category) => category.categoryId === query.categoryId,
      )?.name;
      chips.push({
        key: 'categoryId',
        label: `Kategorie: ${name ?? 'Unbekannt'}`,
      });
    }
    if (query.type)
      chips.push({
        key: 'type',
        label: `Art: ${query.type === 'income' ? 'Einnahme' : 'Ausgabe'}`,
      });
    if (query.source)
      chips.push({
        key: 'source',
        label: `Quelle: ${query.source === 'private' ? 'Privat' : 'Gemeinschaftlich'}`,
      });
    if (query.paidByMemberId) {
      const name = this.members().find(
        (member) => member.memberId === query.paidByMemberId,
      )?.name;
      chips.push({
        key: 'paidByMemberId',
        label: `Mitglied: ${name ?? 'Unbekannt'}`,
      });
    }
    if (query.intervalMonths)
      chips.push({
        key: 'intervalMonths',
        label: `Intervall: ${query.intervalMonths} Monate`,
      });
    return chips;
  });

  constructor() {
    afterRenderEffect(() => {
      if (
        this.selectedRecurrenceId() ||
        this.listAccount() !== this.accountId() ||
        this.loading()
      )
        return;
      const element = this.host.nativeElement;
      const bookmark = this.listReturn.take(
        this.accountId(),
        this.route.snapshot.queryParamMap,
      );
      if (!bookmark) return;
      const row = Array.from(
        element.querySelectorAll<HTMLButtonElement>('[data-recurrence-select]'),
      ).find(
        (button) =>
          button.dataset['recurrenceSelect'] === bookmark.recurrenceId,
      );
      const target =
        row ??
        element.querySelector<HTMLElement>(
          bookmark.recurrenceId
            ? '#recurrence-list-title'
            : '[data-create-template]',
        );
      target?.focus({ preventScroll: true });
      element.ownerDocument.defaultView?.scrollTo(0, bookmark.scrollTop);
      if (target && !row && bookmark.recurrenceId)
        target.scrollIntoView({ block: 'nearest' });
    });

    combineLatest([toObservable(this.accountId), this.route.queryParamMap])
      .pipe(
        map(([accountId, params]) => {
          const raw = {
            q: params.get('q') ?? undefined,
            preset: params.get('preset') ?? undefined,
            categoryId: params.get('categoryId') ?? undefined,
            type: params.get('type') ?? undefined,
            source: params.get('source') ?? undefined,
            paidByMemberId: params.get('paidByMemberId') ?? undefined,
            intervalMonths: params.get('intervalMonths') ?? undefined,
            sort: params.get('sort') ?? undefined,
            direction: params.get('direction') ?? undefined,
            cursor: params.get('cursor') ?? undefined,
            limit: params.get('limit') ?? undefined,
          };
          const parsed = parseListQuery(raw);
          return {
            accountId,
            query: parsed.query,
            invalidUrl: parsed.invalid,
          };
        }),
        distinctUntilChanged(
          (left, right) =>
            left.accountId === right.accountId &&
            left.invalidUrl === right.invalidUrl &&
            JSON.stringify(left.query) === JSON.stringify(right.query),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ accountId, query, invalidUrl }) => {
        this.filterError.set(invalidUrl);
        this.query.set(query);
        this.searchText.set(query.q ?? '');
        this.preset.set(query.preset);
        this.categoryId.set(query.categoryId ?? '');
        this.type.set(query.type ?? '');
        this.source.set(query.source ?? '');
        this.paidByMemberId.set(query.paidByMemberId ?? '');
        this.intervalMonths.set(
          query.intervalMonths === undefined
            ? ''
            : String(query.intervalMonths),
        );
        this.sort.set(query.sort);
        this.direction.set(
          query.direction ??
            (query.sort === 'updated' || query.sort === 'openTasks'
              ? 'desc'
              : 'asc'),
        );
        if (accountId) {
          this.store.dispatch(new LoadRecurrenceList(accountId, query));
          this.listAccount.set(accountId);
        }
      });

    toObservable(this.accountId)
      .pipe(
        distinctUntilChanged(),
        switchMap((accountId) =>
          accountId
            ? this.masterData
                .getMasterData(accountId)
                .pipe(catchError(() => of(null)))
            : of(null),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((data) => {
        this.categories.set(data?.categories ?? []);
        this.members.set(data?.members ?? []);
        if (data) this.currency.set(data.account.currency);
      });
  }

  protected selectPreset(value: Preset): void {
    this.preset.set(value);
    this.applyFilters();
  }

  protected changeSource(value: '' | 'shared' | 'private'): void {
    this.source.set(value);
    if (value !== 'private') this.paidByMemberId.set('');
  }

  protected applyFilters(): void {
    try {
      const parsed = RecurrenceListQuerySchema.parse({
        q: this.searchText().trim() || undefined,
        preset: this.preset(),
        categoryId: this.categoryId() || undefined,
        type: this.type() || undefined,
        source: this.source() || undefined,
        paidByMemberId: this.paidByMemberId() || undefined,
        intervalMonths: this.intervalMonths() || undefined,
        sort: this.sort(),
        direction: this.direction(),
        limit: this.query().limit,
      });
      this.filterError.set(false);
      void this.navigateWithQuery(parsed);
    } catch {
      this.filterError.set(true);
    }
  }

  protected resetFilters(): void {
    this.searchText.set('');
    this.preset.set('active');
    this.categoryId.set('');
    this.type.set('');
    this.source.set('');
    this.paidByMemberId.set('');
    this.intervalMonths.set('');
    this.sort.set('nextDue');
    this.direction.set('asc');
    this.applyFilters();
  }

  protected removeFilter(key: FilterKey): void {
    const next: Record<string, unknown> = {
      ...this.query(),
      cursor: undefined,
    };
    delete next[key];
    if (key === 'preset') next['preset'] = 'active';
    if (key === 'source') delete next['paidByMemberId'];
    const parsed = RecurrenceListQuerySchema.parse(next);
    this.syncForm(parsed);
    void this.navigateWithQuery(parsed);
  }

  private syncForm(query: Query): void {
    this.query.set(query);
    this.searchText.set(query.q ?? '');
    this.preset.set(query.preset);
    this.categoryId.set(query.categoryId ?? '');
    this.type.set(query.type ?? '');
    this.source.set(query.source ?? '');
    this.paidByMemberId.set(query.paidByMemberId ?? '');
    this.intervalMonths.set(
      query.intervalMonths === undefined ? '' : String(query.intervalMonths),
    );
  }

  private presetLabel(preset: Preset): string {
    return {
      active: 'Aktiv',
      all: 'Alle',
      inactive: 'Inaktiv',
      openTasks: 'Offene Aufgaben',
      dueThisMonth: 'Diesen Monat fällig',
    }[preset];
  }

  protected nextPage(): void {
    const cursor = this.nextCursor();
    if (cursor) void this.navigateWithQuery({ ...this.query(), cursor });
  }

  protected previousPage(): void {
    if (!this.canGoBack()) return;
    void this.navigateWithQuery({
      ...this.query(),
      cursor: this.previousCursor() ?? undefined,
    });
  }

  protected retry(): void {
    this.store.dispatch(new LoadRecurrenceList(this.accountId(), this.query()));
  }

  protected showDetails(id: string): void {
    this.rememberList(id);
    void this.router.navigate(
      ['/accounts', this.accountId(), 'transactions', 'recurrences', id],
      { queryParamsHandling: 'preserve' },
    );
  }

  protected changeLifecycle(item: {
    recurrence: { id: string; isActive: boolean; mutationVersion: number };
  }): void {
    if (this.lifecycleBusyId()) return;
    const activate = !item.recurrence.isActive;
    if (!activate) {
      void this.router.navigate(
        [
          '/accounts',
          this.accountId(),
          'transactions',
          'recurrences',
          item.recurrence.id,
        ],
        {
          queryParams: { view: 'templates', lifecycle: 'deactivate' },
          queryParamsHandling: 'merge',
        },
      );
      return;
    }
    if (
      !window.confirm(
        'Vorlage aktivieren? Vergangene Monate werden nicht nachgeholt.',
      )
    )
      return;
    this.lifecycleError.set('');
    this.lifecycleBusyId.set(item.recurrence.id);
    const request = (currentChoice?: 'create' | 'skip') =>
      this.lifecycle.change(this.accountId(), item.recurrence.id, activate, {
        expectedVersion: item.recurrence.mutationVersion,
        commandId: crypto.randomUUID(),
        ...(currentChoice ? { currentChoice } : {}),
      });
    request()
      .pipe(
        catchError((error: unknown) => {
          const body = error as { error?: { code?: string } };
          if (activate && body.error?.code === 'CURRENT_CHOICE_REQUIRED') {
            const answer = window.prompt(
              'Der aktuelle Monat ist fällig. Gib „erzeugen“ oder „auslassen“ ein. Abbrechen beendet die Aktivierung.',
            );
            if (answer === null) return EMPTY;
            const choice =
              answer.trim().toLowerCase() === 'erzeugen'
                ? 'create'
                : answer.trim().toLowerCase() === 'auslassen'
                  ? 'skip'
                  : null;
            if (!choice) throw new Error('Ungültige Auswahl');
            return request(choice);
          }
          throw error;
        }),
      )
      .subscribe({
        next: (value) => {
          RecurrenceMutationResultSchema.parse(value);
          this.lifecycleError.set('');
          this.lifecycleBusyId.set(null);
          this.retry();
        },
        error: (error: unknown) => {
          const body = error as { error?: { code?: string } };
          this.lifecycleBusyId.set(null);
          this.lifecycleError.set(
            body.error?.code === 'VERSION_STALE'
              ? 'Die Vorlage wurde zwischenzeitlich geändert. Die Liste wurde aktualisiert; bitte prüfe den aktuellen Status.'
              : 'Die Vorlage konnte nicht aktiviert werden. Bitte prüfe den Status und versuche es erneut.',
          );
          this.retry();
        },
        complete: () => {
          if (this.lifecycleBusyId() === item.recurrence.id)
            this.lifecycleBusyId.set(null);
        },
      });
  }

  protected categoryName(item: {
    recurrence: { currentRevision: { config: { categoryId: string } } };
  }): string {
    return (
      this.categories().find(
        (category) =>
          category.categoryId ===
          item.recurrence.currentRevision.config.categoryId,
      )?.name ?? 'Ohne Kategorie'
    );
  }

  protected memberName(memberId: string): string {
    return (
      this.members().find((member) => member.memberId === memberId)?.name ??
      'Unbekannt'
    );
  }

  protected nextDueText(
    value: {
      occurrenceKey: string;
      dayOfMonth: number | null;
    } | null,
  ): string {
    if (!value) return 'Kein weiterer Termin';
    const [year, month] = value.occurrenceKey.split('-');
    return value.dayOfMonth === null
      ? `${month}/${year}`
      : `${String(value.dayOfMonth).padStart(2, '0')}.${month}.${year}`;
  }

  protected currencyCode(): string {
    return this.currency();
  }

  protected lastExecutionText(date: string | null): string {
    return date === null ? '—' : formatBankDate(date);
  }

  protected createTemplate(): void {
    this.rememberList(null);
    void this.router.navigate(
      ['/accounts', this.accountId(), 'recurrences', 'create'],
      {
        queryParams: {
          ...recurrenceListParams(this.route.snapshot.queryParamMap),
          returnTo: 'recurrence-list',
        },
      },
    );
  }

  private rememberList(recurrenceId: string | null): void {
    this.listReturn.remember(
      this.accountId(),
      this.route.snapshot.queryParamMap,
      this.host.nativeElement.ownerDocument.defaultView?.scrollY ?? 0,
      recurrenceId,
    );
  }

  private navigateWithQuery(query: Query): Promise<boolean> {
    return this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        view: 'templates',
        q: query.q ?? null,
        preset: query.preset,
        categoryId: query.categoryId ?? null,
        type: query.type ?? null,
        source: query.source ?? null,
        paidByMemberId: query.paidByMemberId ?? null,
        intervalMonths: query.intervalMonths ?? null,
        sort: query.sort,
        direction: query.direction ?? null,
        limit: query.limit,
        cursor: query.cursor ?? null,
      },
      queryParamsHandling: 'merge',
    });
  }
}
