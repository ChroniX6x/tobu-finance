import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Store } from '@ngxs/store';
import { EMPTY } from 'rxjs';
import { createStateRouteInitializer } from './route-initializer';

@Component({ template: '' })
class ResolvedPage {
  readonly initialized = inject(ActivatedRoute).snapshot.data['initialized'];
}

describe('createStateRouteInitializer', () => {
  it('activates the route when a superseded store dispatch completes empty', async () => {
    const action = { type: 'load' };
    const dispatch = jasmine.createSpy('dispatch').and.returnValue(EMPTY);
    TestBed.configureTestingModule({
      providers: [
        { provide: Store, useValue: { dispatch } },
        provideRouter([
          {
            path: 'history',
            component: ResolvedPage,
            resolve: { initialized: createStateRouteInitializer(() => action) },
          },
        ]),
      ],
    });

    const harness = await RouterTestingHarness.create();
    const page = await harness.navigateByUrl('/history', ResolvedPage);

    expect(dispatch).toHaveBeenCalledOnceWith(action);
    expect(TestBed.inject(Router).url).toBe('/history');
    expect(page.initialized).toBeFalse();
  });
});
