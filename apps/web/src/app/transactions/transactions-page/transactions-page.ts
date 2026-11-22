import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { select, Store } from '@ngxs/store';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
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

  protected loading = select(TransactionPageState.loading);
  protected selectedId = select(TransactionPageState.selectedId);
  protected dockOpen = select(TransactionCaptureState.dockOpen);
  protected draftCount = select(TransactionCaptureState.draftCount);

  constructor() {
    this.route.paramMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        const id = params.get('accountId') ?? '';
        if (id !== this.accountId()) {
          this.accountId.set(id);
          this.store.dispatch(new ResetRecurrenceList());
        }
      });
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) =>
        this.showTemplates.set(params.get('view') === 'templates'),
      );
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
