import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import {
  RouterOutlet,
  ActivatedRoute,
  Router,
  NavigationEnd,
} from '@angular/router';
import { filter, map, startWith } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TabsModule } from 'primeng/tabs';
import { Store } from '@ngxs/store';
import { LoadAccountOverview } from '../state/account-overview.actions';
import {
  AccountEntryEnsureResult,
  AccountEntryEnsureService,
} from '../recurrences/account-entry-ensure.service';
import { LoadTransactions } from '@/transactions/state/transaction-page.actions';
import { TransactionPageState } from '@/transactions/state/transaction-page.state';
import { LoadMonthView } from '../month-view/month-view.actions';
import { ReloadPlanning } from '../account-management/planning/state/planning.actions';

@Component({
  selector: 'tbf-account-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, TabsModule],
  templateUrl: './account-shell.html',
  styleUrls: ['./account-shell.scss'],
})
export class AccountShell {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly store = inject(Store);
  private readonly entryEnsure = inject(AccountEntryEnsureService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly accountId = signal<string>('');
  protected readonly activeTab = signal<string>('overview');
  protected readonly ensureState =
    signal<AccountEntryEnsureResult['state']>('disabled');
  protected readonly retryingEnsure = signal(false);

  constructor() {
    this.route.data
      .pipe(
        map(
          (data) =>
            data['recurrenceEntryEnsure'] as
              | AccountEntryEnsureResult
              | undefined,
        ),
        filter((result): result is AccountEntryEnsureResult => !!result),
        takeUntilDestroyed(),
      )
      .subscribe((result) => {
        this.ensureState.set(result.state);
        if (result.accountId !== this.accountId()) {
          this.accountId.set(result.accountId);
          this.store.dispatch(new LoadAccountOverview(result.accountId));
        }
      });

    let previousPath = '';
    this.router.events
      .pipe(
        filter((e) => e instanceof NavigationEnd),
        startWith(null),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        const url = this.router.url;
        const path = url.split('?')[0] ?? '';
        const accountId = this.accountId();
        const overviewPath = `/accounts/${accountId}`;
        if (
          accountId &&
          path === overviewPath &&
          previousPath.startsWith(overviewPath + '/')
        ) {
          this.store.dispatch(new LoadAccountOverview(accountId));
        }
        previousPath = path;
        const section = path.split('/')[3];
        if (section === 'transactions' || section === 'recurrences')
          this.activeTab.set('transactions');
        else if (section === 'month') this.activeTab.set('month');
        else if (section === 'planning') this.activeTab.set('planning');
        else if (section === 'manage') this.activeTab.set('manage');
        else this.activeTab.set('overview');
      });
  }

  protected retryCurrentEnsure(): void {
    const accountId = this.accountId();
    if (!accountId || this.retryingEnsure()) return;
    this.retryingEnsure.set(true);
    this.entryEnsure
      .run(accountId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((result) => {
        this.retryingEnsure.set(false);
        if (this.accountId() !== accountId) return;
        this.ensureState.set(result.state);
        if (result.state === 'complete' || result.state === 'partial')
          this.refreshActiveReadModel(accountId);
      });
  }

  private refreshActiveReadModel(accountId: string): void {
    this.store.dispatch(new LoadAccountOverview(accountId));
    const url = this.router.url;
    if (url.includes('/transactions')) {
      const filters = this.store.selectSnapshot(TransactionPageState.filters);
      this.store.dispatch(new LoadTransactions({ ...filters, accountId }));
    } else if (url.includes('/month')) {
      this.store.dispatch(
        new LoadMonthView(
          accountId,
          this.route.snapshot.queryParamMap.get('month') ?? undefined,
        ),
      );
    } else if (url.includes('/planning')) {
      this.store.dispatch(new ReloadPlanning());
    }
  }

  protected navigateTab(value: string | number | undefined): void {
    if (value == null) return;
    const accId = this.accountId();
    if (value === 'transactions')
      this.router.navigate(['/accounts', accId, 'transactions']);
    else if (value === 'month')
      this.router.navigate(['/accounts', accId, 'month']);
    else if (value === 'planning')
      this.router.navigate(['/accounts', accId, 'planning']);
    else this.router.navigate(['/accounts', accId]);
  }

  protected navigateToManage(): void {
    this.router.navigate([
      '/accounts',
      this.accountId(),
      'manage',
      'master-data',
    ]);
  }
}
