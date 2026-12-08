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

/** The list of weeks, and the way to ask for it again. */
export interface PackList {
  list: Load<WorkshopPackSummary[]>;
  retry: () => void;
}

/**
 * The list of weekly packs, newest first. It is asked for only while `enabled`: on the packs page,
 * and for a player who has a pack installed, so that the workshop can tell them a new week is out
 * (decision 114). A player with no pack and no packs page open makes no call.
 */
export function usePackList(enabled: boolean): PackList {
  const [list, setList] = useState<Load<WorkshopPackSummary[]>>({ status: 'loading' });
  const [tries, setTries] = useState(0);
  const retry = useCallback(() => setTries((n) => n + 1), []);
  useEffect(() => {
    if (!enabled) return;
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
  }, [enabled, tries]);
  return { list, retry };
}

/**
 * A pack that was read is kept for the page's life, so a week chosen again from the ribbon shows at
 * once. A tank removed after the build leaves a gap in its pack, so a kept pack is asked for again
 * and replaced when it answers.
 */
const packs = new Map<string, WorkshopPack>();

/**
 * The pack of the week shown (the address's, or the newest). Nothing is asked until the page uses
 * this; a call that failed is asked again by `retry`, which asks for the list again too. The ribbon
 * needs only the list, so an unreachable pack does not take the ribbon away.
 */
export function usePacks(
  asked: string | null,
  { list, retry: retryList }: PackList,
): {
  week: string | null;
  pack: Load<WorkshopPack>;
  retry: () => void;
} {
  const [tries, setTries] = useState(0);
  // The answer carries the week it is for, so a week just changed to never shows the last one's.
  const [got, setGot] = useState<{ week: string | null; load: Load<WorkshopPack> }>({
    week: null,
    load: { status: 'loading' },
  });
  const retry = useCallback(() => {
    retryList();
    setTries((n) => n + 1);
  }, [retryList]);

  // An address with a week names it even when the list is not there; without one the newest pack is
  // the shown one, which needs the list.
  const week = shownWeek(list.status === 'ready' ? list.value : [], asked);
  useEffect(() => {
    if (week === null) return;
    let current = true;
    const kept = packs.get(week);
    if (kept) setGot({ week, load: { status: 'ready', value: kept } });
    else setGot({ week, load: { status: 'loading' } });
    workshop()
      .pack(week)
      .then(
        (value) => {
          packs.set(week, value);
          if (current) setGot({ week, load: { status: 'ready', value } });
        },
        // A kept pack stays on the page when the second ask fails.
        (error) => current && !kept && setGot({ week, load: failed(error) }),
      );
    return () => {
      current = false;
    };
  }, [week, tries]);

  const pack: Load<WorkshopPack> =
    week !== null && got.week === week ? got.load : { status: 'loading' };
  return { week, pack, retry };
}
