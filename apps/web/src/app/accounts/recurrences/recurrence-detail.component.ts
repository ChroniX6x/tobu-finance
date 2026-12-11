import { HttpErrorResponse } from '@angular/common/http';
import {
  CurrencyPipe,
  formatCurrency,
  getCurrencySymbol,
  NgTemplateOutlet,
} from '@angular/common';
import { DateTime } from 'luxon';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  Injector,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { Dialog } from 'primeng/dialog';
import { InputText } from 'primeng/inputtext';
import type { MenuItem } from 'primeng/api';
import { Menu } from 'primeng/menu';
import { Message } from 'primeng/message';
import { Select } from 'primeng/select';
import { Tag } from 'primeng/tag';
import {
  isRecurrenceDue,
  RecurrenceHistoryQuerySchema,
  RecurrenceDetailSchema,
  RecurrenceHistorySchema,
  RecurrenceRevisionsSchema,
  type RecurrenceConfig,
} from '@tobu/contracts/recurrences';
import {
  bankDateFromCarrier,
  monthKeyFromAnchor,
} from '@tobu/contracts/calendar';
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
import { RecurrenceDeleteComponent } from './recurrence-delete.component';
import { RecurrenceDiscardComponent } from './recurrence-discard.component';
import { RecurrenceLifecycleService } from './recurrence-lifecycle.service';
import { RecurrenceActivationDialogComponent } from './recurrence-activation-dialog.component';
import { RecurrenceOccurrenceActionsService } from './recurrence-occurrence-actions.service';
import { recurrenceListParams } from './recurrence-navigation';
import {
  revisionDiff,
  revisionFields,
  revisionLabels,
} from './recurrence-revision-diff';

type Section = 'detail' | 'history' | 'revisions';
type Category = AccountMasterDataResponse['categories'][number];
type Member = AccountMasterDataResponse['members'][number];
type Detail = ReturnType<typeof RecurrenceDetailSchema.parse>;
type History = ReturnType<typeof RecurrenceHistorySchema.parse>;
type Revisions = ReturnType<typeof RecurrenceRevisionsSchema.parse>;
type Occurrence = History['items'][number];
type OccurrenceAction = {
  accountId: string;
  recurrenceId: string;
  section: Section;
  month: string;
  action: 'skip' | 'unskip';
  version: number;
  current: boolean;
  canGenerate: boolean;
  pending?: { id: string; version: number };
};
type Screen =
  | { kind: 'detail'; data: Detail }
  | { kind: 'history'; data: History }
  | { kind: 'revisions'; data: Revisions }
  | { kind: 'missing' }
  | { kind: 'error' };

