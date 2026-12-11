import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  afterNextRender,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import {
  form,
  FormField,
  max,
  maxLength,
  min,
  minLength,
  required,
  validate,
} from '@angular/forms/signals';
import { DateTime } from 'luxon';
import { distinctUntilChanged, firstValueFrom, map } from 'rxjs';
import {
  isRecurrenceDue,
  type CreateRecurrenceDto,
} from '@tobu/contracts/recurrences';
import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { InputNumberModule } from 'primeng/inputnumber';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import { MessageModule } from 'primeng/message';
import { RadioButton } from 'primeng/radiobutton';
import { type AccountMasterDataResponse } from '../account-management/master-data/account-master-data.models';
import { RecurrenceCreateDataService } from './recurrence-create-data.service';
import { recurrenceListParams } from './recurrence-navigation';
import { recurrenceRequestError } from './recurrence-request-error';
import { RecurrenceCategoryButtonComponent } from './recurrence-category-button.component';
import { RecurrenceIntervalComponent } from './recurrence-interval.component';

interface RecurrenceFormModel {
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
}

@Component({
  selector: 'tbf-recurrence-create',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DecimalPipe,
    FormsModule,
    FormField,
    ButtonModule,
    RecurrenceCategoryButtonComponent,
    RecurrenceIntervalComponent,
    InputTextModule,
    InputNumberModule,
    SelectModule,
    TextareaModule,
    MessageModule,
    RadioButton,
  ],
  templateUrl: './recurrence-create.component.html',
  styleUrls: [
    './recurrence-form.scss',
    './recurrence-create.component.scss',
    './recurrence-form-choices.scss',
  ],
})
export class RecurrenceCreateComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly data = inject(RecurrenceCreateDataService);
  protected readonly accountId = signal('');
  protected readonly master = signal<AccountMasterDataResponse | null>(null);
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  private readonly savedRecurrenceId = signal<string | null>(null);
  protected readonly saved = computed(() => this.savedRecurrenceId() !== null);
  protected readonly currentChoice = signal<'create' | 'skip' | ''>('');
  private readonly serverChoiceRequirement = signal<{
    accountId: string;
    startMonth: string;
    intervalMonths: number;
  } | null>(null);
  protected readonly model = signal<RecurrenceFormModel>({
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
  protected readonly recurrenceForm = form(this.model, (p) => {
    required(p.title, { message: 'Pflichtfeld' });
    minLength(p.title, 2, { message: 'Mindestens 2 Zeichen' });
    maxLength(p.title, 80, { message: 'Maximal 80 Zeichen' });
    required(p.amount, { message: 'Pflichtfeld' });
    min(p.amount, 0, { message: 'Betrag muss mindestens 0 sein' });
    required(p.categoryId, { message: 'Bitte eine Kategorie wählen' });
    required(p.startMonth, { message: 'Pflichtfeld' });
    min(p.intervalMonths, 1, { message: 'Mindestens 1 Monat' });
    max(p.intervalMonths, 600, { message: 'Maximal 600 Monate' });
    validate(p.intervalMonths, ({ value }) =>
      Number.isInteger(value())
        ? null
        : { kind: 'integer', message: 'Ganze Monate eingeben' },
    );
    maxLength(p.notes, 1000, { message: 'Maximal 1000 Zeichen' });
    validate(p.paidByMemberId, ({ value, valueOf }) =>
      valueOf(p.source) === 'private' && !value()
        ? {
            kind: 'required',
            message: 'Bei privater Zahlung ist ein Zahler erforderlich',
          }
        : null,
    );
  });

  protected readonly members = computed(() => this.master()?.members ?? []);
  protected readonly categories = computed(
    () => this.master()?.categories ?? [],
  );
  protected readonly currentMonth = computed(
    () => this.master()?.account.calendar.currentMonth ?? '',
  );
  protected readonly dueNow = computed(() => {
    const { startMonth, intervalMonths } = this.model();
    const current = this.currentMonth();
    const serverRequirement = this.serverChoiceRequirement();
    if (
      serverRequirement?.accountId === this.accountId() &&
      serverRequirement.startMonth === startMonth &&
      serverRequirement.intervalMonths === intervalMonths
    )
      return true;
    if (
      !current ||
      !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(startMonth) ||
      !Number.isInteger(intervalMonths) ||
      intervalMonths < 1 ||
      intervalMonths > 600
    )
      return false;
    return isRecurrenceDue(current, startMonth, intervalMonths);
  });
  protected readonly previews = computed(() => {
    const { startMonth, intervalMonths, dayOfMonth, amount } = this.model();
    if (
      !/^\d{4}-\d{2}$/.test(startMonth) ||
      !Number.isInteger(intervalMonths) ||
      intervalMonths < 1 ||
      intervalMonths > 600
    )
      return [];
    const start = DateTime.fromFormat(startMonth, 'yyyy-MM', { zone: 'utc' });
    if (!start.isValid) return [];
    return Array.from({ length: 4 }, (_, index) => {
      const month = start.plus({ months: index * intervalMonths });
      const day = dayOfMonth
        ? Math.min(dayOfMonth, month.daysInMonth ?? dayOfMonth)
        : null;
      return { month: month.toFormat('yyyy-MM'), day, amount };
    });
  });
  protected readonly canSave = computed(
    () =>
      !this.loading() &&
      !this.saving() &&
      (this.awaitingOutcome() || !this.recurrenceForm().invalid()),
  );
  private readonly pendingCreate = signal<CreateRecurrenceDto | null>(null);
  protected readonly awaitingOutcome = computed(
    () => this.pendingCreate() !== null,
  );
  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef);
    afterNextRender(() =>
      host.nativeElement
        .querySelector<HTMLElement>('#create-title')
        ?.focus({ preventScroll: true }),
    );
    const accountRoute = this.route.parent;
    if (!accountRoute) {
      void this.loadAccount('');
      return;
    }
    accountRoute.paramMap
      .pipe(
        map((params) => params.get('accountId') ?? ''),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((accountId) => void this.loadAccount(accountId));
  }

  private loadGeneration = 0;
  private initialModel = '';

  private async loadAccount(accountId: string) {
    const generation = ++this.loadGeneration;
    this.accountId.set(accountId);
    this.master.set(null);
    this.loading.set(true);
    this.saving.set(false);
    this.error.set(null);
    this.savedRecurrenceId.set(null);
    this.initialModel = '';
    this.pendingCreate.set(null);
    this.model.set({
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
    this.currentChoice.set('');
    this.serverChoiceRequirement.set(null);
    if (!accountId) {
      this.error.set('Konto nicht gefunden.');
      this.loading.set(false);
      return;
    }
    try {
      const master = await firstValueFrom(this.data.load(accountId));
      if (generation !== this.loadGeneration || this.accountId() !== accountId)
        return;
      this.master.set(master);
      this.model.update((value) => ({
        ...value,
        startMonth: value.startMonth || master.account.calendar.currentMonth,
      }));
      this.initialModel = JSON.stringify(this.model());
    } catch (error) {
      if (generation === this.loadGeneration && this.accountId() === accountId)
        this.error.set(
          recurrenceRequestError(
            error,
            'Kontodaten konnten nicht geladen werden.',
          ),
        );
    } finally {
      if (generation === this.loadGeneration && this.accountId() === accountId)
        this.loading.set(false);
    }
  }

  protected setType(value: 'expense' | 'income') {
    this.model.update((m) => ({ ...m, type: value }));
  }
  protected setSource(value: 'shared' | 'private') {
    this.model.update((m) => ({
      ...m,
      source: value,
      paidByMemberId: value === 'shared' ? '' : m.paidByMemberId,
    }));
  }
  protected setAmount(value: number | null) {
    this.model.update((m) => ({ ...m, amount: value }));
  }
  protected setCategory(value: string) {
    this.model.update((m) => ({ ...m, categoryId: value }));
  }
  protected setPayer(value: string) {
    this.model.update((m) => ({ ...m, paidByMemberId: value }));
  }
  protected setInterval(value: number) {
    this.model.update((m) => ({ ...m, intervalMonths: value }));
    this.currentChoice.set('');
  }
  protected setDay(value: number | null) {
    this.model.update((m) => ({ ...m, dayOfMonth: value }));
  }
  protected setChoice(value: 'create' | 'skip') {
    this.currentChoice.set(value);
  }
  protected async save() {
    if (!this.canSave()) return;
    const accountId = this.accountId();
    const generation = this.loadGeneration;
    this.saving.set(true);
    this.error.set(null);
    try {
      // Resolve an uncertain submission before recalculating the current month.
      const request =
        this.pendingCreate() ??
        (await this.prepareCreate(accountId, generation));
      if (!request || generation !== this.loadGeneration) return;
      this.pendingCreate.set(request);
      const result = await firstValueFrom(this.data.create(accountId, request));
      if (
        generation === this.loadGeneration &&
        this.accountId() === accountId
      ) {
        this.savedRecurrenceId.set(result.recurrence.id);
        this.pendingCreate.set(null);
        if (
          this.route.snapshot.queryParamMap.get('returnTo') ===
          'recurrence-list'
        )
          this.finish();
      }
    } catch (err) {
      if (generation !== this.loadGeneration || this.accountId() !== accountId)
        return;
      if (
        err instanceof HttpErrorResponse &&
        [400, 401, 403, 404, 409, 422].includes(err.status)
      )
        this.pendingCreate.set(null);
      const response = (err as { error?: { message?: string; code?: string } })
        .error;
      if (response?.code === 'CURRENT_CHOICE_REQUIRED') {
        const m = this.model();
        this.currentChoice.set('');
        this.serverChoiceRequirement.set({
          accountId,
          startMonth: m.startMonth,
          intervalMonths: m.intervalMonths,
        });
      } else if (
        response?.code === 'VERSION_STALE' ||
        response?.code === 'INVALID_STATE'
      ) {
        try {
          const freshMaster = await firstValueFrom(this.data.load(accountId));
          if (
            generation === this.loadGeneration &&
            this.accountId() === accountId
          ) {
            this.master.set(freshMaster);
            const m = this.model();
            if (
              !isRecurrenceDue(
                freshMaster.account.calendar.currentMonth,
                m.startMonth,
                m.intervalMonths,
              )
            ) {
              this.currentChoice.set('');
              this.serverChoiceRequirement.set(null);
            }
          }
        } catch {
          // Preserve the original server error if the refresh also fails.
        }
      }
      if (generation !== this.loadGeneration || this.accountId() !== accountId)
        return;
      this.error.set(
        response?.code === 'CURRENT_CHOICE_REQUIRED'
          ? 'Der aktuelle Monat ist inzwischen fällig. Bitte „Erzeugen“ oder „Aussetzen“ wählen und erneut speichern.'
          : recurrenceRequestError(
              err,
              'Die Vorlage konnte nicht gespeichert werden.',
            ),
      );
    } finally {
      if (generation === this.loadGeneration && this.accountId() === accountId)
        this.saving.set(false);
    }
  }

  private async prepareCreate(
    accountId: string,
    generation: number,
  ): Promise<CreateRecurrenceDto | null> {
    const master = await firstValueFrom(this.data.load(accountId));
    if (generation !== this.loadGeneration) return null;
    this.master.set(master);
    const model = this.model();
    const due = isRecurrenceDue(
      master.account.calendar.currentMonth,
      model.startMonth,
      model.intervalMonths,
    );
    this.serverChoiceRequirement.set(
      due
        ? {
            accountId,
            startMonth: model.startMonth,
            intervalMonths: model.intervalMonths,
          }
        : null,
    );
    const currentChoice = due ? this.currentChoice() : '';
    if (due && !currentChoice) {
      this.error.set(
        'Der aktuelle Monat ist inzwischen fällig. Bitte „Erzeugen“ oder „Aussetzen“ wählen und erneut speichern.',
      );
      return null;
    }
    if (!due) this.currentChoice.set('');
    return {
      commandId: crypto.randomUUID(),
      config: {
        title: model.title.trim(),
        type: model.type,
        expectedAmountMinor: Math.round((model.amount ?? 0) * 100),
        categoryId: model.categoryId,
        source: model.source,
        paidByMemberId:
          model.source === 'private' ? model.paidByMemberId : null,
        startMonth: model.startMonth,
        intervalMonths: model.intervalMonths,
        dayOfMonth: model.dayOfMonth,
        notes: model.notes.trim() || null,
      },
      ...(currentChoice ? { currentChoice } : {}),
    };
  }

  protected categoryCreated(value: {
    id: string;
    master: AccountMasterDataResponse;
  }) {
    this.master.set(value.master);
    this.setCategory(value.id);
  }

  protected cancel() {
    void this.returnToListOrAccount();
  }

  protected retryLoad(): void {
    void this.loadAccount(this.accountId());
  }

  canLeave(): boolean {
    return (
      this.saved() ||
      !this.initialModel ||
      (JSON.stringify(this.model()) === this.initialModel &&
        !this.currentChoice()) ||
      window.confirm('Ungespeicherte Änderungen verwerfen und Seite verlassen?')
    );
  }
  protected finish() {
    const id = this.savedRecurrenceId();
    const params = this.route.snapshot.queryParamMap;
    if (id && params.get('returnTo') === 'recurrence-list') {
      void this.router.navigate(
        ['/accounts', this.accountId(), 'transactions', 'recurrences', id],
        {
          queryParams: { ...recurrenceListParams(params), view: 'templates' },
          replaceUrl: true,
        },
      );
      return;
    }
    void this.returnToListOrAccount();
  }
  protected finishLabel(): string {
    return this.route.snapshot.queryParamMap.get('returnTo') ===
      'recurrence-list'
      ? 'Neue Vorlage öffnen'
      : 'Zum Konto';
  }
  private returnToListOrAccount(): Promise<boolean> {
    if (this.route.snapshot.queryParamMap.get('returnTo') !== 'recurrence-list')
      return this.router.navigate(['/accounts', this.accountId()]);

    return this.router.navigate(
      ['/accounts', this.accountId(), 'transactions', 'recurrences'],
      {
        queryParams: {
          ...recurrenceListParams(this.route.snapshot.queryParamMap),
        },
      },
    );
  }
  protected currency() {
    return this.master()?.account.currency ?? 'EUR';
  }
}
