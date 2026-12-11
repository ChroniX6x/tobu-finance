import { HttpErrorResponse } from '@angular/common/http';
import {
  type OnInit,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Checkbox } from 'primeng/checkbox';
import { RadioButton } from 'primeng/radiobutton';
import { ButtonModule } from 'primeng/button';
import { Dialog } from 'primeng/dialog';
import { Message } from 'primeng/message';
import type {
  RecurrenceDiscardPreviewSchema,
  RecurrenceDiscardSchema,
} from '@tobu/contracts/recurrences';
import { RecurrenceDetailService } from './recurrence-detail.service';

type Request = ReturnType<typeof RecurrenceDiscardSchema.parse>;

@Component({
  selector: 'tbf-recurrence-discard',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './recurrence-discard.component.html',
  imports: [ButtonModule, Checkbox, Dialog, FormsModule, Message, RadioButton],
})
export class RecurrenceDiscardComponent implements OnInit {
  readonly accountId = input.required<string>();
  readonly recurrenceId = input.required<string>();
  readonly revisionId = input.required<string>();
  readonly cancelled = output<void>();
  readonly discarded = output<string>();
  private readonly service = inject(RecurrenceDetailService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly dialogHeading =
    viewChild<ElementRef<HTMLHeadingElement>>('dialogHeading');
  protected readonly preview = signal<ReturnType<
    typeof RecurrenceDiscardPreviewSchema.parse
  > | null>(null);
  protected readonly choice = signal<Request['currentChoice']>(undefined);
  protected readonly confirmedPending = signal(false);
  protected readonly busy = signal(false);
  protected readonly message = signal('');
  protected readonly unresolved = signal<Request | null>(null);

  ngOnInit(): void {
    this.load();
  }

  protected cancel(): void {
    if (this.busy()) return;
    this.cancelled.emit();
  }

  protected readonly dialogKeydown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    this.cancel();
  };

  protected load(message = ''): void {
    this.dialogHeading()?.nativeElement.focus();
    this.busy.set(true);
    this.message.set(message);
    this.preview.set(null);
    this.choice.set(undefined);
    this.confirmedPending.set(false);
    this.service
      .previewDiscard(this.accountId(), this.recurrenceId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (preview) => {
          this.busy.set(false);
          if (
            preview.recurrenceId !== this.recurrenceId() ||
            preview.discardedRevisionId !== this.revisionId()
          ) {
            this.message.set(
              'Die gewählte Version ist nicht mehr aktuell. Öffne die Versionshistorie erneut.',
            );
            return;
          }
          this.preview.set(preview);
        },
        error: () => {
          this.busy.set(false);
          this.message.set('Die Vorschau konnte nicht geladen werden.');
        },
      });
  }

  protected confirm(): void {
    const preview = this.preview();
    const currentChoice = this.choice();
    if (
      !preview?.canDiscard ||
      this.busy() ||
      this.unresolved() ||
      (preview.generatedPendingCount > 0 && !this.confirmedPending()) ||
      (preview.requiresCurrentChoice && !currentChoice)
    )
      return;
    this.submit({
      expectedVersion: preview.expectedVersion,
      proof: preview.proof,
      commandId: crypto.randomUUID(),
      confirmPendingRemoval: this.confirmedPending(),
      ...(currentChoice ? { currentChoice } : {}),
    });
  }

  protected verify(): void {
    const request = this.unresolved();
    if (request && !this.busy()) this.submit(request);
  }

  private submit(request: Request): void {
    this.dialogHeading()?.nativeElement.focus();
    this.busy.set(true);
    this.message.set('');
    this.service
      .discardRevision(this.accountId(), this.recurrenceId(), request)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ recurrence }) => {
          this.discarded.emit(recurrence.currentRevision.id);
        },
        error: (error: unknown) => {
          this.busy.set(false);
          if (error instanceof HttpErrorResponse && error.status === 409) {
            this.unresolved.set(null);
            this.load(
              'Der Stand hat sich geändert. Bitte prüfe die neue Vorschau.',
            );
          } else if (
            !(error instanceof HttpErrorResponse) ||
            error.status === 0 ||
            error.status >= 500
          ) {
            this.unresolved.set(request);
            this.message.set('Das Ergebnis ist noch unklar.');
          } else {
            this.unresolved.set(null);
            this.message.set('Die Version konnte nicht verworfen werden.');
          }
        },
      });
  }
}
