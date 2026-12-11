import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  effect,
  untracked,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { Store, select } from '@ngxs/store';
import {
  CurrencyPipe,
  NgClass,
  NgStyle,
  PercentPipe,
  SlicePipe,
} from '@angular/common';

import { ButtonModule } from 'primeng/button';
import { ProgressBarModule } from 'primeng/progressbar';
import { TagModule } from 'primeng/tag';
import { TooltipModule } from 'primeng/tooltip';
import { AccordionModule } from 'primeng/accordion';
import { AvatarModule } from 'primeng/avatar';
import { SkeletonModule } from 'primeng/skeleton';
import { DatePickerModule } from 'primeng/datepicker';
import { ChartModule } from 'primeng/chart';
import { FormsModule } from '@angular/forms';

import { MonthViewState } from './month-view.state';
import { LoadMonthView } from './month-view.actions';
import { EinzahlungDrawer } from './components/einzahlung-drawer';
import { MonthViewMemberUi } from '@/accounts/domain/month-view.ui-model';
import { recurrenceDestination } from '../recurrences/recurrence-navigation';
import {
  formatBankDate,
  formatMonthKey,
  monthKeyFromPickerDate,
  pickerDateFromMonthKey,
  shiftMonthKey,
} from '@/shared/utils/calendar-picker';

@Component({
  selector: 'tbf-month-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './month-view.html',
  styleUrl: './month-view.scss',
  imports: [
    NgClass,
    NgStyle,
    CurrencyPipe,
    PercentPipe,
    FormsModule,
    ButtonModule,
    ProgressBarModule,
    TagModule,
    TooltipModule,
    AccordionModule,
    AvatarModule,
    SkeletonModule,
    DatePickerModule,
    ChartModule,
    SlicePipe,
    EinzahlungDrawer,
    RouterLink,
  ],
})
export class MonthView {
  private readonly store = inject(Store);
  private readonly route = inject(ActivatedRoute);

  protected readonly loading = select(MonthViewState.loading);
  protected readonly error = select(MonthViewState.error);
  protected readonly data = select(MonthViewState.data);
  protected readonly recurrenceDestination = recurrenceDestination;
  protected readonly kpis = select(MonthViewState.kpis);
  protected readonly members = select(MonthViewState.members);
  protected readonly categories = select(MonthViewState.categories);
  protected readonly contributionBreakdown = select(
    MonthViewState.contributionBreakdown,
  );
  protected readonly memberIncomes = select(MonthViewState.memberIncomes);
  protected readonly carryovers = select(MonthViewState.carryovers);
  protected readonly selectedMonth = select(MonthViewState.selectedMonth);
  protected readonly formatBankDate = formatBankDate;
  protected readonly categoryHistory = select(MonthViewState.categoryHistory);

  // ── Category palette (deterministic by index, loops for >7 categories) ──────
  private static readonly CATEGORY_COLORS = [
    {
      bar: '#14b8a6',
      dot: '#14b8a6',
      line: 'rgba(20,184,166,0.9)',
      area: 'rgba(20,184,166,0.12)',
    }, // teal
    {
      bar: '#eab308',
      dot: '#eab308',
      line: 'rgba(234,179,8,0.9)',
      area: 'rgba(234,179,8,0.12)',
    }, // yellow
    {
      bar: '#a855f7',
      dot: '#a855f7',
      line: 'rgba(168,85,247,0.9)',
      area: 'rgba(168,85,247,0.12)',
    }, // purple
    {
      bar: '#3b82f6',
      dot: '#3b82f6',
      line: 'rgba(59,130,246,0.9)',
      area: 'rgba(59,130,246,0.12)',
    }, // blue
    {
      bar: '#f97316',
      dot: '#f97316',
      line: 'rgba(249,115,22,0.9)',
      area: 'rgba(249,115,22,0.12)',
    }, // orange
    {
      bar: '#ec4899',
      dot: '#ec4899',
      line: 'rgba(236,72,153,0.9)',
      area: 'rgba(236,72,153,0.12)',
    }, // pink
    {
      bar: '#06b6d4',
      dot: '#06b6d4',
      line: 'rgba(6,182,212,0.9)',
      area: 'rgba(6,182,212,0.12)',
    }, // cyan
  ];

