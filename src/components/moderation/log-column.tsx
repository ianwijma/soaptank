'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { failureNotice } from '@/game/core/moderation-text';
import { logLine, stamp, type LogEntry } from '@/game/core/moderation-queue';
import { ModerationError } from '@/game/services/moderation-client';
import { queueCalls } from '@/game/services/moderation-calls';
import { Pill } from '../kit/kit';
import { useModeration } from './moderation-context';

/**
 * The log column (decision 135: it shows everything, newest first), the right half of the one area
 * that is everything about the tank (decision 96): the entries about this tank and its publisher.
 * More are asked for with "Show older" (the server pages the log).
 */
export function LogColumn({
  tankId,
  publisherId,
  reloadKey,
}: {
  /** Absent on a user's page: the entries about the account and its tanks. */
  tankId?: string;
  publisherId: string;
  /** A change of this reads the log again (an action was done). */
  reloadKey: number;
}) {
  const { client, lost } = useModeration();
  const [state, setState] = useState<{
    status: 'loading' | 'ready' | 'failed';
    items: LogEntry[];
    nextBefore: number | null;
    failure: string | null;
    more: boolean;
  }>({ status: 'loading', items: [], nextBefore: null, failure: null, more: false });
  // The newest ask wins: a page that comes in after the tank changed is dropped.
  const asked = useRef(0);

  const load = useCallback(
    (before?: number) => {
      const mine = ++asked.current;
      setState((s) => ({
        ...s,
        status: 'loading',
        more: before !== undefined,
        failure: null,
        // A fresh read starts empty, so one tank's log is never shown under another's name.
        items: before === undefined ? [] : s.items,
      }));
      queueCalls(client)
        .log({ tank: tankId, publisher: publisherId, before })
        .then(
          (page) => {
            if (mine !== asked.current) return;
            setState((s) => ({
              status: 'ready',
              items: before === undefined ? page.items : [...s.items, ...page.items],
              nextBefore: page.nextBefore,
              failure: null,
              more: false,
            }));
          },
          (error: unknown) => {
            if (mine !== asked.current || lost(error)) return;
            const kind = error instanceof ModerationError ? error.kind : 'unreachable';
            setState((s) => ({
              ...s,
              status: 'failed',
              failure: failureNotice(kind).title,
              more: false,
            }));
          },
        );
    },
    [client, lost, tankId, publisherId],
  );
  useEffect(() => load(), [load, reloadKey]);

  return (
    <aside
      className="mod-log kit-scroll"
      aria-label="Log"
      data-testid="moderation-log"
      data-status={state.status}
    >
      <h3 className="mod-eyebrow">
        {tankId === undefined
          ? 'Log · this user and their tanks'
          : 'Log · this tank and its publisher'}
      </h3>
      {state.items.length === 0 && state.status === 'ready' ? (
        <p className="mod-quiet" data-testid="moderation-log-empty">
          Nothing in the log yet.
        </p>
      ) : null}
      <ol className="mod-log-list">
        {state.items.map((entry) => {
          const line = logLine(entry);
          return (
            <li
              key={entry.id}
              className="mod-log-entry"
              data-tone={line.tone}
              data-action={entry.action}
              data-undone={entry.undone ? 'true' : undefined}
            >
              <p>
                <b>{line.actor}</b>{' '}
                {line.parts.map((part, i) =>
                  part.strong ? <b key={i}>{part.text}</b> : <span key={i}>{part.text}</span>,
                )}
              </p>
              {entry.note ? <p className="mod-log-note">“{entry.note}”</p> : null}
              {entry.undone ? <p className="mod-log-note">Undone by the owner.</p> : null}
              <time dateTime={new Date(entry.at).toISOString()}>{stamp(entry.at)}</time>
            </li>
          );
        })}
      </ol>
      {state.status === 'loading' ? (
        <p className="mod-quiet" role="status">
          Loading the log…
        </p>
      ) : null}
      {state.status === 'failed' ? (
        <p className="mod-problem" role="alert">
          {state.failure}.{' '}
          <button type="button" className="mod-link" onClick={() => load()}>
            Try again
          </button>
        </p>
      ) : null}
      {state.status === 'ready' && state.nextBefore !== null ? (
        <Pill
          className="mod-older"
          disabled={state.more}
          onClick={() => load(state.nextBefore ?? undefined)}
        >
          Show older
        </Pill>
      ) : null}
    </aside>
  );
}
