import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  ActivatedRoute,
  NavigationEnd,
  Router,
  RouterLink,
} from '@angular/router';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { DateTime } from 'luxon';
import { ButtonModule } from 'primeng/button';
import { Checkbox } from 'primeng/checkbox';
import { InputNumber } from 'primeng/inputnumber';
import { InputText } from 'primeng/inputtext';
import { Message } from 'primeng/message';
import { RadioButton } from 'primeng/radiobutton';
import { Select } from 'primeng/select';
import { Tag } from 'primeng/tag';
import { Textarea } from 'primeng/textarea';
import {
  combineLatest,
  distinctUntilChanged,
  filter,
  firstValueFrom,
} from 'rxjs';
import { AccountMasterDataResponseSchema } from '@tobu/contracts/master-data';
import {
  isRecurrenceDue,
  RecurrenceDetailSchema,
  RecurrenceHistorySchema,
  type RecurrenceConfig,
} from '@tobu/contracts/recurrences';
import { RecurrenceEditDataService } from './recurrence-edit-data.service';
import { RecurrenceCategoryButtonComponent } from './recurrence-category-button.component';
import { RecurrenceIntervalComponent } from './recurrence-interval.component';
import { recurrenceListParams } from './recurrence-navigation';
import { recurrenceRequestError } from './recurrence-request-error';

type Model = {
  title: string;
  type: 'expense' | 'income';
  amount: number | null;
  categoryId: string;
  source: 'shared' | 'private';
  paidByMemberId: string;
  startMonth: string;
  intervalMonths: number;
  dayOfMonth: number | null;
  notes: string;
};
type Pending = ReturnType<typeof RecurrenceHistorySchema.parse>['items'];
type Master = ReturnType<typeof AccountMasterDataResponseSchema.parse>;
type Detail = ReturnType<typeof RecurrenceDetailSchema.parse>;
type ApiError = { code?: string; message?: string };

function modelFrom(config: RecurrenceConfig): Model {
  return {
    title: config.title,
    type: config.type,
    amount: config.expectedAmountMinor / 100,
    categoryId: config.categoryId,
    source: config.source,
    paidByMemberId: config.paidByMemberId ?? '',
    startMonth: config.startMonth,
    intervalMonths: config.intervalMonths,
    dayOfMonth: config.dayOfMonth,
    notes: config.notes ?? '',
  };
}

function errorBody(error: unknown): ApiError | null {
  if (
    !(error instanceof HttpErrorResponse) ||
    typeof error.error !== 'object' ||
    error.error === null
  )
    return null;
  const body = error.error as Record<string, unknown>;
  return {
    code: typeof body['code'] === 'string' ? body['code'] : undefined,
    message: typeof body['message'] === 'string' ? body['message'] : undefined,
  };
}

