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
import type {
  RecurrenceDiscardPreviewSchema,
  RecurrenceDiscardSchema,
} from '@tobu/contracts/recurrence-mvp';
import { RecurrenceDetailService } from './recurrence-detail.service';

type Request = ReturnType<typeof RecurrenceDiscardSchema.parse>;

@Component({
  selector: 'tbf-recurrence-discard',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './recurrence-discard.component.html',
  styles: `
    dialog {
      position: fixed;
      inset: 0;
      margin: auto;
      box-sizing: border-box;
      inline-size: min(32rem, calc(100vw - 2rem));
      block-size: fit-content;
      max-block-size: calc(100dvh - 2rem);
      overflow: auto;
      padding: 1.25rem;
      border: 1px solid var(--surface-border);
      border-radius: 0.75rem;
      background: var(--surface-card);
      color: var(--text-color);
      line-height: 1.45;
      overflow-wrap: anywhere;
    }

    dialog::backdrop {
      background: rgb(0 0 0 / 40%);
    }
    h3 {
      margin: 0;
      font-weight: 600;
    }
    ul {
      list-style: disc;
      padding-inline-start: 1.15rem;
    }
    label {
      display: block;
      margin-block: 0.45rem;
    }
    button {
      margin: 0.5rem 0.5rem 0 0;
      min-block-size: 2.5rem;
      padding: 0.4rem 0.75rem;
      border: 1px solid var(--surface-border);
      border-radius: 0.375rem;
      color: var(--text-color);
    }
    button:disabled {
      opacity: 0.65;
    }
  `,
})
export class RecurrenceDiscardComponent implements AfterViewInit {
  readonly accountId = input.required<string>();
  readonly recurrenceId = input.required<string>();
  readonly revisionId = input.required<string>();
  readonly cancelled = output<void>();
  readonly discarded = output<string>();
  private readonly service = inject(RecurrenceDetailService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialog =
    viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  protected readonly preview = signal<ReturnType<
    typeof RecurrenceDiscardPreviewSchema.parse
  > | null>(null);
  protected readonly choice = signal<Request['currentChoice']>(undefined);
  protected readonly confirmedPending = signal(false);
  protected readonly busy = signal(false);
  protected readonly message = signal('');
  protected readonly unresolved = signal<Request | null>(null);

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

  protected load(message = ''): void {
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
    this.busy.set(true);
    this.message.set('');
    this.service
      .discardRevision(this.accountId(), this.recurrenceId(), request)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ recurrence }) => {
          this.dialog().nativeElement.close();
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
