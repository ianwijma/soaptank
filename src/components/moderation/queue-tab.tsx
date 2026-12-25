'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { failureNotice } from '@/game/core/moderation-text';
import { personName, timeAgo, type InboxItem } from '@/game/core/moderation-queue';
import { ModerationError } from '@/game/services/moderation-client';
import { queueCalls } from '@/game/services/moderation-calls';
import { Panel } from '../kit/kit';
import { WorkshopNotice } from '../workshop/workshop-notice';
import { Area } from './area';
import { useModeration } from './moderation-context';
import { ReportDetail } from './report-detail';
import { UserPage } from './user-page';
import { OpenUserContext } from './user-pill';

type InboxState =
  | { status: 'loading'; items: InboxItem[]; total: number }
  | { status: 'ready'; items: InboxItem[]; total: number }
  | { status: 'failed'; items: InboxItem[]; total: number; failure: string };

/**
 * The Reports tab (mockup `moderation.png`, decisions 96 and 131): the inbox on the left ("it gives
 * you a clear thing to execute on"), and on the right everything about the tank that is chosen,
 * drawn as one area with the log in it. Pressing a card opens its report. When an action has been
 * done the inbox is read again and the next tank is chosen. On a phone held upright the two halves
 * are two views: the inbox, and the tank with a way back.
 */
export function QueueTab({ owner = false }: { owner?: boolean }) {
  const { client, lost } = useModeration();
  const calls = useMemo(() => queueCalls(client), [client]);
  const [inbox, setInbox] = useState<InboxState>({ status: 'loading', items: [], total: 0 });
  const [selected, setSelected] = useState<string | null>(null);
  // The user whose page is open in the place of the tank's report (decision 117).
  const [userId, setUserId] = useState<string | null>(null);
  // Phone: which half shows. A wide window shows both, whatever this says.
  const [pane, setPane] = useState<'inbox' | 'detail'>('inbox');
  const [flash, setFlash] = useState<string | null>(null);
  const asked = useRef(0);
  const userOpen = useRef(false);
  userOpen.current = userId !== null;

  const read = useCallback(() => {
    const mine = ++asked.current;
    setInbox((s) => ({ ...s, status: 'loading' }));
    calls.inbox().then(
      (answer) => {
        if (mine !== asked.current) return;
        setInbox({ status: 'ready', items: answer.items, total: answer.total });
        // The tank on show stays while it is in the inbox; else the first one (or none) is chosen.
        setSelected((now) =>
          now !== null && answer.items.some((i) => i.tankId === now)
            ? now
            : (answer.items[0]?.tankId ?? null),
        );
        // An empty inbox shows its notice, unless a user's page is open: that one stays.
        if (answer.items.length === 0 && !userOpen.current) setPane('inbox');
      },
      (error: unknown) => {
        if (mine !== asked.current || lost(error)) return;
        const kind = error instanceof ModerationError ? error.kind : 'unreachable';
        setInbox((s) => ({ ...s, status: 'failed', failure: failureNotice(kind).title }));
      },
    );
  }, [calls, lost]);
  useEffect(() => read(), [read]);

  const changed = useCallback(
    (message: string | null, shown: boolean) => {
      if (message !== null) setFlash(message);
      // The moderator already went to another tank while this was running: that one stays, and
      // only the list is read again.
      if (shown) {
        // After a handled tank the next one is looked at, not the same one again.
        setSelected((now) => (message !== null ? null : now));
        setPane('inbox');
      }
      read();
    },
    [read],
  );

  const openUser = useCallback((id: string) => {
    setUserId(id);
    setPane('detail');
  }, []);

  const now = Date.now();
  const empty = inbox.status === 'ready' && inbox.items.length === 0;
  return (
    <OpenUserContext.Provider value={openUser}>
      <div className="mod-queue" data-pane={pane} data-testid="moderation-queue">
        <Panel className="mod-inbox-panel">
          <nav className="mod-inbox kit-scroll" aria-label="Inbox">
            <h2 className="mod-eyebrow" data-testid="inbox-title">
              Inbox · {inbox.total} {inbox.total === 1 ? 'tank' : 'tanks'} reported
            </h2>
            {flash ? (
              <p className="mod-flash" role="status" data-testid="moderation-flash">
                {flash}
              </p>
            ) : null}
            {inbox.status === 'failed' ? (
              <p className="mod-problem" role="alert" data-testid="inbox-failed">
                {inbox.failure}.{' '}
                <button type="button" className="mod-link" onClick={read}>
                  Try again
                </button>
              </p>
            ) : null}
            <ul className="mod-inbox-list">
              {inbox.items.map((item) => (
                <li key={item.tankId}>
                  <button
                    type="button"
                    className="mod-card"
                    data-testid="inbox-card"
                    data-tank-id={item.tankId}
                    aria-current={item.tankId === selected ? 'true' : undefined}
                    onClick={() => {
                      setSelected(item.tankId);
                      setUserId(null);
                      setPane('detail');
                    }}
                  >
                    <span className="mod-card-text">
                      <b>
                        {item.name} <small>v{item.latestVersion}</small>
                      </b>
                      <small>by {personName(item.publisher)}</small>
                    </span>
                    <span className="mod-card-side">
                      <span className="mod-count" aria-label={`${item.openReports} open reports`}>
                        {item.openReports}
                      </span>
                      <small>{timeAgo(now, item.newestReportAt)}</small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
        </Panel>
        {userId ? (
          <UserPage
            key={userId}
            userId={userId}
            owner={owner}
            onBack={() => {
              // The tank that is chosen shows again (on a phone too); with none chosen, the inbox.
              setUserId(null);
              if (selected === null) setPane('inbox');
            }}
            onChanged={() => read()}
          />
        ) : selected ? (
          <ReportDetail
            key={selected}
            tankId={selected}
            onChanged={changed}
            onBack={() => setPane('inbox')}
          />
        ) : (
          <Area className="mod-area-empty" data-testid="moderation-detail">
            {inbox.status === 'loading' ? (
              <p className="mod-quiet" role="status">
                Loading the inbox…
              </p>
            ) : empty ? (
              <WorkshopNotice testId="inbox-empty" title="Nothing to handle">
                No tank has an open report. New reports show up here.
              </WorkshopNotice>
            ) : null}
          </Area>
        )}
      </div>
    </OpenUserContext.Provider>
  );
}
