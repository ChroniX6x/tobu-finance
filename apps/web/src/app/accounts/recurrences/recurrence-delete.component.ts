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
import { ButtonModule } from 'primeng/button';
import { Dialog } from 'primeng/dialog';
import { InputText } from 'primeng/inputtext';
import { Message } from 'primeng/message';
import type { RecurrenceDeletePreviewSchema } from '@tobu/contracts/recurrences';
import { RecurrenceDetailService } from './recurrence-detail.service';

@Component({
  selector: 'tbf-recurrence-delete',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './recurrence-delete.component.html',
  imports: [ButtonModule, Dialog, InputText, Message],
})
export class RecurrenceDeleteComponent implements OnInit {
  readonly accountId = input.required<string>();
  readonly recurrenceId = input.required<string>();
  readonly cancelled = output<void>();
  readonly deleted = output<void>();
  readonly deactivate = output<void>();

  private readonly service = inject(RecurrenceDetailService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly dialogHeading =
    viewChild<ElementRef<HTMLHeadingElement>>('dialogHeading');
  protected readonly preview = signal<ReturnType<
    typeof RecurrenceDeletePreviewSchema.parse
  > | null>(null);
  protected readonly busy = signal(false);
  protected readonly title = signal('');
  protected readonly error = signal('');
  protected readonly pendingProof = signal('');

  ngOnInit(): void {
    this.load();
  }

  protected cancel(): void {
    if (this.busy()) return;
    this.cancelled.emit();
  }

  protected offerDeactivation(): void {
    this.deactivate.emit();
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
    this.preview.set(null);
    this.title.set('');
    this.error.set(message);
    this.service
      .previewDelete(this.accountId(), this.recurrenceId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          if (result.state === 'ready') this.preview.set(result);
          this.busy.set(false);
        },
        error: () => {
          this.error.set('Die Löschvorschau konnte nicht geladen werden.');
          this.busy.set(false);
        },
      });
  }

  protected confirm(): void {
    const preview = this.preview();
    if (
      this.busy() ||
      this.pendingProof() ||
      !preview?.canDelete ||
      this.title() !== preview.title
    )
      return;
    this.dialogHeading()?.nativeElement.focus();
    this.busy.set(true);
    this.error.set('');
    this.service
      .deleteRecurrence(this.accountId(), this.recurrenceId(), {
        expectedVersion: preview.expectedVersion,
        confirmedTitle: this.title(),
        confirm: true,
        proof: preview.proof,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.complete(),
        error: (error: unknown) => {
          if (error instanceof HttpErrorResponse && error.status === 409) {
            this.load(
              'Der Stand hat sich geändert. Bitte prüfe die neue Vorschau.',
            );
          } else if (
            error instanceof HttpErrorResponse &&
            (error.status === 0 || error.status === 404 || error.status >= 500)
          ) {
            this.pendingProof.set(preview.proof);
            this.verify();
          } else {
            this.busy.set(false);
            this.error.set('Die Vorlage konnte nicht gelöscht werden.');
          }
        },
      });
  }

  protected verify(): void {
    this.dialogHeading()?.nativeElement.focus();
    this.busy.set(true);
    this.error.set('');
    this.service
      .previewDelete(this.accountId(), this.recurrenceId(), this.pendingProof())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          if (result.state === 'deleted') {
            this.complete();
          } else {
            this.busy.set(false);
            this.error.set('Die Löschung ist noch nicht bestätigt.');
          }
        },
        error: () => {
          this.busy.set(false);
          this.error.set('Das Ergebnis konnte nicht geprüft werden.');
        },
      });
  }

  protected reloadAfterVerification(): void {
    this.pendingProof.set('');
    this.load();
  }

  private complete(): void {
    this.deleted.emit();
  }
}
