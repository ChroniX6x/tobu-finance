import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'tbf-recurrence-interval',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
  template: `
    <label [for]="controlId() + '-preset'">Wiederholungsintervall *</label>
    <select
      [id]="controlId() + '-preset'"
      [ngModel]="selection()"
      [ngModelOptions]="{ standalone: true }"
      (ngModelChange)="choose($event)"
    >
      @for (preset of presets; track preset.value) {
        <option [value]="preset.value">{{ preset.label }}</option>
      }
      <option value="custom">Benutzerdefiniert</option>
    </select>
    @if (selection() === 'custom') {
      <label [for]="controlId()">Alle X Monate *</label>
      <input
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
    select,
    input {
      min-width: 0;
      min-height: 2.7rem;
      padding: 0.5rem 0.65rem;
      border: 1px solid var(--p-form-field-border-color);
      border-radius: var(--p-form-field-border-radius);
      color: var(--p-form-field-color);
      background: var(--p-form-field-background);
      font: inherit;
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
