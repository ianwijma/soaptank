'use client';
import { useCallback, useEffect, useState } from 'react';
import type { WorkshopPack, WorkshopPackSummary } from '@/game/core/workshop-api';
import { shownWeek } from '@/game/core/workshop-packs';
import { WorkshopError, workshop, type WorkshopFailure } from '@/game/services/workshop-client';

/** What a call is at: asked, answered, or failed (and why). */
export type Load<T> =
  | { status: 'loading' }
  | { status: 'ready'; value: T }
  | { status: 'failed'; failure: WorkshopFailure };

const failed = (error: unknown): Load<never> => ({
  status: 'failed',
  failure: error instanceof WorkshopError ? error.kind : 'unreachable',
});

/**
 * A pack never changes once it is built (the server's own copy is cached for a day), so a pack
 * that was read is kept for the page's life: a week chosen again from the ribbon shows at once.
 */
const packs = new Map<string, WorkshopPack>();

/**
 * The data of the packs page: the list of weeks, and the pack of the week shown (the address's, or
 * the newest). Nothing is asked until the page uses this; a call that failed is asked again by
 * `retry`. The ribbon needs only the list, so an unreachable pack does not take the ribbon away.
 */
export function usePacks(asked: string | null): {
  list: Load<WorkshopPackSummary[]>;
  week: string | null;
  pack: Load<WorkshopPack>;
  retry: () => void;
} {
  const [list, setList] = useState<Load<WorkshopPackSummary[]>>({ status: 'loading' });
  const [pack, setPack] = useState<Load<WorkshopPack>>({ status: 'loading' });
  const [tries, setTries] = useState(0);
  const retry = useCallback(() => setTries((n) => n + 1), []);

  useEffect(() => {
    let current = true;
    setList({ status: 'loading' });
    workshop()
      .packs()
      .then(
        (value) => current && setList({ status: 'ready', value }),
        (error) => current && setList(failed(error)),
      );
    return () => {
      current = false;
    };
  }, [tries]);

  // An address with a week names it even when the list is not there; without one the newest pack is
  // the shown one, which needs the list.
  const week = shownWeek(list.status === 'ready' ? list.value : [], asked);
  useEffect(() => {
    if (week === null) {
      setPack({ status: 'loading' });
      return;
    }
    const kept = packs.get(week);
    if (kept) {
      setPack({ status: 'ready', value: kept });
      return;
    }
    let current = true;
    setPack({ status: 'loading' });
    workshop()
      .pack(week)
      .then(
        (value) => {
          packs.set(week, value);
          if (current) setPack({ status: 'ready', value });
        },
        (error) => current && setPack(failed(error)),
      );
    return () => {
      current = false;
    };
  }, [week, tries]);

  return { list, week, pack, retry };
}
