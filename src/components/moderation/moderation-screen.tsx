'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { doorOf, type ModerationDoor, type ModerationFailure } from '@/game/core/moderation-api';
import {
  LOGGED_OUT,
  NOT_FOR_YOU,
  PAUSED,
  ROLE_LABEL,
  failureNotice,
} from '@/game/core/moderation-text';
import {
  ModerationError,
  moderation,
  type ModerationClient,
} from '@/game/services/moderation-client';
import { BubbleText, Icon } from '../ui';
import '../editor/editor.css';
import { WorkshopNotice } from '../workshop/workshop-notice';
import '../workshop/workshop.css';
import { ModerationContext, type ModerationContextValue } from './moderation-context';
import { QueueTab } from './queue-tab';
import './moderation.css';

/** What the shell knows about who is looking. */
type Door =
  | { status: 'loading' }
  | { status: 'failed'; kind: ModerationFailure }
  | { status: 'logged-out' }
  | ({ status: 'known' } & ModerationDoor);

/** How long after the powers end the page asks again, so the server's clock has passed it too. */
export const POWERS_RECHECK_MS = 500;

/** The tabs of the page (mockup `moderation.png`); the owner's is only there for the owner. */
export const TABS = [
  { id: 'reports', label: 'Reports', owner: false },
  { id: 'owner', label: 'Owner', owner: true },
] as const;
export type TabId = (typeof TABS)[number]['id'];

/**
 * The moderation page (plan, workstream G; decisions 71, 79, 83, 96): moderators and the owner
 * only, with the server deciding. The page asks the server who the session is and shows the door
 * that fits: the tabs for a moderator or the owner, a re-login for a moderator whose powers are
 * paused (two-step login off, or a login over 7 days old: decisions 79 and 83), the login for
 * someone who is not logged in, and a plain "not for you" for everyone else. Every call after that
 * is checked by the server again; if it says the access is gone, the page asks again and shows the
 * new door (`ModerationContext.lost`).
 */
export function ModerationScreen({ client = moderation() }: { client?: ModerationClient }) {
  const [door, setDoor] = useState<Door>({ status: 'loading' });
  const [tab, setTab] = useState<TabId>('reports');
  // The newest ask wins: an answer that comes in after a newer ask was made is dropped.
  const asked = useRef(0);

  const ask = useCallback(() => {
    const mine = ++asked.current;
    setDoor({ status: 'loading' });
    client.account().then(
      (account) => {
        if (mine === asked.current) setDoor({ status: 'known', ...doorOf(account) });
      },
      (error: unknown) => {
        if (mine !== asked.current) return;
        const kind = error instanceof ModerationError ? error.kind : 'unreachable';
        setDoor(kind === 'logged-out' ? { status: 'logged-out' } : { status: 'failed', kind });
      },
    );
  }, [client]);
  useEffect(() => ask(), [ask]);

  // The login sends the Discord display name back in the address's fragment (docs/backend-
  // security.md, section 1) for the game's import of old tanks. This page has no use for it, so it
  // leaves the address (and the history entry) at once.
  useEffect(() => {
    if (window.location.hash)
      window.history.replaceState(window.history.state, '', window.location.pathname);
  }, []);

  // The powers of this login end at `powersUntil` (7 days after the login, decision 83): then the
  // page asks again and shows the door that fits, instead of keeping tabs the server now refuses.
  const powersUntil =
    door.status === 'known' && door.door === 'allowed' ? door.account.powersUntil : null;
  useEffect(() => {
    if (powersUntil === null) return;
    // A timer holds about 24 days at most; 7 days fit.
    const wait = Math.min(Math.max(powersUntil - Date.now(), 0) + POWERS_RECHECK_MS, 2 ** 31 - 1);
    const timer = setTimeout(ask, wait);
    return () => clearTimeout(timer);
  }, [powersUntil, ask]);

  const context = useMemo<ModerationContextValue>(
    () => ({
      client,
      lost(error): error is ModerationError {
        if (!(error instanceof ModerationError) || !error.losesAccess) return false;
        ask();
        return true;
      },
    }),
    [client, ask],
  );

  const login = client.loginUrl();
  const goLogin = login ? () => window.location.assign(login) : undefined;
  const role = door.status === 'known' && door.door === 'allowed' ? door.role : null;

  let body;
  if (door.status === 'loading') {
    body = (
      <p className="wk-more" role="status" data-testid="moderation-loading">
        Checking who you are…
      </p>
    );
  } else if (door.status === 'failed') {
    const notice = failureNotice(door.kind);
    body = (
      <WorkshopNotice
        testId="moderation-failed"
        title={notice.title}
        action={door.kind === 'off' ? undefined : 'Try again'}
        onAction={ask}
      >
        {notice.body}
      </WorkshopNotice>
    );
  } else if (door.status === 'logged-out') {
    body = (
      <WorkshopNotice
        testId="moderation-logged-out"
        title={LOGGED_OUT.title}
        action={goLogin ? 'Log in with Discord' : undefined}
        onAction={goLogin}
      >
        {LOGGED_OUT.body}
      </WorkshopNotice>
    );
  } else if (door.door === 'paused') {
    const notice = PAUSED[door.because];
    body = (
      <WorkshopNotice
        testId="moderation-paused"
        title={notice.title}
        action={goLogin ? 'Log in again' : undefined}
        onAction={goLogin}
      >
        {notice.body}
      </WorkshopNotice>
    );
  } else if (door.door === 'not-for-you') {
    body = (
      <WorkshopNotice testId="moderation-not-for-you" title={NOT_FOR_YOU.title}>
        {NOT_FOR_YOU.body}
      </WorkshopNotice>
    );
  } else {
    const tabs = TABS.filter((t) => !t.owner || door.role === 'owner');
    // A tab that is not there for this role is never the open one.
    const shown = tabs.some((t) => t.id === tab) ? tab : 'reports';
    body = (
      <>
        <div className="mod-tabs" role="tablist" aria-label="Moderation">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`mod-tab-${t.id}`}
              aria-controls={`mod-panel-${t.id}`}
              aria-selected={shown === t.id}
              className="editor-tab mod-tab"
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <section
          role="tabpanel"
          id={`mod-panel-${shown}`}
          aria-labelledby={`mod-tab-${shown}`}
          className="mod-panel"
          data-testid={`moderation-panel-${shown}`}
        >
          {shown === 'reports' ? (
            <QueueTab owner={door.role === 'owner'} />
          ) : (
            <WorkshopNotice title="Owner tools">
              This part of the page arrives in a later step.
            </WorkshopNotice>
          )}
        </section>
      </>
    );
  }

  return (
    <ModerationContext.Provider value={context}>
      <main
        className="legal-page mod-page"
        data-testid="moderation-page"
        data-door={doorName(door)}
      >
        <header className="wk-top mod-top">
          <Link href="/" className="editor-pill">
            <Icon name="back" size={20} />
            Game
          </Link>
          <h1 className="wk-title">
            <BubbleText size={30}>Moderation</BubbleText>
          </h1>
          <span className="mod-top-space" />
          {role ? (
            <span className="editor-pill mod-badge" data-testid="moderation-role">
              <b>{ROLE_LABEL[role].name}</b>
              <small>{ROLE_LABEL[role].can}</small>
            </span>
          ) : null}
        </header>
        {body}
      </main>
    </ModerationContext.Provider>
  );
}

/** For the page's own `data-door`, which the tests (and anyone styling it) read. */
function doorName(door: Door): string {
  return door.status === 'known' ? door.door : door.status;
}