@Component({
  selector: 'tbf-recurrence-detail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CurrencyPipe,
    FormsModule,
    NgTemplateOutlet,
    RouterLink,
    ButtonModule,
    Dialog,
    InputText,
    Menu,
    Message,
    Select,
    Tag,
    RecurrenceDeleteComponent,
    RecurrenceDiscardComponent,
    RecurrenceActivationDialogComponent,
  ],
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
  readonly deleted = output<void>();
  protected readonly deleteTarget = signal('');
  private readonly deleteMenuTrigger =
    viewChild<ElementRef<HTMLButtonElement>>('deleteMenuTrigger');
  private readonly discardTrigger =
    viewChild<ElementRef<HTMLButtonElement>>('discardTrigger');
  private readonly revisionsTab =
    viewChild<ElementRef<HTMLButtonElement>>('revisionsTab');
  protected readonly deleteActions: MenuItem[] = [
    {
      label: 'Vorlage löschen',
      icon: 'pi pi-trash',
      command: () => {
        this.deleteMenuTrigger()?.nativeElement.focus();
        this.deleteTarget.set(`${this.accountId()}/${this.recurrenceId()}`);
      },
    },
  ];
  protected readonly discardTarget = signal<{
    accountId: string;
    recurrenceId: string;
    revisionId: string;
  } | null>(null);

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly service = inject(RecurrenceDetailService);
  private readonly lifecycle = inject(RecurrenceLifecycleService);
  private readonly occurrenceActions = inject(
    RecurrenceOccurrenceActionsService,
  );
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private occurrenceTrigger: HTMLElement | null = null;
  private readonly occurrenceCancel =
    viewChild<ElementRef<HTMLButtonElement>>('occurrenceCancel');
  private readonly deactivationCancel =
    viewChild<ElementRef<HTMLButtonElement>>('deactivationCancel');
  private readonly lifecycleTrigger =
    viewChild<ElementRef<HTMLButtonElement>>('lifecycleTrigger');
  private readonly activation = viewChild(RecurrenceActivationDialogComponent);
  private dialogScope = '';
  private lifecyclePreviewRequest = 0;
  private occurrenceRequest = 0;
  private readonly occurrenceReload = signal(0);
  protected readonly occurrenceDialog = signal<OccurrenceAction | null>(null);
  protected readonly occurrenceBusy = signal(false);
  protected readonly occurrenceError = signal('');

  protected readonly loading = signal(true);
  private readonly deactivating = signal(false);
  protected readonly lifecycleBusy = computed(
    () => this.deactivating() || this.activation()?.busyId() != null,
  );
  protected readonly lifecycleError = signal('');
  protected readonly pendingPreview = signal<History['items'] | null>(null);
  protected readonly pendingLoading = signal(false);
  protected readonly screen = signal<Screen | null>(null);
  protected readonly historyStatus = signal('');
  protected readonly historySource = signal('');
  protected readonly historyFromMonth = signal('');
  protected readonly historyToMonth = signal('');
  protected readonly historyDirection = signal('desc');
  protected readonly historyFilterError = signal(false);
  protected readonly historyStatusOptions = [
    { label: 'Alle', value: '' },
    { label: 'Offen', value: 'pending' },
    { label: 'Gebucht', value: 'booked' },
    { label: 'Ausgesetzt', value: 'skipped' },
    { label: 'Freigegeben', value: 'released' },
  ];
  protected readonly historySourceOptions = [
    { label: 'Alle', value: '' },
    { label: 'Automatisch erzeugt', value: 'generated' },
    { label: 'Manuell zugeordnet', value: 'manualLinked' },
  ];
  protected readonly historyDirectionOptions = [
    { label: 'Neueste zuerst', value: 'desc' },
    { label: 'Älteste zuerst', value: 'asc' },
  ];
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
  protected readonly revisionFields = revisionFields;
  protected readonly revisionLabels = revisionLabels;
  protected readonly revisionGroups = computed(() => {
    const items = this.revisions()?.items ?? [];
    return [
      {
        title: 'Konfigurationsversionen',
        items: items.filter((item) => !item.discardedAt),
      },
      {
        title: 'Audit – verworfene Fassungen',
        items: items.filter((item) => item.discardedAt),
      },
    ].filter((group) => group.items.length > 0);
  });
  protected readonly revisionChanges = computed(() => {
    const selection = this.revisions()?.selection;
    return selection?.previousRevision
      ? revisionDiff(
          selection.previousRevision.config,
          selection.revision.config,
        )
      : [];
  });
  protected readonly error = computed(() => this.screen()?.kind === 'error');
  protected readonly missing = computed(
    () => this.screen()?.kind === 'missing',
  );

  constructor() {
    afterNextRender(() => {
      const element = this.host.nativeElement;
      const compact =
        element.ownerDocument.defaultView?.matchMedia(
          '(max-width: 760px)',
        ).matches;
      element.querySelector<HTMLButtonElement>('.back-button')?.focus({
        preventScroll: !compact,
      });
    });
    combineLatest([
      toObservable(this.accountId),
      toObservable(this.recurrenceId),
      toObservable(this.section),
      this.route.queryParamMap,
      toObservable(this.occurrenceReload),
    ])
      .pipe(
        map(([accountId, recurrenceId, section, params, reload]) => ({
          accountId,
          recurrenceId,
          section,
          reload,
          historyCursor: params.get('historyCursor') ?? undefined,
          historyStatus: params.get('historyStatus') ?? undefined,
          historySource: params.get('historySource') ?? undefined,
          historyFromMonth: params.get('historyFromMonth') ?? undefined,
          historyToMonth: params.get('historyToMonth') ?? undefined,
          historyDirection: params.get('historyDirection') ?? undefined,
          revisionsCursor: params.get('revisionsCursor') ?? undefined,
          revisionId: params.get('revisionId') ?? undefined,
        })),
        distinctUntilChanged(
          (left, right) => JSON.stringify(left) === JSON.stringify(right),
        ),
        tap((value) => {
          const scope = `${value.accountId}/${value.recurrenceId}/${value.section}`;
          if (scope !== this.dialogScope) {
            this.dialogScope = scope;
            this.lifecyclePreviewRequest += 1;
            this.occurrenceRequest += 1;
            this.pendingPreview.set(null);
            this.pendingLoading.set(false);
            this.deactivating.set(false);
            this.lifecycleError.set('');
            this.occurrenceDialog.set(null);
            this.occurrenceTrigger = null;
            this.occurrenceBusy.set(false);
            this.occurrenceError.set('');
          }
          this.loading.set(true);
          this.historyStatus.set(value.historyStatus ?? '');
          this.historySource.set(value.historySource ?? '');
          this.historyFromMonth.set(value.historyFromMonth ?? '');
          this.historyToMonth.set(value.historyToMonth ?? '');
          this.historyDirection.set(value.historyDirection ?? 'desc');
          this.historyFilterError.set(false);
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
                direction: value.historyDirection,
              })
              .pipe(map((data): Screen => ({ kind: 'history', data })));
          } else if (value.section === 'revisions') {
            result = this.service
              .loadRevisions(value.accountId, value.recurrenceId, {
                cursor: value.revisionsCursor,
                revisionId: value.revisionId,
              })
              .pipe(map((data): Screen => ({ kind: 'revisions', data })));
          } else {
            result = this.service
              .loadDetail(value.accountId, value.recurrenceId)
              .pipe(map((data): Screen => ({ kind: 'detail', data })));
          }
          return result.pipe(
            catchError((error: unknown) =>
              of<Screen>({
                kind:
                  error instanceof HttpErrorResponse && error.status === 404
                    ? 'missing'
                    : 'error',
              }),
            ),
          );
        }),
        tap(() => this.loading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((value) => {
        this.screen.set(value);
        if (
          value.kind === 'detail' &&
          this.route.snapshot.queryParamMap.get('lifecycle') === 'deactivate'
        ) {
          this.openDeactivationPreview();
        }
      });
  }

  protected categoryName(categoryId: string): string {
    return (
      this.categories().find((category) => category.categoryId === categoryId)
        ?.name ?? 'Unbekannte Kategorie'
    );
  }

  protected occurrenceAction(item: Occurrence): 'skip' | 'unskip' | null {
    if (item.resolution === 'skipped') return 'unskip';
    return item.resolution === 'generated' && item.parent.status === 'pending'
      ? 'skip'
      : null;
  }

  protected openOccurrenceAction(
    month: string,
    action: 'skip' | 'unskip',
    item?: Occurrence,
  ): void {
    if (this.occurrenceBusy() || this.occurrenceDialog()) return;
    const focused = this.host.nativeElement.ownerDocument.activeElement;
    this.occurrenceTrigger = focused instanceof HTMLElement ? focused : null;
    const accountId = this.accountId();
    const recurrenceId = this.recurrenceId();
    const section = this.section();
    const parent = item?.parent;
    const displayedVersion =
      this.detail()?.recurrence.mutationVersion ??
      this.history()?.mutationVersion;
    const generation = this.occurrenceRequest;
    this.occurrenceError.set('');
    this.occurrenceBusy.set(true);
    this.service
      .loadDetail(accountId, recurrenceId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (detail) => {
          if (
            generation !== this.occurrenceRequest ||
            !this.sameDetailTarget(accountId, recurrenceId, section)
          )
            return;
          this.occurrenceBusy.set(false);
          if (
            displayedVersion !== undefined &&
            displayedVersion !== detail.recurrence.mutationVersion
          ) {
            this.occurrenceError.set(
              'Der Terminstand hat sich geändert. Bitte prüfe den neu geladenen Stand.',
            );
            this.occurrenceReload.update((value) => value + 1);
            return;
          }
          if (
            !detail.currentMonth ||
            (!detail.recurrence.isActive && month > detail.currentMonth)
          ) {
            this.occurrenceError.set(
              'Dieser Termin kann derzeit nicht geändert werden.',
            );
            return;
          }
          const config = detail.recurrence.currentRevision.config;
          this.occurrenceDialog.set({
            accountId,
            recurrenceId,
            section,
            month,
            action,
            version: detail.recurrence.mutationVersion,
            current: month === detail.currentMonth,
            canGenerate:
              detail.recurrence.isActive &&
              isRecurrenceDue(month, config.startMonth, config.intervalMonths),
            ...(parent
              ? {
                  pending: {
                    id: parent.id,
                    version: parent.mutationVersion ?? 0,
                  },
                }
              : {}),
          });
        },
        error: () => {
          if (
            generation !== this.occurrenceRequest ||
            !this.sameDetailTarget(accountId, recurrenceId, section)
          )
            return;
          this.occurrenceBusy.set(false);
          this.occurrenceError.set(
            'Der aktuelle Terminstand konnte nicht geladen werden.',
          );
        },
      });
  }

  protected confirmOccurrenceAction(choice?: 'generate' | 'release'): void {
    const dialog = this.occurrenceDialog();
    if (
      !dialog ||
      this.occurrenceBusy() ||
      !this.sameDetailTarget(
        dialog.accountId,
        dialog.recurrenceId,
        dialog.section,
      )
    )
      return;
    const command = {
      expectedVersion: dialog.version,
      commandId: crypto.randomUUID(),
    };
    const body =
      dialog.action === 'skip'
        ? {
            ...command,
            confirmPendingRemoval: !!dialog.pending,
            ...(dialog.pending ? { pending: dialog.pending } : {}),
          }
        : { ...command, ...(choice ? { currentChoice: choice } : {}) };
    this.occurrenceBusy.set(true);
    this.occurrenceActions
      .change(
        dialog.accountId,
        dialog.recurrenceId,
        dialog.month,
        dialog.action,
        body,
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.finishOccurrenceAction(dialog),
        error: () =>
          this.finishOccurrenceAction(
            dialog,
            'Die Terminaktion wurde nicht bestätigt. Bitte prüfe den neu geladenen Stand.',
          ),
      });
  }

  protected cancelOccurrenceAction(): void {
    if (this.occurrenceBusy()) return;
    this.occurrenceDialog.set(null);
  }

  protected readonly occurrenceKeydown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    this.cancelOccurrenceAction();
  };

  protected focusOccurrenceCancel(): void {
    this.occurrenceCancel()?.nativeElement.focus();
  }

  protected restoreOccurrenceFocus(): void {
    const trigger = this.occurrenceTrigger;
    this.occurrenceTrigger = null;
    if (trigger?.isConnected && !trigger.matches(':disabled')) trigger.focus();
    else if (trigger)
      this.host.nativeElement
        .querySelector<HTMLElement>('.back-button')
        ?.focus();
  }

  private sameDetailTarget(
    accountId: string,
    recurrenceId: string,
    section: Section,
  ): boolean {
    return (
      this.accountId() === accountId &&
      this.recurrenceId() === recurrenceId &&
      this.section() === section
    );
  }

  private finishOccurrenceAction(dialog: OccurrenceAction, message = ''): void {
    if (
      !this.sameDetailTarget(
        dialog.accountId,
        dialog.recurrenceId,
        dialog.section,
      ) ||
      this.occurrenceDialog() !== dialog
    )
      return;
    this.occurrenceDialog.set(null);
    this.occurrenceBusy.set(false);
    this.occurrenceError.set(message);
    this.occurrenceReload.update((value) => value + 1);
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
    if (occurrence.parent?.status === 'booked') return 'Gebucht';
    return occurrence.parent?.status === 'pending'
      ? 'Noch offen'
      : this.statusLabel(occurrence.resolution);
  }

  protected actualDate(occurrence: Detail['recent'][number]): string | null {
    const parent = occurrence.parent;
    return parent?.status === 'booked' && parent.bookDate
      ? bankDateFromCarrier(parent.bookDate)
      : null;
  }

  protected readonly financialMonth = monthKeyFromAnchor;

  protected readonly historyRows = computed(() => {
    const detail = this.detail();
    if (detail) {
      return {
        items: detail.recent,
        isActive: detail.recurrence.isActive,
        currentMonth: detail.currentMonth,
      };
    }
    const history = this.history();
    return (
      history && {
        items: history.items,
        isActive: history.isActive !== false,
        currentMonth: history.currentMonth,
      }
    );
  });

  protected changeLifecycle(): void {
    const detail = this.detail();
    if (!detail || this.lifecycleBusy()) return;
    const activate = !detail.recurrence.isActive;
    if (!activate) {
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { lifecycle: 'deactivate' },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
      this.openDeactivationPreview();
      return;
    }
    this.lifecycleError.set('');
    this.activation()?.open({
      accountId: this.accountId(),
      recurrenceId: detail.recurrence.id,
      expectedVersion: detail.recurrence.mutationVersion,
      trigger: this.lifecycleTrigger()?.nativeElement ?? null,
    });
  }

  protected cancelDeactivation(): void {
    if (this.deactivating()) return;
    this.pendingPreview.set(null);
    this.clearLifecycleIntent();
  }

  protected readonly deactivationKeydown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    this.cancelDeactivation();
  };

  protected focusDeactivationCancel(): void {
    this.deactivationCancel()?.nativeElement.focus();
  }

  protected restoreDeactivationFocus(): void {
    if (!this.pendingPreview() && !this.pendingLoading())
      this.lifecycleTrigger()?.nativeElement.focus();
  }

  private clearLifecycleIntent(): void {
    if (this.route.snapshot.queryParamMap.has('lifecycle'))
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { lifecycle: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
  }

  private openDeactivationPreview(): void {
    const detail = this.detail();
    if (!detail || this.pendingLoading() || this.pendingPreview()) return;
    const accountId = this.accountId();
    const recurrenceId = detail.recurrence.id;
    const section = this.section();
    const requestId = ++this.lifecyclePreviewRequest;
    const isCurrentRequest = () =>
      this.lifecyclePreviewRequest === requestId &&
      this.sameDetailTarget(accountId, recurrenceId, section);
    this.pendingLoading.set(true);
    this.lifecycleError.set('');
    this.service
      .loadPending(accountId, recurrenceId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (items) => {
          if (!isCurrentRequest()) return;
          this.pendingPreview.set(items);
          this.pendingLoading.set(false);
        },
        error: () => {
          if (!isCurrentRequest()) return;
          this.lifecycleError.set(
            'Offene Buchungen konnten nicht sicher geladen werden. Die Vorlage wurde nicht deaktiviert.',
          );
          this.pendingLoading.set(false);
        },
        complete: () => {
          if (isCurrentRequest()) this.pendingLoading.set(false);
        },
      });
  }

  protected confirmDeactivation(): void {
    const detail = this.detail();
    if (
      !detail?.recurrence.isActive ||
      !this.pendingPreview() ||
      this.lifecycleBusy()
    )
      return;
    const accountId = this.accountId();
    const recurrenceId = detail.recurrence.id;
    const section = this.section();
    const generation = this.lifecyclePreviewRequest;
    const current = () =>
      generation === this.lifecyclePreviewRequest &&
      this.sameDetailTarget(accountId, recurrenceId, section);
    this.deactivating.set(true);
    this.clearLifecycleIntent();
    this.lifecycleError.set('');
    this.lifecycle
      .change(accountId, recurrenceId, false, {
        expectedVersion: detail.recurrence.mutationVersion,
        commandId: crypto.randomUUID(),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          if (!current()) return;
          this.pendingPreview.set(null);
          this.deactivating.set(false);
          this.reloadLifecycle();
        },
        error: (error: unknown) => {
          if (!current()) return;
          const body = error as { error?: { code?: string } };
          this.pendingPreview.set(null);
          this.deactivating.set(false);
          this.lifecycleFailed(body.error?.code === 'VERSION_STALE');
        },
      });
  }

  protected reloadLifecycle(): void {
    this.occurrenceReload.update((value) => value + 1);
  }

  protected lifecycleFailed(stale: boolean): void {
    this.lifecycleError.set(
      stale
        ? 'Die Vorlage wurde geändert. Der aktuelle Status wurde neu geladen.'
        : 'Der Status konnte nicht geändert werden.',
    );
    if (stale) this.reloadLifecycle();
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
    const filters = RecurrenceHistoryQuerySchema.safeParse({
      status: this.historyStatus() || undefined,
      source: this.historySource() || undefined,
      fromMonth: this.historyFromMonth() || undefined,
      toMonth: this.historyToMonth() || undefined,
      direction: this.historyDirection(),
    });
    this.historyFilterError.set(!filters.success);
    if (!filters.success) return;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        historyStatus: this.historyStatus() || null,
        historySource: this.historySource() || null,
        historyFromMonth: this.historyFromMonth() || null,
        historyToMonth: this.historyToMonth() || null,
        historyDirection: filters.data.direction === 'asc' ? 'asc' : null,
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

  protected resetHistoryFilters(): void {
    this.historyStatus.set('');
    this.historySource.set('');
    this.historyFromMonth.set('');
    this.historyToMonth.set('');
    this.historyDirection.set('desc');
    this.applyHistoryFilters();
  }

  protected previousHistoryPage(): void {
    if (!this.hasPreviousHistoryPage()) return;
    void this.navigateQuery({
      historyCursor: this.history()?.previousCursor ?? null,
    });
  }

  protected hasPreviousHistoryPage(): boolean {
    const history = this.history();
    return (
      !!history?.previousCursor ||
      (history?.items.length === 0 && this.routeHasHistoryCursor())
    );
  }

  protected nextRevisionPage(): void {
    const next = this.revisions()?.nextCursor;
    if (next)
      void this.navigateQuery({ revisionsCursor: next, revisionId: null });
  }

  protected previousRevisionPage(): void {
    if (!this.routeHasRevisionsCursor()) return;
    void this.navigateQuery({
      revisionsCursor: this.revisions()?.previousCursor ?? null,
      revisionId: null,
    });
  }

  protected selectRevision(revisionId: string): void {
    void this.navigateQuery({ revisionId });
  }

  protected openDiscard(revisionId: string): void {
    this.discardTarget.set({
      accountId: this.accountId(),
      recurrenceId: this.recurrenceId(),
      revisionId,
    });
  }

  protected completeDiscard(revisionId: string): void {
    this.discardTarget.set(null);
    void this.navigateQuery({ revisionId, revisionsCursor: null });
    this.restoreDialogFocus(this.revisionsTab()?.nativeElement);
  }

  protected cancelDiscard(): void {
    this.discardTarget.set(null);
    this.restoreDialogFocus(this.discardTrigger()?.nativeElement);
  }

  protected cancelDelete(): void {
    this.deleteTarget.set('');
    this.restoreDialogFocus(this.deleteMenuTrigger()?.nativeElement);
  }

  private restoreDialogFocus(trigger?: HTMLButtonElement): void {
    afterNextRender(
      () => {
        if (trigger?.isConnected) trigger.focus({ preventScroll: true });
      },
      { injector: this.injector },
    );
  }

  protected revisionDate(instant: string): string {
    return DateTime.fromISO(instant, { zone: 'utc' }).toFormat(
      "dd.LL.yyyy HH:mm 'UTC'",
    );
  }

  protected revisionValue(
    field: keyof RecurrenceConfig,
    config: RecurrenceConfig,
  ): string {
    switch (field) {
      case 'type':
        return config.type === 'income' ? 'Einnahme' : 'Ausgabe';
      case 'expectedAmountMinor':
        return config.expectedAmountMinor === 0
          ? 'Betrag unbekannt'
          : formatCurrency(
              this.signedAmount(config.expectedAmountMinor, config.type),
              'de-DE',
              getCurrencySymbol(this.currency(), 'wide', 'de-DE'),
              this.currency(),
              '1.2-2',
            );
      case 'categoryId':
        return this.categoryName(config.categoryId);
      case 'source':
        return config.source === 'shared' ? 'Gemeinschaftskonto' : 'Privat';
      case 'paidByMemberId':
        return config.paidByMemberId
          ? this.memberName(config.paidByMemberId)
          : 'Kein Mitglied';
      case 'intervalMonths':
        return config.intervalMonths === 1
          ? 'Monatlich'
          : `Alle ${config.intervalMonths} Monate`;
      case 'dayOfMonth':
        return config.dayOfMonth === null
          ? 'Ohne festen Tag'
          : String(config.dayOfMonth);
      case 'notes':
        return config.notes || 'Keine Notiz';
      default:
        return config[field];
    }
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
      {
        queryParamsHandling: 'merge',
        queryParams: {
          ...(section === 'revisions' ? {} : { revisionId: null }),
          ...(section === this.section() ? {} : { lifecycle: null }),
        },
      },
    );
  }

  protected closeDetails(): void {
    void this.router.navigate(
      ['/accounts', this.accountId(), 'transactions', 'recurrences'],
      { queryParams: recurrenceListParams(this.route.snapshot.queryParamMap) },
    );
  }

  protected completeDelete(): void {
    this.deleteTarget.set('');
    this.deleted.emit();
    this.closeDetails();
  }

  protected edit(): void {
    void this.router.navigate(
      [
        '/accounts',
        this.accountId(),
        'transactions',
        'recurrences',
        this.recurrenceId(),
        'edit',
      ],
      { queryParams: recurrenceListParams(this.route.snapshot.queryParamMap) },
    );
  }

  private navigateQuery(queryParams: Record<string, string | null>): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams,
      queryParamsHandling: 'merge',
    });
  }
}
