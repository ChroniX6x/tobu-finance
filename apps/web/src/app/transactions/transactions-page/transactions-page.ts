import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { select, Store } from '@ngxs/store';
import { ActivatedRoute, NavigationEnd, Router } from '@angular/router';
import { combineLatest, filter, map, startWith } from 'rxjs';
import { SplitterModule } from 'primeng/splitter';
import { ButtonModule } from 'primeng/button';
import { TransactionPageState } from '../state/transaction-page.state';
import { TransactionCaptureState } from '../state/transaction-capture.state';
import {
  LoadTransactions,
  SelectTransaction,
} from '../state/transaction-page.actions';
import { ToggleDock } from '../state/transaction-capture.actions';
import { TransactionToolbar } from './toolbar/transaction-toolbar';
import { TransactionList } from './transaction-list/transaction-list';
import { TransactionDetailEditor } from './detail-editor/transaction-detail-editor';
import { TransactionsDock } from './capture-dock/transactions-dock';
import { RecurrenceListComponent } from '@/accounts/recurrences/recurrence-list.component';
import { ResetRecurrenceList } from '@/accounts/recurrences/recurrence-list.state';

@Component({
  selector: 'tbf-transactions-page',
  templateUrl: './transactions-page.html',
  styleUrl: './transactions-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonModule,
    SplitterModule,
    TransactionToolbar,
    TransactionList,
    TransactionDetailEditor,
    TransactionsDock,
    RecurrenceListComponent,
  ],
})
export class TransactionsPage {
  private store = inject(Store);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);

  protected accountId = signal<string>('');
  protected listEnabled = signal(false);
  protected showTemplates = signal(false);
  protected selectedRecurrenceId = signal<string | null>(null);
  protected recurrenceSection = signal<'detail' | 'history' | 'revisions'>(
    'detail',
  );

  protected loading = select(TransactionPageState.loading);
  protected selectedId = select(TransactionPageState.selectedId);
  protected dockOpen = select(TransactionCaptureState.dockOpen);
  protected draftCount = select(TransactionCaptureState.draftCount);
  private selectedTransactionQuery: string | null = null;

  constructor() {
    const accountRoute = this.route.pathFromRoot.find((route) =>
      route.snapshot.paramMap.has('accountId'),
    );
    const accountParams = accountRoute?.paramMap ?? this.route.paramMap;
    combineLatest([accountParams, this.route.paramMap])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(([accountRouteParams, params]) => {
        const id = accountRouteParams.get('accountId') ?? '';
        this.selectedRecurrenceId.set(params.get('recurrenceId'));
        const segments = this.route.snapshot.url.map((segment) => segment.path);
        this.recurrenceSection.set(
          segments.includes('history')
            ? 'history'
            : segments.includes('revisions')
              ? 'revisions'
              : 'detail',
        );
        if (id !== this.accountId()) {
          this.accountId.set(id);
          this.store.dispatch(new ResetRecurrenceList());
        }
      });
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        startWith(null),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => {
        const params = this.route.snapshot.queryParamMap;
        const transactionId = params.get('transactionId');
        const accountId =
          (accountRoute ?? this.route).snapshot.paramMap.get('accountId') ?? '';
        const selection =
          transactionId && accountId ? `${accountId}/${transactionId}` : null;
        if (
          transactionId &&
          selection &&
          selection !== this.selectedTransactionQuery
        ) {
          this.selectedTransactionQuery = selection;
          if (accountId) {
            this.store.dispatch(
              new LoadTransactions({
                accountId,
                transactionId,
                parentTransactionId: 'null',
                monthFrom: null,
                monthTo: null,
                categoryIds: null,
                q: null,
                status: null,
                page: 1,
              }),
            );
          }
        } else if (!transactionId && this.selectedTransactionQuery) {
          this.selectedTransactionQuery = null;
          if (accountId)
            this.store.dispatch(
              new LoadTransactions({ accountId, transactionId: null, page: 1 }),
            );
        }
        const inDetailRoute = this.selectedRecurrenceId() !== null;
        this.showTemplates.set(
          params.get('view') === 'templates' || inDetailRoute,
        );
        if (inDetailRoute && params.get('view') !== 'templates')
          void this.router.navigate([], {
            relativeTo: this.route,
            queryParams: { view: 'templates' },
            queryParamsHandling: 'merge',
            replaceUrl: true,
          });
      });
    this.route.parent?.parent?.data
      .pipe(
        map((data) => data['recurrenceEntryEnsure']),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((value: unknown) => {
        const enabled =
          typeof value === 'object' &&
          value !== null &&
          'listEnabled' in value &&
          value.listEnabled === true;
        this.listEnabled.set(enabled);
        if (!enabled && this.showTemplates())
          void this.router.navigate([], {
            relativeTo: this.route,
            queryParams: { view: null },
            queryParamsHandling: 'merge',
            replaceUrl: true,
          });
      });
  }

  protected navigateView(view: 'transactions' | 'templates'): void {
    if (view === 'templates' && !this.listEnabled()) return;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { view: view === 'templates' ? 'templates' : null },
      queryParamsHandling: 'merge',
    });
  }

  protected toggleDock(): void {
    this.store.dispatch(new ToggleDock());
  }

  protected onTransactionSelected(id: string | null): void {
    this.store.dispatch(new SelectTransaction(id));
  }
}
