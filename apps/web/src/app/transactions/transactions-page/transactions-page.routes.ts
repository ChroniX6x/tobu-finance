import { Routes } from '@angular/router';
import { provideStates } from '@ngxs/store';
import { TransactionPageState } from '../state/transaction-page.state';
import { TransactionCaptureState } from '../state/transaction-capture.state';
import { createStateRouteInitializer } from '@/shared/state/route-initializer';
import { LoadTransactions } from '../state/transaction-page.actions';
import { LoadAccounts } from '@/shared/state/account.state';
import { LoadCategories } from '@/shared/state/categories.state';
import { RecurrenceListState } from '@/accounts/recurrences/recurrence-list.state';

export default [
  {
    path: '',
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
      transactions: createStateRouteInitializer(
        (route) =>
          new LoadTransactions({
            accountId: route.params['accountId'],
            page: 1,
          }),
      ),
    },
  },
] as Routes;
