import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { InputText } from 'primeng/inputtext';
import { Select } from 'primeng/select';

@Component({
  selector: 'tbf-recurrence-interval',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, InputText, Select],
  template: `
    <label [id]="controlId() + '-label'" [for]="controlId() + '-preset'"
      >Wiederholungsintervall *</label
    >
    <p-select
      [inputId]="controlId() + '-preset'"
      [ariaLabelledBy]="controlId() + '-label'"
      [options]="options"
      [ngModel]="selection()"
      [ngModelOptions]="{ standalone: true }"
      (ngModelChange)="choose($event)"
      fluid
    />
    @if (selection() === 'custom') {
      <label [for]="controlId()">Alle X Monate *</label>
      <input
        pInputText
        [id]="controlId()"
        type="number"
        min="1"
        max="600"
        step="1"
        required
        [value]="interval() || ''"
        [attr.aria-invalid]="invalid() ? 'true' : null"
        [attr.aria-describedby]="invalid() ? controlId() + '-error' : null"
        (input)="changeCustom($event)"
      />
      @if (invalid()) {
        <small [id]="controlId() + '-error'"
          >Gib eine ganze Zahl zwischen 1 und 600 ein.</small
        >
      }
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 0.4rem;
      min-width: 0;
    }
    label {
      font-size: 0.9rem;
      font-weight: 550;
    }
  `,
})
export class RecurrenceIntervalComponent {
  readonly controlId = input.required<string>();
  readonly interval = input.required<number>();
  readonly intervalChange = output<number>();
  private readonly custom = signal(false);
  protected readonly presets = [
    { value: 1, label: 'Monatlich' },
    { value: 2, label: 'Alle 2 Monate' },
    { value: 3, label: 'Alle 3 Monate' },
    { value: 6, label: 'Alle 6 Monate' },
    { value: 12, label: 'Jährlich' },
  ];
  protected readonly options = [
    ...this.presets.map(({ value, label }) => ({
      value: String(value),
      label,
    })),
    { value: 'custom', label: 'Benutzerdefiniert' },
  ];
  protected readonly selection = computed(() =>
    this.custom() ||
    !this.presets.some(({ value }) => value === this.interval())
      ? 'custom'
      : String(this.interval()),
  );
  protected readonly invalid = computed(() => {
    const interval = this.interval();
    return !Number.isInteger(interval) || interval < 1 || interval > 600;
  });

  protected choose(value: string) {
    this.custom.set(value === 'custom');
    if (value !== 'custom') this.intervalChange.emit(Number(value));
  }

  protected changeCustom(event: Event) {
    const value = (event.target as HTMLInputElement).valueAsNumber;
    this.intervalChange.emit(Number.isNaN(value) ? 0 : value);
  }
}
