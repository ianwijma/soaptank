'use client';
import { useCallback, useEffect, useState } from 'react';
import type { WorkshopCard, WorkshopPublisherPage, WorkshopTank } from '@/game/core/workshop-api';
import type { HideOutcome } from '@/game/core/workshop-publisher';
import { fetchMyAccount, fetchMyTanks, setTankHidden } from '@/game/services/workshop-account';
import { HINT_KEY } from '@/game/services/account-session';
import { WorkshopError, workshop, type WorkshopFailure } from '@/game/services/workshop-client';

export type PublisherLoad =
  | { status: 'loading' }
  | { status: 'ready'; publisher: WorkshopPublisherPage }
  /** No such publisher (never was, or a deleted account: its tanks say "deleted user"). */
  | { status: 'gone' }
  | { status: 'failed'; failure: WorkshopFailure };

/**
 * One publisher's page data (handle and totals), asked once per publisher. `reload` asks again
 * without showing the loading state (the totals after a tank was hidden or the handle changed).
 */
export function useWorkshopPublisher(id: string): {
  load: PublisherLoad;
  retry: () => void;
  reload: () => void;
} {
  const [load, setLoad] = useState<{ id: string; load: PublisherLoad }>({
    id,
    load: { status: 'loading' },
  });
  const [attempt, setAttempt] = useState(0);
  const [quiet, setQuiet] = useState(0);
  useEffect(() => {
    let current = true;
    setLoad({ id, load: { status: 'loading' } });
    workshop()
      .publisher(id)
      .then(
        (publisher) => current && setLoad({ id, load: { status: 'ready', publisher } }),
        (error: unknown) => {
          if (!current) return;
          const failure = error instanceof WorkshopError ? error.kind : 'unreachable';
          setLoad({
            id,
            load: failure === 'not-found' ? { status: 'gone' } : { status: 'failed', failure },
          });
        },
      );
    return () => {
      current = false;
    };
  }, [id, attempt]);
  useEffect(() => {
    if (quiet === 0) return;
    let current = true;
    workshop()
      .publisher(id)
      .then(
        (publisher) => current && setLoad({ id, load: { status: 'ready', publisher } }),
        () => {
          // The totals stay as they were; the page does not fail over a refresh.
        },
      );
    return () => {
      current = false;
    };
  }, [id, quiet]);
  return {
    load: load.id === id ? load.load : { status: 'loading' },
    retry: useCallback(() => setAttempt((n) => n + 1), []),
    reload: useCallback(() => setQuiet((n) => n + 1), []),
  };
}

/** The card of a tank page's latest version (a hidden tank is not in any list: it is asked for). */
export function cardOfTank(tank: WorkshopTank): WorkshopCard {
  const v = tank.version;
  return {
    id: tank.id,
    name: tank.name,
    publisher: tank.publisher,
    version: v.version,
    code: v.code,
    tier: v.tier,
    fromLevel: v.fromLevel,
    usableAsEnemy: v.usableAsEnemy,
    usableByPlayer: v.usableByPlayer,
    uses: tank.uses,
    createdAt: tank.createdAt,
    updatedAt: tank.updatedAt,
  };
}

/** What the page knows of the visitor's own standing on this page. */
export interface OwnPage {
  /** Asked and answered: the visitor owns this page. */
  own: boolean;
  /** A banned account sees its page without the eye or the handle change (decision 86). */
  banned: boolean;
  /** The ids of this publisher's tanks that are hidden from the page. */
  hidden: ReadonlySet<string>;
  /** Hidden tanks that no list has: asked for one by one, newest first. */
  extra: WorkshopCard[];
  /** Hides or shows one tank; the answer says what happened. */
  toggle: (card: WorkshopCard) => Promise<HideOutcome>;
  /** The handle was changed: the page asks for its data again. */
  handleChanged: (handle: string) => void;
  /** The handle the visitor has now, once known. */
  handle: string | null;
}

