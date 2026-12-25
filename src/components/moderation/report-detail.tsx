'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { failureNotice, actionProblem } from '@/game/core/moderation-text';
import {
  personName,
  reasonLabel,
  timeAgo,
  type OpenReport,
  type QueueVersion,
  type TankView,
} from '@/game/core/moderation-queue';
import { cardWeaponLines, usesText } from '@/game/core/workshop-card';
import { ModerationError } from '@/game/services/moderation-client';
import { queueCalls } from '@/game/services/moderation-calls';
import { workshop } from '@/game/services/workshop-client';
import { Chip, Pill, Well } from '../kit/kit';
import { TankPreview } from '../tank-preview';
import { useCardDesign } from '../workshop/use-card-design';
import { Area } from './area';
import { LogColumn } from './log-column';
import { useModeration } from './moderation-context';
import { ReasonDialog } from './reason-dialog';
import { UserPill } from './user-pill';

/** The square the tank is drawn in, in pixels. */
const PICTURE_SIZE = 150;

/** What the public workshop adds to the moderation answer: the level and the uses. */
interface PublicFacts {
  fromLevel: number | null;
  uses: { total: number; recent: number };
}

/**
 * The public page of this tank at this version, for what the moderation answer has not: the level
 * from which it can be used and its uses. It is a plain public read; a failure shows a dash and
 * never stops the moderator (the tank can still be judged by its drawing and its weapons).
 */
function usePublicFacts(tankId: string, version: number): PublicFacts | null {
  const [facts, setFacts] = useState<{ key: string; facts: PublicFacts | null } | null>(null);
  const key = `${tankId}/${version}`;
  useEffect(() => {
    let current = true;
    workshop()
      .tank(tankId, version)
      .then(
        (tank) => {
          if (current)
            setFacts({ key, facts: { fromLevel: tank.version.fromLevel, uses: tank.uses } });
        },
        () => {
          if (current) setFacts({ key, facts: null });
        },
      );
    return () => {
      current = false;
    };
  }, [tankId, version, key]);
  return facts?.key === key ? facts.facts : null;
}

/** Which action's window is open. */
type Asking = 'remove' | 'ban' | null;

/**
 * Everything about the chosen tank (mockup `moderation.png`, decisions 96, 131, 133, 134): the tank
 * drawn live from its code with its facts, who reported it and why, the three actions, and, beside
 * them, the log: one area, the right half of the page. "Open" shows the tank's workshop page in a
 * new tab. Remove and ban need a written reason; dismissing does not.
 */