  /** Date object bound to the p-datepicker (view only: month+year) */
  protected pickerDate: Date | null = null;

  protected readonly accountId = toSignal(
    this.route.params.pipe(map((params) => params['accountId'] as string)),
    { initialValue: this.route.snapshot.params['accountId'] as string },
  );
  private readonly requestedMonth = toSignal(
    this.route.queryParamMap.pipe(
      map((params) => params.get('month') ?? undefined),
    ),
    {
      initialValue: this.route.snapshot.queryParamMap.get('month') ?? undefined,
    },
  );

  /** Month label for display e.g. "Aug. 2025" */
  protected readonly monthLabel = computed(() => {
    const m = this.selectedMonth();
    if (!m) return '—';
    return formatMonthKey(m);
  });

  /** Balance display: totalPaid − totalSpent */
  protected readonly balanceMinor = computed(() => {
    const k = this.kpis();
    if (!k) return null;
    return k.totalPaidMinor - k.totalSpentMinor;
  });

  /** Responsive grid class for member cards: exactly as many columns as members (max 3). */
  protected readonly memberGridClass = computed(() => {
    const n = this.members().length;
    if (n <= 1) return 'grid-cols-1';
    if (n === 2) return 'grid-cols-1 md:grid-cols-2';
    return 'grid-cols-1 md:grid-cols-3';
  });

  // ── Member card: deterministic per-member gradient palette ─────────────────
  // 6 colors from the same cool-toned Aura/Tailwind family as the rest of the app.
  // All feel cohesive (no harsh rose/red which reads as "error") but are visually
  // distinct enough to tell members apart.
  // Status (bezahlt / offen) has NO influence on the card background.
  private static readonly MEMBER_PALETTES: Array<{
    r: number;
    g: number;
    b: number;
  }> = [
    { r: 16, g: 185, b: 129 }, // emerald-500  (app primary)
    { r: 6, g: 182, b: 212 }, // cyan-500
    { r: 99, g: 102, b: 241 }, // indigo-500
    { r: 20, g: 184, b: 166 }, // teal-500
    { r: 139, g: 92, b: 246 }, // violet-500
    { r: 14, g: 165, b: 233 }, // sky-500
  ];

  private hashId(id: string): number {
    let h = 0;
    for (let i = 0; i < id.length; i++) {
      h = (Math.imul(31, h) + id.charCodeAt(i)) | 0;
    }
    return Math.abs(h);
  }

  /** Returns inline styles for a member card.
   * Background: deterministic per member-ID (static palette color).
   * Left border: semantic — green = paid, amber = open, white = no contribution due.
   */
  protected memberCardStyle(
    id: string,
    paid: boolean,
    hasDue: boolean,
  ): Record<string, string> {
    const palette = MonthView.MEMBER_PALETTES;
    const { r, g, b } = palette[this.hashId(id) % palette.length];
    const rgb = `${r}, ${g}, ${b}`;

    // Semantic left-border color
    const accentColor = !hasDue
      ? 'rgba(255,255,255,0.20)' // neutral — no contribution this month
      : paid
        ? 'rgba(16, 185, 129, 0.90)' // emerald — fully paid
        : 'rgba(245, 158, 11, 0.90)'; // amber   — open

    return {
      background: `linear-gradient(145deg, rgba(${rgb}, 0.18) 0%, rgba(${rgb}, 0.08) 45%, rgba(255,255,255,0.02) 100%)`,
      'border-top': `1px solid rgba(${rgb}, 0.30)`,
      'border-right': `1px solid rgba(${rgb}, 0.30)`,
      'border-bottom': `1px solid rgba(${rgb}, 0.30)`,
      'border-left': `3px solid ${accentColor}`,
    };
  }

