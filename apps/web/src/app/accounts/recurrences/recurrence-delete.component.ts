import { HttpErrorResponse } from '@angular/common/http';
import {
  type AfterViewInit,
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
import type { RecurrenceDeletePreviewSchema } from '@tobu/contracts/recurrence-mvp';
import { RecurrenceDetailService } from './recurrence-detail.service';

@Component({
  selector: 'tbf-recurrence-delete',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './recurrence-delete.component.html',
  styles: `
    dialog {
      position: fixed;
      inset: 0;
      margin: auto;
      box-sizing: border-box;
      inline-size: min(30rem, calc(100vw - 2rem));
      block-size: fit-content;
      max-block-size: calc(100dvh - 2rem);
      padding: 1.25rem;
      border: 1px solid var(--surface-border);
      border-radius: 0.75rem;
      background: var(--surface-card);
      color: var(--text-color);
      overflow-wrap: anywhere;
      overflow: auto;
      line-height: 1.45;
    }

    dialog::backdrop {
      background: rgb(0 0 0 / 40%);
    }

    h3 {
      margin-block: 0 0.75rem;
      font-weight: 600;
    }

    ul {
      margin-block: 0.65rem;
      padding-inline-start: 1.15rem;
      list-style: disc;
    }

    form {
      display: grid;
      gap: 0.5rem;
      margin-block: 1rem;
    }

    input,
    button {
      min-block-size: 2.5rem;
      border: 1px solid var(--surface-border);
      border-radius: 0.375rem;
      padding: 0.4rem 0.7rem;
      background: var(--surface-card);
      color: var(--text-color);
      font: inherit;
    }

    button[type='submit']:enabled {
      background: var(--red-700, #b91c1c);
      color: white;
    }

    button:disabled {
      opacity: 0.65;
    }
  `,
})
export class RecurrenceDeleteComponent implements AfterViewInit {
  readonly accountId = input.required<string>();
  readonly recurrenceId = input.required<string>();
  readonly cancelled = output<void>();
  readonly deleted = output<void>();
  readonly deactivate = output<void>();

  private readonly service = inject(RecurrenceDetailService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialog =
    viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  protected readonly preview = signal<ReturnType<
    typeof RecurrenceDeletePreviewSchema.parse
  > | null>(null);
  protected readonly busy = signal(false);
  protected readonly title = signal('');
  protected readonly error = signal('');
  protected readonly pendingProof = signal('');

  ngAfterViewInit(): void {
    this.dialog().nativeElement.showModal();
    this.load();
  }

  protected cancel(event?: Event): void {
    event?.preventDefault();
    if (this.busy()) return;
    this.dialog().nativeElement.close();
    this.cancelled.emit();
  }

  protected offerDeactivation(): void {
    this.dialog().nativeElement.close();
    this.deactivate.emit();
  }

  protected load(message = ''): void {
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
    this.dialog().nativeElement.close();
    this.deleted.emit();
  }
}
