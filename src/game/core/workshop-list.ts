import type { WorkshopFilters } from './workshop-address';
import type { WorkshopCard, WorkshopPage, WorkshopQuery } from './workshop-api';

/**
 * The state of a workshop list that grows by endless scroll (decision 100): one request key (the
 * filters), the cards so far, and what comes next. Pure: the loader in `services` runs the calls,
 * these functions decide what an answer does to the list. A tier "All" is no tier in the request
 * (decision 107).
 */

/** The tier the list shows: the address's, else the one looked at last, else All. */
export function effectiveTier(
  chosen: WorkshopFilters['tier'],
  remembered: number | 'all' | null,
): number | 'all' {
  return chosen ?? remembered ?? 'all';
}

/** What the API is asked for the first page of a list with these filters. */
export function listQueryOf(
  filters: WorkshopFilters,
  tier: number | 'all',
  publisher?: string,
): WorkshopQuery {
  const query: WorkshopQuery = { sort: filters.sort };
  if (tier !== 'all') query.tier = tier;
  if (filters.type !== null) query.type = filters.type;
  if (filters.q !== '') query.q = filters.q;
  if (publisher !== undefined) query.publisher = publisher;
  return query;
}

/** One spelling of a request, to tell a list that changed from one that grew. */
export function listKey(query: WorkshopQuery): string {
  return JSON.stringify([
    query.tier ?? null,
    query.type ?? null,
    query.q ?? null,
    query.publisher ?? null,
    query.sort ?? null,
  ]);
}

export type ListStatus =
  /** Nothing asked yet. */
  | 'idle'
  /** A page is on its way (the first, or the next). */
  | 'loading'
  /** The last page asked for came. More may be waiting (`hasMore`). */
  | 'ready'
  /** The last call failed. The cards so far stay; asking again tries the same page. */
  | 'failed';

export interface ListState {
  key: string;
  status: ListStatus;
  cards: WorkshopCard[];
  /** The next page to ask for, from 1. */
  nextPage: number;
  hasMore: boolean;
  /** How many cards the list has in all, as the last answer said; null before the first. */
  total: number | null;
}

export const IDLE_LIST: ListState = {
  key: '',
  status: 'idle',
  cards: [],
  nextPage: 1,
  hasMore: false,
  total: null,
};

/** A list for a new request: empty, and loading its first page. */
export function startList(query: WorkshopQuery): ListState {
  return { ...IDLE_LIST, key: listKey(query), status: 'loading' };
}

/**
 * The next page may be asked for: a list that is ready and has more, or one whose last call failed
 * (asking again tries the same page, the first one included).
 */
export function mayLoadMore(state: ListState): boolean {
  return state.status === 'failed' || (state.status === 'ready' && state.hasMore);
}

/** The list that is waiting on the next page; the cards so far stay. */
export function loadingMore(state: ListState): ListState {
  return { ...state, status: 'loading' };
}

/**
 * A page came for `key` and `page`. An answer for another request (the filters changed while it was
 * on its way) or for a page that is not the next one changes nothing. A tank that is already in
 * the list is not added again (the order of a list can move between two calls, and the same tank
 * would show twice); `hasMore` counts what the server says, not what is new.
 */
export function pageArrived(
  state: ListState,
  key: string,
  page: WorkshopPage,
  asked: number,
): ListState {
  if (state.key !== key || asked !== state.nextPage || state.status !== 'loading') return state;
  const seen = new Set(state.cards.map((card) => card.id));
  const fresh = page.items.filter((card) => !seen.has(card.id));
  return {
    ...state,
    status: 'ready',
    cards: [...state.cards, ...fresh],
    nextPage: asked + 1,
    hasMore: page.hasMore && page.items.length > 0,
    total: page.total,
  };
}

/** The call for `key` failed. An answer for another request changes nothing. */
export function pageFailed(state: ListState, key: string): ListState {
  return state.key === key && state.status === 'loading' ? { ...state, status: 'failed' } : state;
}