  // ── Category 7 section signals ─────────────────────────────────────────────

  /** Clicked category ID — drives right-column chart; null = total spend */
  protected readonly selectedCategoryId = signal<string | null>(null);

  /** Toggle: show all categories vs. top 5 */
  protected readonly showAllCategories = signal(false);

  /** Slice of categories shown in the left column (top 5 or all) */
  protected readonly visibleCategories = computed(() =>
    this.showAllCategories()
      ? this.categories()
      : this.categories().slice(0, 5),
  );

  /** True when there are more categories than the visible slice */
  protected readonly hasMoreCategories = computed(
    () => this.categories().length > 5,
  );

  /** Chart.js data object — recomputed when history or selectedCategoryId changes */
  protected readonly chartData = computed(() => {
    const history = this.categoryHistory();
    const cats = this.categories();
    const selId = this.selectedCategoryId();

    const labels = history.map((h) => formatMonthKey(h.month, 'MMM'));

    if (selId) {
      // Single selected category with optional budget dashed line
      const catIdx = cats.findIndex((c) => c.id === selId);
      const color =
        MonthView.CATEGORY_COLORS[
          catIdx >= 0 ? catIdx % MonthView.CATEGORY_COLORS.length : 0
        ];
      const cat = cats.find((c) => c.id === selId);

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const datasets: any[] = [
        {
          label: cat?.name ?? '—',
          data: history.map((h) => (h.spentByCategoryId[selId] ?? 0) / 100),
          borderColor: color.line,
          backgroundColor: color.area,
          fill: true,
          tension: 0.4,
          pointRadius: 4,
          pointHoverRadius: 6,
          pointBackgroundColor: color.dot,
        },
      ];

      // Dashed budget line when a budget is defined for this category
      if (cat?.budgetMinor != null && cat.budgetMinor > 0) {
        datasets.push({
          label: 'Budget',
          data: history.map(() => (cat.budgetMinor ?? 0) / 100),
          borderColor: 'rgba(255,255,255,0.28)',
          borderDash: [5, 4],
          backgroundColor: 'transparent',
          fill: false,
          tension: 0,
          pointRadius: 0,
        });
      }

      return { labels, datasets };
    }

    // Default: total spend across all categories per month (single line)
    return {
      labels,
      datasets: [
        {
          label: 'Gesamtausgaben',
          data: history.map(
            (h) =>
              Object.values(h.spentByCategoryId).reduce((a, b) => a + b, 0) /
              100,
          ),
          borderColor: 'rgba(20,184,166,0.9)',
          backgroundColor: 'rgba(20,184,166,0.08)',
          fill: true,
          tension: 0.4,
          pointRadius: 4,
          pointHoverRadius: 6,
          pointBackgroundColor: '#14b8a6',
        },
      ],
    };
  });

