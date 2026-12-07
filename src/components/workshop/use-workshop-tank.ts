'use client';
import { useCallback, useEffect, useState } from 'react';
import type { WorkshopTank } from '@/game/core/workshop-api';
import { WorkshopError, workshop, type WorkshopFailure } from '@/game/services/workshop-client';

export type TankLoad =
  | { status: 'loading' }
  | { status: 'ready'; tank: WorkshopTank }
  /** The workshop has no such tank (never was, or it was removed). */
  | { status: 'gone' }
  | { status: 'failed'; failure: WorkshopFailure };

/**
 * One workshop tank at a version (the latest when `version` is null), asked once per tank and
 * version. A call that is replaced (another tank, or leaving) is dropped when it answers.
 */
export function useWorkshopTank(
  id: string,
  version: number | null,
): { load: TankLoad; retry: () => void } {
  const [load, setLoad] = useState<{ id: string; version: number | null; load: TankLoad }>({
    id,
    version,
    load: { status: 'loading' },
  });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    setLoad({ id, version, load: { status: 'loading' } });
    workshop()
      .tank(id, version ?? undefined)
      .then(
        (tank) => current && setLoad({ id, version, load: { status: 'ready', tank } }),
        (error: unknown) => {
          if (!current) return;
          const failure = error instanceof WorkshopError ? error.kind : 'unreachable';
          setLoad({
            id,
            version,
            load: failure === 'not-found' ? { status: 'gone' } : { status: 'failed', failure },
          });
        },
      );
    return () => {
      current = false;
    };
  }, [id, version, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  // A page given another tank shows loading until that tank answers, never the old one.
  return {
    load: load.id === id && load.version === version ? load.load : { status: 'loading' },
    retry,
  };
}
