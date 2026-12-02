import { Route, Routes } from '@angular/router';
import { provideStates } from '@ngxs/store';
import { TransactionPageState } from '../state/transaction-page.state';
import { TransactionCaptureState } from '../state/transaction-capture.state';
import { createStateRouteInitializer } from '@/shared/state/route-initializer';
import { LoadTransactions } from '../state/transaction-page.actions';
import { LoadAccounts } from '@/shared/state/account.state';
import { LoadCategories } from '@/shared/state/categories.state';
import { RecurrenceListState } from '@/accounts/recurrences/recurrence-list.state';
import { recurrenceEditCanDeactivate } from '@/accounts/recurrences/recurrence-edit.guard';

function pageRoute(path: string): Route {
  return {
    path,
    loadComponent: () =>
      import('./transactions-page').then((m) => m.TransactionsPage),
    providers: [
      provideStates([
        TransactionPageState,
        TransactionCaptureState,
        RecurrenceListState,
      ]),
    ],
    resolve: {
      accounts: createStateRouteInitializer(
        (route) => new LoadAccounts(route.params['accountId']),
      ),
      categories: createStateRouteInitializer(
        (route) => new LoadCategories(route.params['accountId']),
      ),
      transactions: createStateRouteInitializer((route) => {
        const transactionId =
          path === '' ? route.queryParamMap.get('transactionId') : null;
        return new LoadTransactions({
          accountId: route.params['accountId'],
          transactionId,
          ...(transactionId
            ? {
                parentTransactionId: 'null',
                monthFrom: null,
                monthTo: null,
                categoryIds: null,
                q: null,
                status: null,
              }
            : {}),
          page: 1,
        });
      }),
    },
  };
}

export default [
  {
    path: 'linked-delete/:transactionId',
    loadComponent: () =>
      import('./linked-delete/linked-delete.component').then(
        (m) => m.LinkedDeleteComponent,
      ),
  },
  {
    path: 'recurrences/:recurrenceId/occurrences/:occurrenceKey/assignment',
    loadComponent: () =>
      import('@/accounts/recurrences/recurrence-assignment.component').then(
        (m) => m.RecurrenceAssignmentComponent,
      ),
  },
  {
    path: 'link-occurrence/:transactionId',
    loadComponent: () =>
      import('@/accounts/recurrences/recurrence-link-target.component').then(
        (m) => m.RecurrenceLinkTargetComponent,
      ),
  },
  {
    path: 'recurrences/:recurrenceId/occurrences/:occurrenceKey/link-candidates',
    loadComponent: () =>
      import(
        '@/accounts/recurrences/recurrence-link-candidates.component'
      ).then((m) => m.RecurrenceLinkCandidatesComponent),
  },
  {
    path: 'recurrences/:recurrenceId/edit',
    canDeactivate: [recurrenceEditCanDeactivate],
    loadComponent: () =>
      import('@/accounts/recurrences/recurrence-edit.component').then(
        (m) => m.RecurrenceEditComponent,
      ),
  },
  pageRoute('recurrences/:recurrenceId/history'),
  pageRoute('recurrences/:recurrenceId/revisions'),
  pageRoute('recurrences/:recurrenceId'),
  pageRoute(''),
] as Routes;
