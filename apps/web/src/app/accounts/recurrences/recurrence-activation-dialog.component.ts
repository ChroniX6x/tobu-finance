import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ConfirmEventType, ConfirmationService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { ConfirmDialog } from 'primeng/confirmdialog';
import { Dialog } from 'primeng/dialog';
import { RadioButton } from 'primeng/radiobutton';
import { RecurrenceLifecycleService } from './recurrence-lifecycle.service';

type Choice = 'create' | 'skip';
type Activation = {
  accountId: string;
  recurrenceId: string;
  expectedVersion: number;
  trigger: HTMLElement | null;
  scope: string;
  commandId: string;
};

@Component({
  selector: 'tbf-recurrence-activation-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, ConfirmDialog, Dialog, FormsModule, RadioButton],
  providers: [ConfirmationService],
  template: `
    @if (phase() === 'confirm') {
      <p-confirmdialog
        [visible]="true"
        header="Vorlage aktivieren?"
        message="Vergangene Monate werden nicht nachgeholt."
        acceptLabel="Aktivieren"
        rejectLabel="Abbrechen"
        appendTo="body"
        defaultFocus="reject"
        [draggable]="false"
        (onHide)="finishConfirmation($event)"
      />
    }
    <p-dialog
      header="Buchung für den aktuellen Monat"
      appendTo="body"
      [modal]="true"
      [visible]="phase() === 'choice' || phase() === 'choice-request'"
      [closable]="phase() === 'choice'"
      closeAriaLabel="Monatswahl schließen"
      [closeOnEscape]="false"
      [pt]="{ root: { onKeydown: choiceKeydown } }"
      [draggable]="false"
      [resizable]="false"
      [style]="{ width: 'min(28rem, calc(100vw - 2rem))' }"
      (visibleChange)="!$event && cancelChoice()"
      (onHide)="restoreChoiceFocus()"
    >
      <fieldset class="border-0 p-0 m-0">
        <legend class="mb-3">Die Vorlage ist im aktuellen Monat fällig.</legend>
        <div class="flex align-items-center gap-2 mb-3">
          <p-radiobutton
            [inputId]="idPrefix() + '-create'"
            [name]="idPrefix()"
            value="create"
            [(ngModel)]="choice"
            [disabled]="phase() === 'choice-request'"
          />
          <label [for]="idPrefix() + '-create'"
            >Buchung für diesen Monat erzeugen</label
          >
        </div>
        <div class="flex align-items-center gap-2">
          <p-radiobutton
            [inputId]="idPrefix() + '-skip'"
            [name]="idPrefix()"
            value="skip"
            [(ngModel)]="choice"
            [disabled]="phase() === 'choice-request'"
          />
          <label [for]="idPrefix() + '-skip'">Diesen Monat aussetzen</label>
        </div>
      </fieldset>
      <ng-template #footer>
        <button
          pButton
          type="button"
          severity="secondary"
          [outlined]="true"
          [disabled]="phase() === 'choice-request'"
          (click)="cancelChoice()"
        >
          Abbrechen
        </button>
        <button
          pButton
          type="button"
          [disabled]="!choice() || phase() === 'choice-request'"
          (click)="confirmChoice()"
        >
          Vorlage aktivieren
        </button>
      </ng-template>
    </p-dialog>
  `,
})
export class RecurrenceActivationDialogComponent {
  readonly scope = input.required<string>();
  readonly idPrefix = input.required<string>();
  readonly activated = output<void>();
  readonly failed = output<{ stale: boolean }>();

  private readonly lifecycle = inject(RecurrenceLifecycleService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly target = signal<Activation | null>(null);
  protected readonly phase = signal<
    'confirm' | 'request' | 'choice' | 'choice-request' | null
  >(null);
  protected readonly choice = signal<Choice | null>(null);
  private choiceTrigger: HTMLElement | null = null;
  readonly busyId = computed(() =>
    this.phase() !== 'confirm' ? (this.target()?.recurrenceId ?? null) : null,
  );

  constructor() {
    effect(() => {
      const target = this.target();
      if (target && target.scope !== this.scope()) {
        this.choiceTrigger = null;
        this.reset();
      }
    });
  }

  open(target: Omit<Activation, 'scope' | 'commandId'>): void {
    if (this.target()) return;
    const operation = {
      ...target,
      scope: this.scope(),
      commandId: crypto.randomUUID(),
    };
    this.target.set(operation);
    this.phase.set('confirm');
  }

  protected finishConfirmation(result: ConfirmEventType): void {
    const operation = this.target();
    if (!operation || this.phase() !== 'confirm' || !this.isCurrent(operation))
      return;
    if (result === ConfirmEventType.ACCEPT) this.submit(operation);
    else this.reset();
    operation.trigger?.focus();
  }

  protected confirmChoice(): void {
    const target = this.target();
    const choice = this.choice();
    if (target && choice && this.phase() === 'choice')
      this.submit(target, choice);
  }

  protected cancelChoice(): void {
    if (this.phase() === 'choice') this.reset();
  }

  protected readonly choiceKeydown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    this.cancelChoice();
  };

  protected restoreChoiceFocus(): void {
    if (this.choiceTrigger?.isConnected) this.choiceTrigger.focus();
    this.choiceTrigger = null;
  }

  private isCurrent(operation: Activation): boolean {
    return this.target() === operation && operation.scope === this.scope();
  }

  private reset(): void {
    this.target.set(null);
    this.phase.set(null);
    this.choice.set(null);
  }

  private submit(operation: Activation, choice?: Choice): void {
    if (!this.isCurrent(operation)) return;
    this.phase.set(choice ? 'choice-request' : 'request');
    const { accountId, recurrenceId, commandId, expectedVersion } = operation;
    this.lifecycle
      .change(accountId, recurrenceId, true, {
        expectedVersion,
        commandId,
        ...(choice ? { currentChoice: choice } : {}),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          if (!this.isCurrent(operation)) return;
          this.reset();
          this.activated.emit();
          if (!choice) this.restoreInitialFocus(operation);
        },
        error: (error: unknown) => {
          if (!this.isCurrent(operation)) return;
          const code = (error as { error?: { code?: string } }).error?.code;
          if (!choice && code === 'CURRENT_CHOICE_REQUIRED') {
            this.choiceTrigger = operation.trigger;
            this.phase.set('choice');
            return;
          }
          this.reset();
          this.failed.emit({ stale: code === 'VERSION_STALE' });
          if (!choice) this.restoreInitialFocus(operation);
        },
      });
  }

  private restoreInitialFocus(operation: Activation): void {
    afterNextRender(
      () => {
        if (operation.scope === this.scope() && operation.trigger?.isConnected)
          operation.trigger.focus();
      },
      { injector: this.injector },
    );
  }
}
