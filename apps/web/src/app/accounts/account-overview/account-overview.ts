import { Component, computed, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { CardModule } from 'primeng/card';
import { ButtonModule } from 'primeng/button';
import { ChartModule } from 'primeng/chart';
import { AvatarModule } from 'primeng/avatar';
import { TooltipModule } from 'primeng/tooltip';
import {
  TimelineModule,
  type TimelinePassThroughOptions,
} from 'primeng/timeline';
import { MessageModule } from 'primeng/message';
import { select, Store } from '@ngxs/store';
import { AccountOverviewState } from '../state/account-overview.state';
import { AccountMemberUi } from '@/accounts/domain/account-overview.ui-model';
import { formatMonthValue } from '@/shared/utils/calendar-picker';
import { RouterLink } from '@angular/router';
import { formatActivityInstant } from '../activity/activity-presentation';
import { recurrenceDestination } from '../recurrences/recurrence-navigation';
import type { RecurrenceAttention } from '@tobu/contracts/views';

@Component({
  selector: 'tbf-account-overview',
  standalone: true,
  imports: [
    CommonModule,
    CardModule,
    ButtonModule,
    ChartModule,
    AvatarModule,
    TooltipModule,
    TimelineModule,
    MessageModule,
    RouterLink,
  ],
  templateUrl: './account-overview.html',
  styleUrls: ['./account-overview.scss'],
})
export class AccountOverview {
  protected readonly activityDate = formatActivityInstant;
  protected readonly timelinePt: TimelinePassThroughOptions = {
    event: { class: '!flex-[1_0_13rem]' },
    eventOpposite: { class: '!flex-none !pb-2 !pl-0 !pr-4 !pt-0' },
    eventSeparator: { class: 'items-center' },
    eventContent: { class: 'flex flex-col !pb-2 !pl-0 !pr-4 !pt-2' },
  };

  private store = inject(Store);

  currentMember = computed<AccountMemberUi | undefined>(() =>
    this.members().find(
      (m: AccountMemberUi) => m.id === 'm1' || m.id === '4a7b',
    ),
  ); // TODO aktueller User (über AuthService)
  account = select(AccountOverviewState.account);
  members = select(AccountOverviewState.members);
  quickStats = select(AccountOverviewState.quickStats);
  lineChartData = select(AccountOverviewState.lineChartData);
  doughnutData = select(AccountOverviewState.doughnutData);
  pieChartData = select(AccountOverviewState.pieChartData);
  insights = select(AccountOverviewState.insights);
  protected readonly recurrenceDestination = recurrenceDestination;
  protected readonly recurrenceAttention = computed(() =>
    this.insights().flatMap((insight) =>
      insight.recurrenceAttention ? [insight.recurrenceAttention] : [],
    ),
  );

  protected attentionMonths(attention: RecurrenceAttention) {
    return [
      ...new Set(attention.bookings.map((item) => item.occurrenceKey)),
    ].sort();
  }

  protected attentionQuery(months: string[]) {
    return {
      historyStatus: 'pending',
      historyFromMonth: months[0],
      historyToMonth: months.at(-1),
    };
  }
  timeline = select(AccountOverviewState.timeline);
  loading = select(AccountOverviewState.loading);

  // ---- Helper: Monatswert (YYYY-MM, Monatsanker oder ISO-Tag) → z.B. "Aug. 2025", UTC-basiert ----
  private monthLabel = (iso: string | undefined) => formatMonthValue(iso);

  // ---- Header-Anzeigen (berechnet) ----
  currentMonthLabel = computed(() =>
    this.monthLabel(this.account()?.currentMonthIso),
  );
  currentBalanceMajor = computed(
    () => (this.account()?.currentBalanceMinor ?? 0) / 100,
  );
  forecastMajor = computed(() => (this.account()?.forecastMinor ?? 0) / 100);
  balanceChangePct = computed(() => this.account()?.balanceChangePct ?? 0);
  accountWarning = computed(() => this.account()?.warning);

  // Verlauf Chart
  lineChartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: {
      y: { ticks: { callback: (v: number) => v + ' €' } },
      x: { display: true },
    },
  };

  // Doughnut-Chart (Einnahmen vs Ausgaben)
  doughnutOptions = {
    responsive: true,
    maintainAspectRatio: false,
    layout: {
      padding: {
        top: 4,
        right: 8,
        bottom: 4,
        left: 8,
      },
    },
    plugins: {
      legend: {
        position: 'bottom',
        labels: {
          usePointStyle: true,
          boxWidth: 8,
          boxHeight: 8,
          padding: 12,
        },
      },
    },
    cutout: '58%',
  };

  // Pie-Chart (Top Kategorien)
  pieChartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { position: 'bottom' } },
  };

  ngOnInit() {}
}