export function ReportDetail({
  tankId,
  onChanged,
  onBack,
}: {
  tankId: string;
  /** The queue changed (a tank was handled, or the list is out of date): read it again. */
  onChanged: (flash: string | null, shown: boolean) => void;
  /** Phone: back to the inbox. */
  onBack: () => void;
}) {
  const { client, lost } = useModeration();
  const calls = useMemo(() => queueCalls(client), [client]);
  const [view, setView] = useState<TankView | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [failure, setFailure] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState<Asking>(null);
  const [working, setWorking] = useState(false);
  const [reload, setReload] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const asked = useRef(0);
  // The queue's own "read again", which is a new function each render.
  const changed = useRef(onChanged);
  changed.current = onChanged;
  // Whether this tank is still the one on show (the moderator may open another while an action runs).
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    const mine = ++asked.current;
    setStatus('loading');
    setView((v) => (v?.tank.id === tankId ? v : null));
    calls.tank(tankId).then(
      (answer) => {
        if (mine !== asked.current) return;
        setView(answer);
        setStatus('ready');
      },
      (error: unknown) => {
        if (mine !== asked.current || lost(error)) return;
        const kind = error instanceof ModerationError ? error.kind : 'unreachable';
        setFailure(failureNotice(kind).title);
        setStatus('failed');
        // A tank that is not there any more (or may not be handled) is not in the queue either.
        if (kind === 'not-found' || kind === 'forbidden') changed.current(null, true);
      },
    );
  }, [calls, tankId, reload, lost]);
  // Another tank: its own version and no problem of the last one. (A read again of the same tank
  // keeps the problem, which is often why it is read again.)
  useEffect(() => {
    setPicked(null);
    setProblem(null);
  }, [tankId]);

  const shown: QueueVersion | undefined = view
    ? (view.versions.find((v) => v.version === picked) ?? newest(view.versions))
    : undefined;
  const design = useCardDesign(shown?.code ?? '');
  const publicFacts = usePublicFacts(tankId, shown?.version ?? 0);
  const now = Date.now();

  /** Runs an action; the answer is the problem to show, or null once it worked. */
  const run = useCallback(
    async (act: () => Promise<unknown>, flash: string): Promise<string | null> => {
      try {
        await act();
      } catch (error) {
        // The shell takes the page away when access is gone; if it did not (the next ask says the
        // account is still allowed), the window must not say the action worked.
        if (lost(error)) return 'Your access changed, so this was not done. Try again.';
        const kind = error instanceof ModerationError ? error.kind : 'unreachable';
        const code = error instanceof ModerationError ? error.code : null;
        const problem = actionProblem(kind, code);
        // The list is out of date: it is read again (the tank leaves it if it was handled), and
        // the inbox says what happened, as this tank may not be on show any more.
        if (code === 'already_banned') {
          // The tank itself is as it was; only the account is.
          if (alive.current) setReload((n) => n + 1);
        } else if (kind === 'conflict' || kind === 'not-found') {
          changed.current(problem, alive.current);
          if (alive.current) setReload((n) => n + 1);
        }
        return problem;
      }
      changed.current(flash, alive.current);
      return null;
    },
    [lost],
  );

  if (status === 'failed' && !view)
    return (
      <Area data-testid="moderation-detail">
        <div className="mod-detail kit-scroll">
          <Pill className="mod-back" onClick={onBack}>
            Back to the inbox
          </Pill>
          <p className="mod-problem" role="alert">
            {failure}.{' '}
            <button type="button" className="mod-link" onClick={() => setReload((n) => n + 1)}>
              Try again
            </button>
          </p>
        </div>
      </Area>
    );
  if (!view || !shown)
    return (
      <Area data-testid="moderation-detail">
        <div className="mod-detail kit-scroll">
          <p className="mod-quiet" role="status">
            Loading the tank…
          </p>
        </div>
      </Area>
    );

  const { tank } = view;
  // A read again that failed leaves the old answer on screen: say so, not only the action's problem.
  const shownProblem =
    problem ?? (status === 'failed' ? `${failure}. What is shown may be out of date.` : null);
  const publisher = personName(tank.publisher);
  const reportsText = `${view.openReports.length} ${view.openReports.length === 1 ? 'report' : 'reports'}`;
  const weapons = design ? cardWeaponLines(design) : null;
  const roles = [shown.usableByPlayer ? 'Player' : null, shown.usableAsEnemy ? 'Enemy' : null]
    .filter(Boolean)
    .join(' and ');

  return (
    <>
      <Area data-testid="moderation-detail" data-tank-id={tank.id}>
        <div className="mod-detail kit-scroll">
          <Pill className="mod-back" onClick={onBack}>
            Back to the inbox
          </Pill>
          <p className="mod-eyebrow">Everything about this tank</p>
          <header className="mod-head">
            <h2 data-testid="detail-name">{tank.name}</h2>
            <p className="mod-head-line">
              <span className="mod-publisher" data-testid="detail-publisher">
                published by <UserPill person={tank.publisher} />
              </span>
              <span className="mod-quiet">
                v{view.tank.latestVersion} · Tier {shown.tier}
              </span>
            </p>
          </header>

          <div className="mod-tank">
            <Well className="mod-picture">
              {design ? (
                <TankPreview tank={design} size={PICTURE_SIZE} />
              ) : (
                <span
                  className="mod-blank"
                  role={design === null ? 'img' : undefined}
                  aria-label={design === null ? 'This tank cannot be drawn' : undefined}
                >
                  {design === null ? '?' : ''}
                </span>
              )}
              <Pill
                as="a"
                className="mod-open"
                href={`/workshop/tank/${encodeURIComponent(tank.id)}${shown.version === tank.latestVersion ? '' : `/version/${shown.version}`}`}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="detail-open"
              >
                Open
              </Pill>
            </Well>
            <Well as="dl" className="mod-facts">
              <div>
                <dt>Tier</dt>
                <dd>{shown.tier}</dd>
              </div>
              <div>
                <dt>Marked for</dt>
                <dd>{roles || '—'}</dd>
              </div>
              <div>
                <dt>Usable from</dt>
                <dd data-testid="fact-level">
                  {publicFacts === null
                    ? '—'
                    : publicFacts.fromLevel === null
                      ? 'enemies only'
                      : `level ${publicFacts.fromLevel}`}
                </dd>
              </div>
              <div>
                <dt>Uses overall</dt>
                <dd data-testid="fact-uses">
                  {publicFacts === null ? '—' : usesText(publicFacts.uses.total)}
                </dd>
              </div>
              <div>
                <dt>Last 30 days</dt>
                <dd>{publicFacts === null ? '—' : usesText(publicFacts.uses.recent)}</dd>
              </div>
              {weapons
                ? weapons.slice(0, 2).map((line) => (
                    <div key={line.label}>
                      <dt>{line.label}</dt>
                      <dd>{line.text}</dd>
                    </div>
                  ))
                : null}
            </Well>
          </div>

          {view.versions.length > 1 ? (
            <div className="mod-versions" role="group" aria-label="Version shown">
              {[...view.versions].reverse().map((v) => (
                <Chip
                  key={v.version}
                  className="mod-version"
                  on={v.version === shown.version}
                  onClick={() => setPicked(v.version)}
                >
                  v{v.version}
                </Chip>
              ))}
            </div>
          ) : null}
          {shown.changeNote ? <p className="mod-quiet">Change note: “{shown.changeNote}”</p> : null}

          <h3 className="mod-eyebrow" data-testid="detail-reports-title">
            {reportsText}. A report alone removes nothing.
          </h3>
          <ul className="mod-reports">
            {view.openReports.map((report) => (
              <ReportRow key={report.id} report={report} now={now} />
            ))}
          </ul>

          {shownProblem ? (
            <p className="mod-problem" role="alert" data-testid="detail-problem">
              {shownProblem}
            </p>
          ) : null}
          <div className="mod-actions">
            <Pill
              tone="danger"
              data-testid="action-remove"
              disabled={working || view.openReports.length === 0}
              onClick={() => setAsking('remove')}
            >
              Remove tank
            </Pill>
            <Pill
              data-testid="action-dismiss"
              disabled={working || view.openReports.length === 0}
              onClick={async () => {
                setWorking(true);
                setProblem(
                  await run(() => calls.dismiss(tank.id), `Dismissed the reports on ${tank.name}.`),
                );
                setWorking(false);
              }}
            >
              Dismiss reports
            </Pill>
            <Pill
              tone="danger"
              data-testid="action-ban"
              disabled={working || tank.publisher.handle === null}
              title={tank.publisher.handle === null ? 'This account was deleted.' : undefined}
              onClick={() => setAsking('ban')}
            >
              Ban {publisher}
            </Pill>
          </div>
        </div>

        <LogColumn tankId={tank.id} publisherId={tank.publisher.id} reloadKey={reload} />
      </Area>

      {asking === 'remove' ? (
        <ReasonDialog
          danger
          title={`Remove ${tank.name}`}
          intro={`The tank leaves the workshop and its ${reportsText} are confirmed. Write why.`}
          confirmLabel="Remove tank"
          onCancel={() => setAsking(null)}
          onConfirm={async (reason) => {
            const refused = await run(() => calls.remove(tank.id, reason), `Removed ${tank.name}.`);
            if (refused === null) setAsking(null);
            return refused;
          }}
        />
      ) : null}
      {asking === 'ban' ? (
        <ReasonDialog
          danger
          title={`Ban ${publisher}`}
          intro={`${publisher} can no longer publish or report. Playing and browsing stay. Write why.`}
          confirmLabel={`Ban ${publisher}`}
          onCancel={() => setAsking(null)}
          onConfirm={async (reason) => {
            const refused = await run(
              () => calls.ban(tank.publisher.id, reason),
              `Banned ${publisher}.`,
            );
            if (refused === null) setAsking(null);
            return refused;
          }}
        />
      ) : null}
    </>
  );
}

/** The newest version of a list (the highest number). */
function newest(versions: QueueVersion[]): QueueVersion | undefined {
  return versions.reduce<QueueVersion | undefined>(
    (best, v) => (best === undefined || v.version > best.version ? v : best),
    undefined,
  );
}

/** One open report: who, which reason, which version and how long ago. */
function ReportRow({ report, now }: { report: OpenReport; now: number }) {
  return (
    <li className="mod-report" data-testid="detail-report">
      <span className="mod-report-who">
        <UserPill person={report.reporter} />
      </span>
      <span className="mod-reason-pill">{reasonLabel(report.reason)}</span>
      {report.version !== null ? <span className="mod-quiet">v{report.version}</span> : null}
      <time className="mod-quiet" dateTime={new Date(report.createdAt).toISOString()}>
        {timeAgo(now, report.createdAt)}
      </time>
    </li>
  );
}
