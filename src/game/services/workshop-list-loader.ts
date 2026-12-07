import {
  IDLE_LIST,
  listKey,
  loadingMore,
  mayLoadMore,
  pageArrived,
  pageFailed,
  startList,
  type ListState,
} from '../core/workshop-list';
import type { WorkshopQuery } from '../core/workshop-api';
import {
  WorkshopError,
  workshop,
  type WorkshopClient,
  type WorkshopFailure,
} from './workshop-client';

/**
 * A workshop list that grows by endless scroll (decision 100), for a page to read. It asks the
 * client for one page at a time, the next only when the page asks for more, and never two calls at
 * once. A request that is replaced (the filters changed) is not waited for: its answer is dropped
 * when it comes. Nothing here runs by itself: no call is made until a page sets a query. A failed
 * call leaves the cards as they are; asking again tries the same page.
 */
export class WorkshopList {
  private current: ListState = IDLE_LIST;
  private query: WorkshopQuery | null = null;
  /** Calls made so far; the answer of any but the last one is dropped when it fails. */
  private calls = 0;
  private readonly listeners = new Set<() => void>();
  /** Why the last call failed; null when it did not. */
  failure: WorkshopFailure | null = null;

  constructor(private readonly client: WorkshopClient = workshop()) {}

  get state(): ListState {
    return this.current;
  }

  /** For `useSyncExternalStore`. Returns the way to stop. */
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(state: ListState) {
    this.current = state;
    for (const listener of [...this.listeners]) listener();
  }

  /**
   * Show the list for `query` (the page number is the loader's own and is left out of it). The same
   * request again changes nothing; another one starts from the first page.
   */
  show(query: WorkshopQuery | null) {
    const next = query === null ? null : { ...query, page: undefined };
    if (next === null) {
      this.query = null;
      this.failure = null;
      return this.set(IDLE_LIST);
    }
    if (this.query !== null && listKey(this.query) === listKey(next)) return;
    this.query = next;
    this.failure = null;
    this.set(startList(next));
    void this.fetch();
  }

  /** The page wants more cards (it scrolled near the end), or asks again after a failure. */
  more() {
    if (this.query === null || !mayLoadMore(this.current)) return;
    this.failure = null;
    this.set(loadingMore(this.current));
    void this.fetch();
  }

  private async fetch() {
    const query = this.query!,
      key = listKey(query),
      asked = this.current.nextPage,
      call = ++this.calls;
    try {
      const page = await this.client.list({ ...query, page: asked });
      this.set(pageArrived(this.current, key, page, asked));
    } catch (error) {
      // Only the latest call counts; an old one fails in silence, also when the same request was
      // asked again since (A, then B, then A: the first call of A must not fail the second).
      if (call !== this.calls || this.current.key !== key) return;
      this.failure = error instanceof WorkshopError ? error.kind : 'unreachable';
      this.set(pageFailed(this.current, key));
    }
  }
}