  /** Static Chart.js options — dark theme, minimal axes */
  protected readonly chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 250 },
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          label: (ctx: any) =>
            `${ctx.dataset.label}: ${Number(ctx.parsed.y).toLocaleString('de-DE', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} €`,
        },
      },
    },
    scales: {
      x: {
        grid: { color: 'rgba(255,255,255,0.06)' },
        ticks: { color: 'rgba(255,255,255,0.50)', font: { size: 11 } },
      },
      y: {
        beginAtZero: true,
        grid: { color: 'rgba(255,255,255,0.06)' },
        ticks: {
          color: 'rgba(255,255,255,0.50)',
          font: { size: 11 },
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          callback: (v: any) => `${v} €`,
        },
      },
    },
  };

  // ── Drawer signals ────────────────────────────────────────────────────────
  /** Drawer visibility */
  protected readonly drawerVisible = signal(false);
  /** Member for which the payment drawer is opened */
  protected readonly drawerMember = signal<MonthViewMemberUi | null>(null);

  constructor() {
    effect(() => {
      const accountId = this.accountId();
      const month = this.requestedMonth();
      if (accountId)
        untracked(() =>
          this.store.dispatch(new LoadMonthView(accountId, month)),
        );
    });
    effect(() => {
      const month = this.selectedMonth();
      if (month) this.pickerDate = pickerDateFromMonthKey(month);
    });
  }

  protected prevMonth(): void {
    const current = this.selectedMonth();
    if (!current) return;
    this.loadMonth(shiftMonthKey(current, -1));
  }

  protected nextMonth(): void {
    const current = this.selectedMonth();
    if (!current) return;
    this.loadMonth(shiftMonthKey(current, 1));
  }

  protected onPickerMonthSelect(date: Date): void {
    this.loadMonth(monthKeyFromPickerDate(date));
  }

  private loadMonth(month: string): void {
    this.pickerDate = pickerDateFromMonthKey(month);
    this.store.dispatch(new LoadMonthView(this.accountId(), month));
  }

  /** Cents → EUR major (undefined-safe) */
  protected toEur(minor: number | undefined | null): number {
    return (minor ?? 0) / 100;
  }

  protected categoryStatusSeverity(
    status: string,
  ): 'success' | 'warn' | 'danger' | 'secondary' {
    switch (status) {
      case 'ok':
        return 'success';
      case 'over':
        return 'danger';
      default:
        return 'secondary';
    }
  }

  protected categoryStatusLabel(status: string): string {
    switch (status) {
      case 'ok':
        return 'OK';
      case 'over':
        return 'Überschritten';
      default:
        return 'Kein Budget';
    }
  }

  protected memberName(memberId: string): string {
    return this.members().find((m) => m.id === memberId)?.name ?? memberId;
  }

  // ── Phase 9: Beitragslogik-Bereich ────────────────────────────────────────

  /**
   * Task 9.1: Monatsbedarf breakdown by rule type.
   * Shows how the total monthly requirement is composed from
   * base-, additional- and topup-rules.
   * NOTE: carryover is informational context (not part of totalDueMinor calculation).
   */
  protected readonly monthlyRequirementBreakdown = computed(() => {
    const rules = this.contributionBreakdown();
    const base = rules
      .filter((r) => r.type === 'base')
      .reduce((s, r) => s + r.amountMinor, 0);
    const additional = rules
      .filter((r) => r.type === 'additional')
      .reduce((s, r) => s + r.amountMinor, 0);
    const topup = rules
      .filter((r) => r.type === 'topup')
      .reduce((s, r) => s + r.amountMinor, 0);
    const carryover = this.kpis()?.carryoverTotalMinor ?? 0;
    const total = base + additional + topup;
    return { base, additional, topup, carryover, total };
  });

  /** Task 9.2: Human-readable label for rule type */
  protected ruleTypeLabel(type: string): string {
    switch (type) {
      case 'base':
        return 'Basis';
      case 'additional':
        return 'Zusatz';
      case 'topup':
        return 'TopUp';
      default:
        return type;
    }
  }

  /** Task 9.2: PrimeNG tag severity for rule type */
  protected ruleTypeSeverity(
    type: string,
  ): 'success' | 'info' | 'warn' | 'secondary' {
    switch (type) {
      case 'base':
        return 'success';
      case 'additional':
        return 'info';
      case 'topup':
        return 'warn';
      default:
        return 'secondary';
    }
  }

  /** Task 9.2: Human-readable label for distribution mode */
  protected distributionModeLabel(mode: string): string {
    switch (mode) {
      case 'proRataIncome':
        return 'ProRata (Einkommen)';
      case 'perMember':
        return 'Pro Mitglied';
      case 'customSplit':
        return 'Individuell';
      default:
        return mode;
    }
  }

  // ── Phase 8: Detailtabellen computeds ────────────────────────────────────

  /**
   * Per-member breakdown pivoted by rule type (base / additional / topup).
   * Used in the Contribution-Breakdown accordion table.
   * The totalMinor must equal member.monthlyDueMinor (sanity check).
   */
  protected readonly memberBreakdown = computed(() => {
    const members = this.members();
    const rules = this.contributionBreakdown();
    return members.map((member) => {
      const base = rules
        .filter((r) => r.type === 'base')
        .reduce((sum, r) => sum + (r.perMember[member.id] ?? 0), 0);
      const additional = rules
        .filter((r) => r.type === 'additional')
        .reduce((sum, r) => sum + (r.perMember[member.id] ?? 0), 0);
      const topup = rules
        .filter((r) => r.type === 'topup')
        .reduce((sum, r) => sum + (r.perMember[member.id] ?? 0), 0);
      // totalMinor = sum of per-rule distributed amounts (matches dueByMember in backend).
      // Use computed sum so table columns always add up correctly (avoids 1-cent Math.round drift).
      const totalMinor = base + additional + topup;
      return {
        memberId: member.id,
        memberName: member.name,
        base,
        additional,
        topup,
        totalMinor,
      };
    });
  });

  /**
   * True when at least one active contribution rule uses proRataIncome distribution.
   * Controls visibility of the Income-Basis accordion panel.
   */
  protected readonly hasProRata = computed(() =>
    this.contributionBreakdown().some(
      (r) => r.distributionMode === 'proRataIncome',
    ),
  );

  /** True when data is loaded but no contribution rules are active for this month (setup gap). */
  protected readonly hasNoRules = computed(
    () =>
      !!this.data() &&
      !this.loading() &&
      this.contributionBreakdown().length === 0,
  );

  /** True when data is loaded but no members are configured on this account (setup gap). */
  protected readonly hasNoMembers = computed(
    () => !!this.data() && !this.loading() && this.members().length === 0,
  );

  /** True when data is loaded but all KPI values are zero (fresh / unconfigured month). */
  protected readonly isUnconfiguredMonth = computed(
    () => this.hasNoRules() && (this.kpis()?.totalDueMinor ?? 0) === 0,
  );

  /** Deviation label class for Kategorie-Details table */
  protected deviationClass(
    spentMinor: number,
    budgetMinor: number | null,
  ): string {
    if (budgetMinor == null) return 'text-muted-color';
    const diff = spentMinor - budgetMinor;
    if (diff > 0) return 'text-red-400 font-semibold';
    if (diff < 0) return 'text-success-600';
    return 'text-color';
  }

  /** Opens the Einzahlung-Drawer pre-filled with the given member */
  protected openDrawer(member: MonthViewMemberUi): void {
    this.drawerMember.set(member);
    this.drawerVisible.set(true);
  }

  /** Called when the drawer emits (saved) — reloads the month view */
  protected onDrawerSaved(): void {
    const month = this.selectedMonth() ?? undefined;
    this.store.dispatch(new LoadMonthView(this.accountId(), month));
  }

  /** Called from error-state retry button. */
  protected reload(): void {
    this.store.dispatch(
      new LoadMonthView(this.accountId(), this.selectedMonth() ?? undefined),
    );
  }

  /** Returns the color config for a category at a given index in the sorted list */
  protected catColor(index: number) {
    return MonthView.CATEGORY_COLORS[index % MonthView.CATEGORY_COLORS.length];
  }

  /** Toggle selected category; clicking same again deselects → shows total */
  protected selectCategory(catId: string): void {
    this.selectedCategoryId.update((cur) => (cur === catId ? null : catId));
  }

  /** Returns the display name for a category by its ID */
  protected catNameById(catId: string): string {
    return this.categories().find((c) => c.id === catId)?.name ?? catId;
  }
}
