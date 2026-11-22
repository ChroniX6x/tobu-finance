import { Injectable } from '@angular/core';
import { Action, Selector, State, StateContext } from '@ngxs/store';
import { catchError, EMPTY, tap } from 'rxjs';
import {
  RecurrenceListQuerySchema,
  RecurrenceListSchema,
} from '@tobu/contracts/recurrence-mvp';
import { RecurrenceListService } from './recurrence-list.service';

type Query = ReturnType<typeof RecurrenceListQuerySchema.parse>;
type Response = ReturnType<typeof RecurrenceListSchema.parse>;
type Item = Response['items'][number];

export interface RecurrenceListStateModel {
  accountId: string;
  items: Item[];
  totalCount: number;
  previousCursor: string | null;
  nextCursor: string | null;
  loading: boolean;
  error: boolean;
}

const defaults: RecurrenceListStateModel = {
  accountId: '',
  items: [],
  totalCount: 0,
  previousCursor: null,
  nextCursor: null,
  loading: false,
  error: false,
};

export class LoadRecurrenceList {
  static readonly type = '[Recurrence List] Load';
  constructor(
    readonly accountId: string,
    readonly query: Query,
  ) {}
}

export class ResetRecurrenceList {
  static readonly type = '[Recurrence List] Reset';
}

@State<RecurrenceListStateModel>({ name: 'recurrenceList', defaults })
@Injectable()
export class RecurrenceListState {
  private latestRequest = 0;

  constructor(private readonly service: RecurrenceListService) {}

  @Selector()
  static items(state: RecurrenceListStateModel) {
    return state.items;
  }

  @Selector()
  static totalCount(state: RecurrenceListStateModel) {
    return state.totalCount;
  }

  @Selector()
  static previousCursor(state: RecurrenceListStateModel) {
    return state.previousCursor;
  }

  @Selector()
  static nextCursor(state: RecurrenceListStateModel) {
    return state.nextCursor;
  }

  @Selector()
  static loading(state: RecurrenceListStateModel) {
    return state.loading;
  }

  @Selector()
  static error(state: RecurrenceListStateModel) {
    return state.error;
  }

  @Action(LoadRecurrenceList)
  load(
    ctx: StateContext<RecurrenceListStateModel>,
    action: LoadRecurrenceList,
  ) {
    const request = ++this.latestRequest;
    const accountChanged = ctx.getState().accountId !== action.accountId;
    ctx.patchState({
      accountId: action.accountId,
      ...(accountChanged
        ? { items: [], totalCount: 0, previousCursor: null, nextCursor: null }
        : {}),
      loading: true,
      error: false,
    });
    return this.service.load(action.accountId, action.query).pipe(
      tap((response) => {
        if (request !== this.latestRequest) return;
        ctx.patchState({
          accountId: action.accountId,
          items: response.items,
          totalCount: response.totalCount,
          previousCursor: response.previousCursor,
          nextCursor: response.nextCursor,
          loading: false,
          error: false,
        });
      }),
      catchError(() => {
        if (request === this.latestRequest)
          ctx.patchState({ loading: false, error: true });
        return EMPTY;
      }),
    );
  }

  @Action(ResetRecurrenceList)
  reset(ctx: StateContext<RecurrenceListStateModel>) {
    this.latestRequest++;
    ctx.setState(defaults);
  }
}
