import type { CanDeactivateFn } from '@angular/router';
import { RecurrenceEditComponent } from './recurrence-edit.component';

export const recurrenceEditCanDeactivate: CanDeactivateFn<
  RecurrenceEditComponent
> = (component) => component.canLeave();
