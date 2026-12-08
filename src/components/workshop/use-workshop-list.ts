'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { WorkshopQuery } from '@/game/core/workshop-api';
import type { ListState } from '@/game/core/workshop-list';
import { WorkshopList } from '@/game/services/workshop-list-loader';
import type { WorkshopFailure } from '@/game/services/workshop-client';

/**
 * A workshop list for a page (decision 100): the cards so far, what the last call was, and the
 * two things a page does with it, ask for more and ask again. `query` null asks nothing (no call
 * is made). The same query again changes nothing; another one starts from the first page.
 */
export function useWorkshopList(query: WorkshopQuery | null): {
  state: ListState;
  failure: WorkshopFailure | null;
  more: () => void;
} {
  const [list] = useState(() => new WorkshopList());
  const state = useSyncExternalStore(
    list.subscribe,
    () => list.state,
    () => list.state,
  );
  // `query` is a new object each render; the list compares what it asks for.
  const key = JSON.stringify(query);
  useEffect(() => {
    // `key` is the query's value: the same query again asks nothing.
    list.show(query);
  }, [list, key]);
  return { state, failure: list.failure, more: () => list.more() };
}

/** How far before the end of the list the next page is asked for, in pixels. */
const MORE_MARGIN = 600;

/**
 * The endless scroll of a list page (decision 100): `scroller` goes on the element that scrolls
 * and `end` on a marker at the foot of its content; coming within `MORE_MARGIN` of the marker asks
 * for the next page. `mounted` is false while the page shows something else in the list's place
 * (a page that waits on more than the list), so the watcher is made again once they are there. A failed call is asked again by the page's button only, never by the end.
 */
export function useScrollToMore(state: ListState, more: () => void, mounted = true) {
  // The list is its own scroller, so it is the watcher's root (a margin only widens a root's edge).
  const scroller = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = end.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const watch = new IntersectionObserver(
      (entries) => {
        if (state.status === 'ready' && entries.some((entry) => entry.isIntersecting)) more();
      },
      { root: scroller.current, rootMargin: `0px 0px ${MORE_MARGIN}px 0px` },
    );
    watch.observe(node);
    return () => watch.disconnect();
    // `more` is a new function each render and only calls the list.
  }, [state.key, state.status, state.cards.length, mounted]);
  return { scroller, end };
}
