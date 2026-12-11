import { Routes } from '@angular/router';
import { MessageService } from 'primeng/api';
import { provideStates } from '@ngxs/store';
import { Accounts } from './accounts';
import { AccountShell } from './account-shell/account-shell';
import { AccountOverview } from './account-overview/account-overview';
import { recurrenceFormCanDeactivate } from './recurrences/recurrence-edit.guard';
import { AccountsSummaryState } from './state/accounts-summary.state';
import { AccountOverviewState } from './state/account-overview.state';
import { MonthViewState } from './month-view/month-view.state';
import { PlanningPageState } from './account-management/planning/state/planning.state';
import { accountEntryEnsureResolver } from './recurrences/account-entry-ensure.service';

export default [
  {
    path: '',
    component: Accounts,
    providers: [provideStates([AccountsSummaryState])],
  },
  {
    path: ':accountId',
    component: AccountShell,
    data: { breadcrumb: 'Account' },
    resolve: { recurrenceEntryEnsure: accountEntryEnsureResolver },
    runGuardsAndResolvers: 'paramsChange',
    providers: [provideStates([AccountOverviewState])],
    children: [
      {
        path: '',
        component: AccountOverview,
      },
      {
        path: 'transactions',
        data: { breadcrumb: 'Buchungen' },
        loadChildren: () =>
          import('@/transactions/transactions-page/transactions-page.routes'),
      },
      {
        path: 'activity',
        data: { breadcrumb: 'Aktivitäten' },
        loadComponent: () =>
          import('./activity/account-activity').then((m) => m.AccountActivity),
      },
      {
        path: 'month',
        data: { breadcrumb: 'Monat' },
        providers: [provideStates([MonthViewState])],
        loadComponent: () =>
          import('./month-view/month-view').then((m) => m.MonthView),
      },
      {
        path: 'manage',
        data: { breadcrumb: 'Account verwalten' },
        loadChildren: () =>
          import('./account-management/master-data/master-data-page.routes'),
      },
      {
        path: 'planning',
        data: { breadcrumb: 'Planung' },
        providers: [provideStates([PlanningPageState]), MessageService],
        loadComponent: () =>
          import('./account-management/planning/planning-page.component').then(
            (m) => m.PlanningPageComponent,
          ),
      },
      {
        path: 'recurrences/create',
        canDeactivate: [recurrenceFormCanDeactivate],
        data: { breadcrumb: 'Buchungsvorlage anlegen' },
        loadComponent: () =>
          import('./recurrences/recurrence-create.component').then(
            (m) => m.RecurrenceCreateComponent,
          ),
      },
    ],
  },
  { path: '**', redirectTo: '/notfound' },
] as Routes;