const NOT_OWN: OwnPage = {
  own: false,
  banned: false,
  hidden: new Set(),
  extra: [],
  toggle: () => Promise.resolve({ status: 'login' }),
  handleChanged: () => {},
  handle: null,
};

function loginRemembered(): boolean {
  try {
    return window.localStorage.getItem(HINT_KEY) !== null;
  } catch {
    return false;
  }
}

/**
 * Whether the signed-in account is this publisher (a tank page: docs/decisions.md 178). Only the
 * account is asked, never the visitor's tanks. Null while the lookup is pending; false for a
 * deleted publisher, when logged out, and when the lookup failed (offline).
 */
export function useIsPublisher(publisherId: string | null): boolean | null {
  const [own, setOwn] = useState<{ id: string | null; own: boolean } | null>(null);
  // A player who never logged in here is never asked about (account-session.ts): not own, no request.
  const remembered = loginRemembered();
  useEffect(() => {
    let current = true;
    if (!publisherId || !remembered) return;
    fetchMyAccount().then(
      (account) => current && setOwn({ id: publisherId, own: account?.id === publisherId }),
      () => current && setOwn({ id: publisherId, own: false }),
    );
    return () => {
      current = false;
    };
  }, [publisherId, remembered]);
  if (!publisherId || !remembered) return false;
  return own?.id === publisherId ? own.own : null;
}

/**
 * Whether the visitor owns this publisher's page, and if so which of their tanks are hidden. The
 * player who has not logged in (the menu's pill) is answered "nobody" and sees the public page.
 * Nothing about the visitor is asked before the page is on screen, and nothing is kept.
 */
export function useOwnPage(publisherId: string): OwnPage {
  const [state, setState] = useState<{
    id: string;
    own: boolean;
    banned: boolean;
    handle: string | null;
    hidden: Set<string>;
    extra: WorkshopCard[];
  } | null>(null);
  useEffect(() => {
    let current = true;
    setState(null);
    (async () => {
      const account = await fetchMyAccount();
      if (!current || !account || account.id !== publisherId) return;
      const mine = (await fetchMyTanks()) ?? [];
      const hiddenTanks = mine.filter((t) => t.hidden && !t.removed);
      const found = await Promise.all(
        hiddenTanks.map((t) =>
          workshop()
            .tank(t.id)
            .then(cardOfTank, () => null),
        ),
      );
      if (!current) return;
      const extra = found.filter((card): card is WorkshopCard => card !== null);
      setState({
        id: publisherId,
        own: true,
        banned: account.banned,
        handle: account.handle,
        hidden: new Set(hiddenTanks.map((t) => t.id)),
        extra,
      });
    })();
    return () => {
      current = false;
    };
  }, [publisherId]);
  const toggle = useCallback(
    async (card: WorkshopCard): Promise<HideOutcome> => {
      const hide = !(state?.hidden.has(card.id) ?? false);
      const outcome = await setTankHidden(card.id, hide);
      if (outcome.status !== 'done') return outcome;
      setState((was) => {
        if (!was) return was;
        const hidden = new Set(was.hidden);
        if (hide) hidden.add(card.id);
        else hidden.delete(card.id);
        // A tank hidden now is in no list from the next call on (a filter changed): `extra` keeps
        // it, so the owner can still show it again. One shown again stays there (undashed) until
        // the next visit.
        const extra = was.extra.some((held) => held.id === card.id)
          ? was.extra
          : [card, ...was.extra];
        return { ...was, hidden, extra };
      });
      return outcome;
    },
    [state?.hidden],
  );
  const handleChanged = useCallback(
    (handle: string) => setState((was) => (was ? { ...was, handle } : was)),
    [],
  );
  if (!state || state.id !== publisherId) return NOT_OWN;
  return {
    own: state.own,
    banned: state.banned,
    hidden: state.hidden,
    extra: state.extra,
    toggle,
    handleChanged,
    handle: state.handle,
  };
}
