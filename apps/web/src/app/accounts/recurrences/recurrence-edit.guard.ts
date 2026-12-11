import type { CanDeactivateFn } from '@angular/router';
export const recurrenceFormCanDeactivate: CanDeactivateFn<{
  canLeave(): boolean;
}> = (component) => component.canLeave();
