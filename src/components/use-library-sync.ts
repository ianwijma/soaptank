'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Profile } from '@/game/core/types';
import type { AccountClient } from '@/game/services/account-client';
import {
  browserSyncStore,
  syncLibrary,
  type SyncHost,
  type SyncOutcome,
  type SyncStatus,
} from '@/game/services/library-sync';
import { browserSubSyncStore, stateOf, syncSubscriptions } from '@/game/services/subscription-sync';
import type { Subscription } from '@/game/core/subscriptions';

/**
 * Keeps the profile's tanks and the account library in step while a player is logged in (decision
 * 168), and the subscriptions with them (decision 185; the pass right after the tanks' own): a pass
 * when the login is known, a moment after the tanks change (so a Save goes up at
 * once), when the network or the window comes back, and now and then. A player who is logged out,
 * or whose account cannot be reached, plays as before: a pass that fails changes nothing and is
 * tried again later, and the changes made meanwhile go up then.
 */

/** A moment after a change, so a few quick ones (a Save and a rename) are one pass. */
export const SYNC_DELAY_MS = 1500;
/** How often a visible window asks the account for changes made on another device. */
export const SYNC_EVERY_MS = 60_000;

export interface LibrarySyncView {
  /** `idle` before the first pass, `syncing` while one runs; otherwise the last pass's result. */
  status: 'idle' | 'syncing' | SyncStatus;
  /** What the last pass wants the player to know. */
  notes: readonly string[];
  /** What the last pass did, for the line under the library. */
  last: Pick<SyncOutcome, 'pushed' | 'pulled' | 'deleted' | 'both'> | null;
}

/** What the account keeps of the subscriptions, as one text that changes when any of it does. */
function syncedSubscriptions(subscriptions: readonly Subscription[] | undefined): string {
  return (subscriptions ?? [])
    .map((held) => {
      const { version, seenVersion, pack } = stateOf(held);
      return `${held.id}:${version}:${seenVersion}:${pack ?? ''}`;
    })
    .join(',');
}

export function useLibrarySync({
  client,
  accountId,
  paused,
  profile,
  host,
  syncNow,
}: {
  client: Pick<AccountClient, 'library' | 'subscriptions'>;
  /** The logged-in account; null when nobody is (nothing then runs). */
  accountId: string | null;
  /** Held back (the import offer is open: it decides first what goes up). */
  paused: boolean;
  profile: Profile | null;
  host: SyncHost;
  /** Bumped by a screen that wants a pass now ("Try again"). */
  syncNow: number;
}): LibrarySyncView {
  const [view, setView] = useState<LibrarySyncView>({ status: 'idle', notes: [], last: null });
  const running = useRef(false);
  const again = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hostRef = useRef(host);
  const clientRef = useRef(client);
  useEffect(() => {
    hostRef.current = host;
    clientRef.current = client;
  });
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const active = accountId !== null && !paused && profile !== null;
  const activeRef = useRef({ accountId, active });
  useEffect(() => {
    activeRef.current = { accountId, active };
  });

  const run = useCallback(async () => {
    const { accountId: who, active: on } = activeRef.current;
    if (!who || !on) return;
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    setView((was) => ({ ...was, status: 'syncing' }));
    let outcome: SyncOutcome | null = null;
    try {
      const pass = async (): Promise<SyncOutcome> => {
        const tanks = await syncLibrary({
          client: clientRef.current,
          store: browserSyncStore(),
          accountId: who,
          host: hostRef.current,
          now: Date.now,
        });
        // The subscriptions follow the account at the same moments (decision 185). An account that
        // could not be reached for the tanks is not asked again for these.
        if (tanks.status !== 'done') return tanks;
        const subscriptions = await syncSubscriptions({
          client: clientRef.current,
          store: browserSubSyncStore(),
          accountId: who,
          host: hostRef.current,
          now: Date.now,
        });
        return subscriptions.status === 'done' || subscriptions.status === 'skipped'
          ? { ...tanks, notes: [...tanks.notes, ...subscriptions.notes] }
          : {
              ...tanks,
              status: subscriptions.status,
              notes: [...tanks.notes, ...subscriptions.notes],
            };
      };
      // One pass at a time across the tabs of this device: they share the links, and two passes
      // would send the same new tank twice. A tab that waits reads the links fresh when its turn
      // comes.
      const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
      outcome = locks ? await locks.request('soaptank-library-sync', pass) : await pass();
    } catch {
      // A pass that fails in a way nobody planned changes nothing more; the next one tries again.
      outcome = null;
    }
    running.current = false;
    if (!alive.current) return;
    setView(
      outcome
        ? {
            status: outcome.status,
            notes: outcome.notes,
            last: {
              pushed: outcome.pushed,
              pulled: outcome.pulled,
              deleted: outcome.deleted,
              both: outcome.both,
            },
          }
        : { status: 'offline', notes: [], last: null },
    );
    if (again.current) {
      again.current = false;
      timer.current = setTimeout(() => void run(), 300);
    }
  }, []);

  const later = useCallback(
    (ms: number) => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void run(), ms);
    },
    [run],
  );
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  // The login became known (or the hold ended): a pass at once.
  useEffect(() => {
    if (active) void run();
  }, [active, accountId, run]);
  // The tanks changed: a pass a moment later. So did a subscription's version, newest version seen
  // or pack (not the figures a look at the workshop notes, which the account does not keep).
  const tanks = profile?.tanks;
  const stamps = profile?.libraryChanged;
  const subscribed = syncedSubscriptions(profile?.subscriptions);
  useEffect(() => {
    if (active) later(SYNC_DELAY_MS);
  }, [active, tanks, stamps, subscribed, later]);
  // A screen asked for one.
  useEffect(() => {
    if (active && syncNow > 0) void run();
  }, [active, syncNow, run]);
  // The network or the window came back, and now and then while the window is in view.
  useEffect(() => {
    if (!active) return;
    const wake = () => {
      if (document.visibilityState !== 'hidden') void run();
    };
    window.addEventListener('online', wake);
    document.addEventListener('visibilitychange', wake);
    const every = setInterval(wake, SYNC_EVERY_MS);
    return () => {
      window.removeEventListener('online', wake);
      document.removeEventListener('visibilitychange', wake);
      clearInterval(every);
    };
  }, [active, run]);

  return view;
}