@Component({
  selector: 'tbf-recurrence-edit',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DecimalPipe,
    FormsModule,
    RouterLink,
    ButtonModule,
    Checkbox,
    InputNumber,
    InputText,
    Message,
    RadioButton,
    Select,
    Tag,
    Textarea,
    RecurrenceCategoryButtonComponent,
    RecurrenceIntervalComponent,
  ],
  templateUrl: './recurrence-edit.component.html',
  styleUrls: [
    './recurrence-form.scss',
    './recurrence-edit.component.scss',
    './recurrence-form-choices.scss',
  ],
})
export class RecurrenceEditComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly data = inject(RecurrenceEditDataService);

  protected readonly accountId = signal('');
  protected readonly recurrenceId = signal('');
  protected readonly master = signal<Master | null>(null);
  protected readonly detail = signal<Detail | null>(null);
  protected readonly pending = signal<Pending>([]);
  protected readonly currentSlots = signal<Pending>([]);
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly stale = signal(false);
  protected readonly saved = signal(false);
  protected readonly confirmPending = signal(false);
  protected readonly currentChoice = signal<'create' | 'skip' | ''>('');
  protected readonly model = signal<Model>({
    title: '',
    type: 'expense',
    amount: null,
    categoryId: '',
    source: 'shared',
    paidByMemberId: '',
    startMonth: '',
    intervalMonths: 1,
    dayOfMonth: null,
    notes: '',
  });
  private readonly original = signal<Model | null>(null);
  private loadGeneration = 0;
  private lastCommittedUrl = this.router.url;

  protected readonly isDirty = computed(() => {
    const original = this.original();
    return (
      !!original && JSON.stringify(original) !== JSON.stringify(this.model())
    );
  });
  protected readonly categories = computed(
    () => this.master()?.categories ?? [],
  );
  protected readonly members = computed(() => this.master()?.members ?? []);
  protected readonly missingCategory = computed(
    () =>
      !this.categories().some(
        ({ categoryId }) => categoryId === this.model().categoryId,
      ),
  );
  protected readonly missingPayer = computed(
    () =>
      !this.members().some(
        ({ memberId }) => memberId === this.model().paidByMemberId,
      ),
  );
  protected readonly currentMonth = computed(
    () => this.master()?.account.calendar.currentMonth ?? '',
  );
  protected readonly currentSlotExists = computed(() =>
    this.currentSlots().some(
      (row) => row.occurrenceKey === this.currentMonth(),
    ),
  );
  protected readonly currentDue = computed(() => {
    const value = this.model();
    if (
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(value.startMonth) ||
      !Number.isInteger(value.intervalMonths) ||
      value.intervalMonths < 1 ||
      value.intervalMonths > 600
    )
      return false;
    return (
      !!this.currentMonth() &&
      isRecurrenceDue(
        this.currentMonth(),
        value.startMonth,
        value.intervalMonths,
      )
    );
  });
  protected readonly needsCurrentChoice = computed(
    () => this.currentDue() && !this.currentSlotExists(),
  );
  protected readonly valid = computed(() => {
    const value = this.model();
    return (
      value.title.trim().length >= 1 &&
      value.title.trim().length <= 80 &&
      value.amount !== null &&
      Number.isFinite(value.amount) &&
      value.amount >= 0 &&
      value.amount <= Number.MAX_SAFE_INTEGER / 100 &&
      !this.missingCategory() &&
      /^\d{4}-(0[1-9]|1[0-2])$/.test(value.startMonth) &&
      Number.isInteger(value.intervalMonths) &&
      value.intervalMonths >= 1 &&
      value.intervalMonths <= 600 &&
      (value.dayOfMonth === null ||
        (Number.isInteger(value.dayOfMonth) &&
          value.dayOfMonth >= 1 &&
          value.dayOfMonth <= 31)) &&
      value.notes.length <= 1000 &&
      (value.source === 'shared' || !this.missingPayer())
    );
  });
  protected readonly canSave = computed(
    () =>
      !this.loading() &&
      !this.saving() &&
      !this.stale() &&
      this.valid() &&
      this.isDirty() &&
      (!this.pending().length || this.confirmPending()) &&
      (!this.needsCurrentChoice() || !!this.currentChoice()),
  );
  protected readonly previews = computed(() => {
    const value = this.model();
    const start = DateTime.fromFormat(value.startMonth, 'yyyy-MM', {
      zone: 'utc',
    });
    if (
      !start.isValid ||
      !Number.isInteger(value.intervalMonths) ||
      value.intervalMonths < 1 ||
      value.intervalMonths > 600
    )
      return [];
    return Array.from({ length: 4 }, (_, index) => {
      const month = start.plus({ months: index * value.intervalMonths });
      return {
        month: month.toFormat('yyyy-MM'),
        day: value.dayOfMonth
          ? Math.min(value.dayOfMonth, month.daysInMonth ?? value.dayOfMonth)
          : null,
      };
    });
  });

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef);
    afterNextRender(() =>
      host.nativeElement
        .querySelector<HTMLElement>('#edit-title')
        ?.focus({ preventScroll: true }),
    );
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((event) => {
        if (event instanceof NavigationEnd)
          this.lastCommittedUrl = event.urlAfterRedirects;
      });

    const accountRoute = this.route.pathFromRoot.find((route) =>
      route.snapshot.paramMap.has('accountId'),
    );
    if (!accountRoute) return;
    combineLatest([accountRoute.paramMap, this.route.paramMap])
      .pipe(
        distinctUntilChanged(
          (a, b) =>
            a[0].get('accountId') === b[0].get('accountId') &&
            a[1].get('recurrenceId') === b[1].get('recurrenceId'),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(([account, recurrence]) => {
        const accountId = account.get('accountId') ?? '';
        const recurrenceId = recurrence.get('recurrenceId') ?? '';
        const changingLoadedRoute =
          !!this.accountId() &&
          (accountId !== this.accountId() ||
            recurrenceId !== this.recurrenceId());
        if (
          changingLoadedRoute &&
          this.isDirty() &&
          !window.confirm(
            'Ungespeicherte Änderungen verwerfen und zu einem anderen Konto oder einer anderen Vorlage wechseln?',
          )
        ) {
          void this.router.navigateByUrl(this.lastCommittedUrl, {
            replaceUrl: true,
          });
          return;
        }
        void this.load(accountId, recurrenceId);
      });
  }

  protected setTitle(value: string) {
    this.model.update((m) => ({ ...m, title: value }));
  }
  protected setType(value: string) {
    if (value === 'expense' || value === 'income')
      this.model.update((m) => ({ ...m, type: value }));
  }
  protected setAmount(value: number | null) {
    this.model.update((m) => ({ ...m, amount: value }));
  }
  protected setCategory(value: string) {
    this.model.update((m) => ({ ...m, categoryId: value }));
  }

  protected categoryCreated(value: { id: string; master: Master }) {
    this.master.set(value.master);
    this.setCategory(value.id);
  }
  protected setSource(value: string) {
    if (value === 'shared' || value === 'private')
      this.model.update((m) => ({
        ...m,
        source: value,
        paidByMemberId: value === 'shared' ? '' : m.paidByMemberId,
      }));
  }
  protected setPayer(value: string) {
    this.model.update((m) => ({ ...m, paidByMemberId: value }));
  }
  protected setStartMonth(value: string) {
    this.model.update((m) => ({ ...m, startMonth: value }));
    this.currentChoice.set('');
  }
  protected setInterval(value: number) {
    this.model.update((m) => ({ ...m, intervalMonths: value }));
    this.currentChoice.set('');
  }
  protected setDay(value: number | null) {
    this.model.update((m) => ({ ...m, dayOfMonth: value }));
  }
  protected setNotes(value: string) {
    this.model.update((m) => ({ ...m, notes: value }));
  }
  protected setCurrentChoice(value: 'create' | 'skip') {
    this.currentChoice.set(value);
  }
  protected setConfirmPending(checked: boolean) {
    this.confirmPending.set(checked);
  }

  private async load(accountId: string, recurrenceId: string) {
    const generation = ++this.loadGeneration;
    this.accountId.set(accountId);
    this.recurrenceId.set(recurrenceId);
    this.loading.set(true);
    this.saving.set(false);
    this.master.set(null);
    this.detail.set(null);
    this.pending.set([]);
    this.currentSlots.set([]);
    this.original.set(null);
    this.confirmPending.set(false);
    this.currentChoice.set('');
    this.error.set('');
    this.stale.set(false);
    this.saved.set(false);
    if (!accountId || !recurrenceId) {
      this.error.set('Konto oder Vorlage nicht gefunden.');
      this.loading.set(false);
      return;
    }
    try {
      const [master, detail] = await Promise.all([
        firstValueFrom(this.data.loadMaster(accountId)),
        firstValueFrom(this.data.loadDetail(accountId, recurrenceId)),
      ]);
      if (generation !== this.loadGeneration) return;
      this.master.set(master);
      this.detail.set(detail);
      const initial = modelFrom(detail.recurrence.currentRevision.config);
      this.model.set(initial);
      this.original.set(initial);
      const currentSlot = await firstValueFrom(
        this.data.loadCurrentSlot(
          accountId,
          recurrenceId,
          master.account.calendar.currentMonth,
        ),
      );
      if (generation !== this.loadGeneration) return;
      this.currentSlots.set(currentSlot.items);
      let cursor: string | undefined;
      const items: Pending = [];
      const seen = new Set<string>();
      do {
        const page = await firstValueFrom(
          this.data.loadPending(
            accountId,
            recurrenceId,
            master.account.calendar.currentMonth,
            cursor,
          ),
        );
        if (generation !== this.loadGeneration) return;
        items.push(...page.items);
        cursor = page.nextCursor ?? undefined;
        if (cursor && seen.has(cursor))
          throw new Error('PENDING_HISTORY_CURSOR_LOOP');
        if (cursor) seen.add(cursor);
      } while (cursor);
      this.pending.set(items);
    } catch (error) {
      if (generation === this.loadGeneration) {
        this.detail.set(null);
        this.original.set(null);
        this.error.set(
          recurrenceRequestError(
            error,
            'Vorlage oder betroffene offene Buchungen konnten nicht geladen werden.',
          ),
        );
      }
    } finally {
      if (generation === this.loadGeneration) this.loading.set(false);
    }
  }

  protected async save() {
    if (!this.canSave()) return;
    const accountId = this.accountId();
    const recurrenceId = this.recurrenceId();
    const generation = this.loadGeneration;
    const current = this.model();
    const root = this.detail()?.recurrence;
    if (!root) return;
    this.saving.set(true);
    this.error.set('');
    this.stale.set(false);
    try {
      await firstValueFrom(
        this.data.update(accountId, recurrenceId, {
          expectedVersion: root.mutationVersion,
          commandId: crypto.randomUUID(),
          config: {
            title: current.title.trim(),
            type: current.type,
            expectedAmountMinor: Math.round((current.amount ?? 0) * 100),
            categoryId: current.categoryId,
            source: current.source,
            paidByMemberId:
              current.source === 'private' ? current.paidByMemberId : null,
            startMonth: current.startMonth,
            intervalMonths: current.intervalMonths,
            dayOfMonth: current.dayOfMonth,
            notes: current.notes.trim() || null,
          },
          ...(this.needsCurrentChoice()
            ? { currentChoice: this.currentChoice() as 'create' | 'skip' }
            : {}),
          confirmPendingConflicts:
            this.pending().length > 0 && this.confirmPending(),
        }),
      );
      if (generation !== this.loadGeneration) return;
      this.saved.set(true);
      await this.returnToDetails();
    } catch (error) {
      if (generation !== this.loadGeneration) return;
      const body = errorBody(error);
      if (body?.code === 'PENDING_CONFLICTS') {
        this.error.set(
          'Es wurden weitere offene Buchungen gefunden. Liste aktualisiert; bitte Erhalt erneut bestätigen.',
        );
        await this.refreshPending();
      } else if (body?.code === 'VERSION_STALE') {
        this.stale.set(true);
        this.error.set(
          'Die Vorlage wurde zwischenzeitlich geändert. Dein Entwurf bleibt erhalten.',
        );
      } else if (body?.code === 'CURRENT_CHOICE_REQUIRED') {
        this.currentChoice.set('');
        this.error.set(
          'Der aktuelle Monat ist inzwischen fällig. Bitte Erzeugen oder Aussetzen auswählen.',
        );
      } else
        this.error.set(
          recurrenceRequestError(
            error,
            'Änderung konnte nicht gespeichert werden.',
          ),
        );
    } finally {
      if (generation === this.loadGeneration) this.saving.set(false);
    }
  }

  private async refreshPending() {
    const generation = this.loadGeneration;
    try {
      let cursor: string | undefined;
      const items: Pending = [];
      const seen = new Set<string>();
      do {
        const page = await firstValueFrom(
          this.data.loadPending(
            this.accountId(),
            this.recurrenceId(),
            this.currentMonth(),
            cursor,
          ),
        );
        items.push(...page.items);
        cursor = page.nextCursor ?? undefined;
        if (cursor && seen.has(cursor))
          throw new Error('PENDING_HISTORY_CURSOR_LOOP');
        if (cursor) seen.add(cursor);
      } while (cursor && generation === this.loadGeneration);
      if (generation === this.loadGeneration) {
        this.pending.set(items);
        this.confirmPending.set(false);
      }
    } catch {
      /* Keep the server conflict visible; user can retry the page load. */
    }
  }

  protected async reload() {
    if (
      this.isDirty() &&
      !window.confirm('Entwurf verwerfen und aktuellen Stand neu laden?')
    )
      return;
    await this.load(this.accountId(), this.recurrenceId());
  }

  canLeave() {
    return (
      this.saved() ||
      !this.isDirty() ||
      window.confirm('Ungespeicherte Änderungen verwerfen und Seite verlassen?')
    );
  }

  protected async cancel() {
    await this.returnToDetails();
  }

  private returnToDetails() {
    return this.router.navigate(
      [
        '/accounts',
        this.accountId(),
        'transactions',
        'recurrences',
        this.recurrenceId(),
      ],
      { queryParams: recurrenceListParams(this.route.snapshot.queryParamMap) },
    );
  }
}
