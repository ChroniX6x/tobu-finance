import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideStore, Store } from '@ngxs/store';
import { firstValueFrom, of } from 'rxjs';
import { API_BASE_URL } from '@/core/api-base-url.token';
import { AccountState } from '@/shared/state/account.state';
import { CategoriesState } from '@/shared/state/categories.state';
import type { TransactionModel } from '../../domain/transaction.model';
import { TransactionsApiService } from '../../domain/transactions-api.service';
import {
  LoadTransactions,
  SelectTransaction,
} from '../../state/transaction-page.actions';
import { TransactionPageState } from '../../state/transaction-page.state';
import { TransactionDetailEditor } from './transaction-detail-editor';

describe(TransactionDetailEditor.name, () => {
  it('keeps the working booking status when a list response repeats the same transaction', async () => {
    const api = jasmine.createSpyObj<TransactionsApiService>(
      'TransactionsApiService',
      ['getTransactions'],
    );
    TestBed.configureTestingModule({
      imports: [TransactionDetailEditor],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideStore([TransactionPageState, AccountState, CategoriesState]),
        { provide: API_BASE_URL, useValue: '' },
        { provide: TransactionsApiService, useValue: api },
      ],
    }).overrideTemplate(
      TransactionDetailEditor,
      '<input [formField]="txForm.status" />',
    );

    const booking: TransactionModel = {
      _id: 'a'.repeat(24),
      accountId: 'b'.repeat(24),
      type: 'expense',
      title: 'Miete',
      amountMinor: 80000,
      notes: null,
      categoryId: null,
      isFromSharedAccount: true,
      paidByMemberId: null,
      bookDate: null,
      month: '2026-11-01T00:00:00.000Z',
      status: 'pending',
      parentTransactionId: null,
    };
    const store = TestBed.inject(Store);
    const receive = (transaction: TransactionModel) => {
      api.getTransactions.and.returnValue(
        of({ items: [transaction], total: 1, page: 1, pageSize: 50 }),
      );
      return firstValueFrom(
        store.dispatch(
          new LoadTransactions({ accountId: transaction.accountId }),
        ),
      );
    };
    await receive(booking);
    await firstValueFrom(store.dispatch(new SelectTransaction(booking._id)));

    const fixture = TestBed.createComponent(TransactionDetailEditor);
    fixture.componentRef.setInput('accountId', booking.accountId);
    fixture.detectChanges();
    const status = (fixture.nativeElement as HTMLElement).querySelector(
      'input',
    )!;
    expect(status.value).toBe('pending');
    status.value = 'booked';
    status.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    await receive({ ...booking });
    fixture.detectChanges();
    expect(status.value).toBe('booked');

    await receive({ ...booking, amountMinor: 85000 });
    fixture.detectChanges();
    expect(status.value).toBe('pending');
  });
});
