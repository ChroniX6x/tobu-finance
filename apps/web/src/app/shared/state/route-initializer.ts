import { inject } from '@angular/core';
import { Store } from '@ngxs/store';
import { ActivatedRouteSnapshot, ResolveFn } from '@angular/router';
import { defaultIfEmpty, map } from 'rxjs';

export function createStateRouteInitializer(
  actionFactory: (route: ActivatedRouteSnapshot) => object,
): ResolveFn<boolean> {
  return (route) => {
    const store = inject(Store);
    return store.dispatch(actionFactory(route)).pipe(
      map(() => true),
      // NGXS completes a canceled dispatch without emitting a value.
      // Give Angular a result so a superseded load cannot cancel navigation.
      defaultIfEmpty(false),
    );
  };
}
