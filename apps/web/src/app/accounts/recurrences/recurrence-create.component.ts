import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Params, Router } from '@angular/router';
import {
  form,
  FormField,
  maxLength,
  min,
  minLength,
  required,
  validate,
} from '@angular/forms/signals';
import { DateTime } from 'luxon';
import { distinctUntilChanged, firstValueFrom, map } from 'rxjs';
import { isRecurrenceDue } from '@tobu/contracts/recurrence-mvp';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { InputNumberModule } from 'primeng/inputnumber';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { MessageModule } from 'primeng/message';
import { MasterDataApiService } from '../account-management/master-data/services/master-data-api.service';
import { type AccountMasterDataResponse } from '../account-management/master-data/account-master-data.models';
import { RecurrenceCreateDataService } from './recurrence-create-data.service';
import {
  CustomSplitEditorComponent,
  type SplitRow,
} from '../account-management/master-data/custom-split-editor.component';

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
    DialogModule,
    InputTextModule,
    InputNumberModule,
    SelectModule,
    TextareaModule,
    ToggleSwitchModule,
    MessageModule,
    CustomSplitEditorComponent,
  ],
  templateUrl: './recurrence-create.component.html',
  styleUrl: './recurrence-create.component.scss',
})
export class RecurrenceCreateComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly data = inject(RecurrenceCreateDataService);
  private readonly masterDataApi = inject(MasterDataApiService);
  protected readonly accountId = signal('');
  protected readonly master = signal<AccountMasterDataResponse | null>(null);
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly saved = signal(false);
  protected readonly categoryDialog = signal(false);
  protected readonly categoryName = signal('');
  protected readonly categorySaving = signal(false);
  protected readonly categoryError = signal<string | null>(null);
  protected readonly customSplit = signal(false);
  protected readonly splitRows = signal<SplitRow[]>([]);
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
      intervalMonths < 1
    )
      return false;
    return isRecurrenceDue(current, startMonth, intervalMonths);
  });
  protected readonly previews = computed(() => {
    const { startMonth, intervalMonths, dayOfMonth, amount } = this.model();
    if (!/^\d{4}-\d{2}$/.test(startMonth) || intervalMonths < 1) return [];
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
    () => !this.loading() && !this.saving() && !this.recurrenceForm().invalid(),
  );
  protected readonly categorySplitValid = computed(
    () =>
      !this.customSplit() ||
      this.splitRows().reduce((sum, row) => sum + row.split, 0) === 100,
  );

  constructor() {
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

  private async loadAccount(accountId: string) {
    const generation = ++this.loadGeneration;
    this.accountId.set(accountId);
    this.master.set(null);
    this.loading.set(true);
    this.saving.set(false);
    this.categorySaving.set(false);
    this.error.set(null);
    this.saved.set(false);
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
    this.categoryDialog.set(false);
    this.categoryName.set('');
    this.categoryError.set(null);
    this.customSplit.set(false);
    this.splitRows.set([]);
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
    } catch {
      if (generation === this.loadGeneration && this.accountId() === accountId)
        this.error.set('Kontodaten konnten nicht geladen werden.');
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
  protected setInterval(value: number | null) {
    this.model.update((m) => ({ ...m, intervalMonths: value ?? 1 }));
  }
  protected setDay(value: number | null) {
    this.model.update((m) => ({ ...m, dayOfMonth: value }));
  }
  protected setChoice(value: 'create' | 'skip') {
    this.currentChoice.set(value);
  }
  protected toggleSplit(enabled: boolean) {
    this.customSplit.set(enabled);
    this.splitRows.set(
      enabled
        ? this.members().map((member) => ({
            memberId: member.memberId,
            name: member.name ?? 'Unbenanntes Mitglied',
            split: 0,
          }))
        : [],
    );
  }

  protected async save() {
    if (!this.canSave()) return;
    const accountId = this.accountId();
    const generation = this.loadGeneration;
    this.saving.set(true);
    this.error.set(null);
    try {
      const freshMaster = await firstValueFrom(this.data.load(accountId));
      if (generation !== this.loadGeneration || this.accountId() !== accountId)
        return;
      this.master.set(freshMaster);
      const m = this.model();
      const due = isRecurrenceDue(
        freshMaster.account.calendar.currentMonth,
        m.startMonth,
        m.intervalMonths,
      );
      this.serverChoiceRequirement.set(
        due
          ? {
              accountId,
              startMonth: m.startMonth,
              intervalMonths: m.intervalMonths,
            }
          : null,
      );
      if (due && !this.currentChoice()) {
        this.error.set(
          'Der aktuelle Monat ist inzwischen fällig. Bitte „Erzeugen“ oder „Aussetzen“ wählen und erneut speichern.',
        );
        return;
      }
      if (!due) this.currentChoice.set('');
      await firstValueFrom(
        this.data.create(accountId, {
          config: {
            title: m.title.trim(),
            type: m.type,
            expectedAmountMinor: Math.round((m.amount ?? 0) * 100),
            categoryId: m.categoryId,
            source: m.source,
            paidByMemberId: m.source === 'private' ? m.paidByMemberId : null,
            startMonth: m.startMonth,
            intervalMonths: m.intervalMonths,
            dayOfMonth: m.dayOfMonth,
            notes: m.notes.trim() || null,
          },
          ...(due
            ? { currentChoice: this.currentChoice() as 'create' | 'skip' }
            : {}),
          commandId: crypto.randomUUID(),
        }),
      );
      if (generation === this.loadGeneration && this.accountId() === accountId)
        this.saved.set(true);
    } catch (err) {
      if (generation !== this.loadGeneration || this.accountId() !== accountId)
        return;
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
          : (response?.message ??
              'Die Vorlage konnte nicht gespeichert werden.'),
      );
    } finally {
      if (generation === this.loadGeneration && this.accountId() === accountId)
        this.saving.set(false);
    }
  }

  protected async createCategory() {
    const accountId = this.accountId();
    const generation = this.loadGeneration;
    const name = this.categoryName().trim();
    if (name.length < 2 || name.length > 64 || !this.categorySplitValid())
      return;
    this.categorySaving.set(true);
    this.categoryError.set(null);
    try {
      const response = await firstValueFrom(
        this.masterDataApi.createCategory(accountId, {
          name,
          customSplit: this.customSplit()
            ? this.splitRows().map(({ memberId, split }) => ({
                memberId,
                split,
              }))
            : [],
        }),
      );
      if (generation !== this.loadGeneration || this.accountId() !== accountId)
        return;
      const id = (response as { _id?: unknown })._id;
      if (typeof id !== 'string') throw new Error('CATEGORY_RESPONSE_INVALID');
      await this.refreshMaster(accountId, generation);
      if (generation !== this.loadGeneration || this.accountId() !== accountId)
        return;
      this.model.update((m) => ({ ...m, categoryId: id }));
      this.categoryDialog.set(false);
      this.categoryName.set('');
      this.customSplit.set(false);
      this.splitRows.set([]);
    } catch {
      if (generation === this.loadGeneration && this.accountId() === accountId)
        this.categoryError.set(
          'Kategorie konnte nicht angelegt werden. Deine Vorlageneingaben bleiben erhalten.',
        );
    } finally {
      if (generation === this.loadGeneration && this.accountId() === accountId)
        this.categorySaving.set(false);
    }
  }

  private async refreshMaster(accountId: string, generation: number) {
    const master = await firstValueFrom(this.data.load(accountId));
    if (generation === this.loadGeneration && this.accountId() === accountId)
      this.master.set(master);
  }

  protected cancelCategory() {
    this.categoryDialog.set(false);
    this.categoryError.set(null);
  }
  protected cancel() {
    void this.returnToListOrAccount();
  }
  protected finish() {
    void this.returnToListOrAccount();
  }
  protected finishLabel(): string {
    return this.route.snapshot.queryParamMap.get('returnTo') ===
      'recurrence-list'
      ? 'Zur Vorlagenliste'
      : 'Zum Konto';
  }
  private returnToListOrAccount(): Promise<boolean> {
    if (this.route.snapshot.queryParamMap.get('returnTo') !== 'recurrence-list')
      return this.router.navigate(['/accounts', this.accountId()]);

    const queryParams: Params = { view: 'templates' };
    for (const key of [
      'q',
      'preset',
      'categoryId',
      'type',
      'source',
      'paidByMemberId',
      'intervalMonths',
      'sort',
      'direction',
      'cursor',
      'limit',
    ]) {
      const value = this.route.snapshot.queryParamMap.get(key);
      if (value !== null) queryParams[key] = value;
    }
    return this.router.navigate(
      ['/accounts', this.accountId(), 'transactions'],
      { queryParams },
    );
  }
  protected currency() {
    return this.master()?.account.currency ?? 'EUR';
  }
}
