'use client';
import { useEffect, useReducer } from 'react';
import type { RemixMark } from '@/game/core/types';
import { WorkshopError, workshop } from '@/game/services/workshop-client';

/**
 * Whether the Workshop original of a remix can still be opened (decision 80), per distinct
 * original (id and exact version), asked once per session. A tank that answers is reachable; a
 * 404 is gone for good; any other failure (offline) is not remembered, and counts as not
 * reachable until the screen is shown again. The card's link waits for a yes.
 */
const answers = new Map<string, boolean>();
const asking = new Set<string>();
const listeners = new Set<() => void>();

const keyOf = (id: string, version: number): string => `${id}/${version}`;

/** Forgets the answers (tests, and a changed Workshop address). */
export function resetRemixReachable(): void {
  answers.clear();
  asking.clear();
}

/** Returns whether a mark's Workshop original is known to be reachable; asks for the unknown ones. */
export function useRemixReachable(marks: readonly (RemixMark | undefined)[]) {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const wanted = [
    ...new Set(
      marks.flatMap((mark) => (mark?.kind === 'workshop' ? [keyOf(mark.id, mark.version)] : [])),
    ),
  ]
    .sort()
    .join(' ');
  useEffect(() => {
    // Whoever is listening when an answer comes (a double mount keeps the one that is left).
    listeners.add(refresh);
    for (const key of wanted ? wanted.split(' ') : []) {
      if (answers.has(key) || asking.has(key)) continue;
      asking.add(key);
      const at = key.lastIndexOf('/');
      workshop()
        .tank(key.slice(0, at), Number(key.slice(at + 1)))
        .then(
          () => answers.set(key, true),
          (error: unknown) => {
            if (error instanceof WorkshopError && error.kind === 'not-found')
              answers.set(key, false);
          },
        )
        .finally(() => {
          asking.delete(key);
          for (const listener of listeners) listener();
        });
    }
    return () => {
      listeners.delete(refresh);
    };
  }, [wanted]);
  return (mark: RemixMark | undefined): boolean =>
    mark?.kind === 'workshop' && answers.get(keyOf(mark.id, mark.version)) === true;
}
