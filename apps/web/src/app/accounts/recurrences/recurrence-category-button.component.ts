import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import type { AccountMasterDataResponse } from '@tobu/contracts/master-data';
import {
  CustomSplitEditorComponent,
  type SplitRow,
} from '../account-management/master-data/custom-split-editor.component';
import { MasterDataApiService } from '../account-management/master-data/services/master-data-api.service';
import { RecurrenceCreateDataService } from './recurrence-create-data.service';
import { recurrenceRequestError } from './recurrence-request-error';

@Component({
  selector: 'tbf-recurrence-category-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonModule,
    CustomSplitEditorComponent,
    DialogModule,
    FormsModule,
    InputTextModule,
    MessageModule,
    ToggleSwitchModule,
  ],
  templateUrl: './recurrence-category-button.component.html',
  styleUrl: './recurrence-category-button.component.scss',
})
export class RecurrenceCategoryButtonComponent {
  readonly accountId = input.required<string>();
  readonly members = input.required<AccountMasterDataResponse['members']>();
  readonly created = output<{
    id: string;
    master: AccountMasterDataResponse;
  }>();
  private readonly masterDataApi = inject(MasterDataApiService);
  private readonly data = inject(RecurrenceCreateDataService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly categoryDialog = signal(false);
  protected readonly categoryName = signal('');
  protected readonly categorySaving = signal(false);
  protected readonly categoryError = signal<string | null>(null);
  protected readonly customSplit = signal(false);
  protected readonly splitRows = signal<SplitRow[]>([]);
  protected readonly createdId = signal<string | null>(null);
  protected readonly categorySplitValid = computed(
    () =>
      !this.customSplit() ||
      this.splitRows().reduce((sum, row) => sum + row.split, 0) === 100,
  );

  protected openCategory() {
    this.categoryName.set('');
    this.categoryError.set(null);
    this.customSplit.set(false);
    this.splitRows.set([]);
    this.createdId.set(null);
    this.categoryDialog.set(true);
  }

  protected toggleSplit(enabled: boolean) {
    this.customSplit.set(enabled);
    this.splitRows.set(
      enabled
        ? this.members().map((member) => ({
            memberId: member.memberId,
            name: member.name ?? 'Unbenanntes Mitglied',
            split: 0,
          }))
        : [],
    );
  }

  protected async createCategory() {
    const name = this.categoryName().trim();
    if (
      this.categorySaving() ||
      name.length < 2 ||
      name.length > 64 ||
      !this.categorySplitValid()
    )
      return;
    const accountId = this.accountId();
    this.categorySaving.set(true);
    this.categoryError.set(null);
    try {
      let id = this.createdId();
      if (!id) {
        const response = await firstValueFrom(
          this.masterDataApi.createCategory(accountId, {
            name,
            customSplit: this.customSplit()
              ? this.splitRows().map(({ memberId, split }) => ({
                  memberId,
                  split,
                }))
              : [],
          }),
        );
        if (this.destroyRef.destroyed) return;
        if (
          typeof response !== 'object' ||
          response === null ||
          !('_id' in response) ||
          typeof response._id !== 'string'
        )
          throw new Error('CATEGORY_RESPONSE_INVALID');
        id = response._id;
        this.createdId.set(id);
      }
      const master = await firstValueFrom(this.data.load(accountId));
      if (this.destroyRef.destroyed) return;
      this.created.emit({ id, master });
      this.categoryDialog.set(false);
    } catch (error) {
      if (!this.destroyRef.destroyed)
        this.categoryError.set(
          recurrenceRequestError(
            error,
            'Kategorie konnte nicht geladen oder angelegt werden. Deine Vorlageneingaben bleiben erhalten.',
          ),
        );
    } finally {
      if (!this.destroyRef.destroyed) this.categorySaving.set(false);
    }
  }

  protected cancelCategory() {
    if (!this.categorySaving()) this.categoryDialog.set(false);
  }
}
