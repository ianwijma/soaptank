'use client';
import { useEffect, useState, useSyncExternalStore } from 'react';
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
