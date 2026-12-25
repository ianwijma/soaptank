'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { actionProblem, failureNotice } from '@/game/core/moderation-text';
import { personName, reasonLabel, stamp, timeAgo } from '@/game/core/moderation-queue';
import {
  OUTCOME_LABEL,
  dismissedNote,
  outcomeOf,
  userChips,
  type UserBanRow,
  type UserView,
} from '@/game/core/moderation-user';
import { ModerationError } from '@/game/services/moderation-client';
import { ownerCalls, queueCalls, userCalls } from '@/game/services/moderation-calls';
import { Pill } from '../kit/kit';
import { Area } from './area';
import { LogColumn } from './log-column';
import { useModeration } from './moderation-context';
import { PeriodDialog } from './period-dialog';
import { ReasonDialog } from './reason-dialog';
import { UserPill } from './user-pill';

/** Which action's window is open: the ban id is for removing that ban. */
type Asking =
  | { kind: 'ban' | 'unban' | 'block' | 'unblock' | 'erase' | 'undo-period' }
  | { kind: 'remove-ban'; ban: UserBanRow }
  | null;

/**
 * One user (decisions 96, 117, 136, 138, 141, 142), in the place of the tank's report: their name,
 * the chips (how many tanks of theirs were removed, whether and how long ago they were banned),
 * what can be done about them (dismiss all their open reports, take away or give back the ability
 * to report, ban, unban; the owner can remove an unjustified ban), their removed tanks and their
 * past reports, and, beside them, the log of the account and its tanks. The server decides each
 * action; a ban needs a written reason, the other reasons may be left out.
 */
export function UserPage({
  userId,
  owner,
  onBack,
  onChanged,
}: {
  userId: string;
  /** The owner alone may remove a ban. */
  owner: boolean;
  /** Back to the tank (or the inbox, on a phone). */
  onBack: () => void;
  /** The queue may have changed (reports were dismissed, an account was banned). */
  onChanged: () => void;
}) {
  const { client, lost } = useModeration();
  const calls = useMemo(() => userCalls(client), [client]);
  const banCall = useMemo(() => queueCalls(client).ban, [client]);
  const ownerOnly = useMemo(() => ownerCalls(client), [client]);
  const [view, setView] = useState<UserView | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [failure, setFailure] = useState<string | null>(null);
  // Asking again helps only when the server may answer differently.
  const [retry, setRetry] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [asking, setAsking] = useState<Asking>(null);
  const [working, setWorking] = useState(false);
  const [reload, setReload] = useState(0);
  const asked = useRef(0);
  const changed = useRef(onChanged);
  changed.current = onChanged;

  useEffect(() => {
    const mine = ++asked.current;
    setStatus('loading');
    calls.user(userId).then(
      (answer) => {
        if (mine !== asked.current) return;
        setView(answer);
        setStatus('ready');
      },
      (error: unknown) => {
        if (mine !== asked.current || lost(error)) return;
        const kind = error instanceof ModerationError ? error.kind : 'unreachable';
        setFailure(failureNotice(kind).title);
        setRetry(kind !== 'forbidden' && kind !== 'not-found');
        setStatus('failed');
      },
    );
  }, [calls, userId, reload, lost]);

  /** Runs an action; the answer is the problem to show, or null once it worked. */
  const run = useCallback(
    async function run<T>(
      act: () => Promise<T>,
      done: string | ((answer: T) => string),
    ): Promise<string | null> {
      // What the last action said is old now.
      setNote(null);
      setProblem(null);
      let answer: T;
      try {
        answer = await act();
      } catch (error) {
        // The shell takes the page away when access is gone; if it did not, say it was not done.
        if (lost(error)) return 'Your access changed, so this was not done. Try again.';
        const kind = error instanceof ModerationError ? error.kind : 'unreachable';
        const code = error instanceof ModerationError ? error.code : null;
        // The user is not as the page showed them: read them again.
        if (kind === 'conflict' || kind === 'not-found') setReload((n) => n + 1);
        // On this page "already removed" can only be a ban.
        return code === 'already_removed'
          ? 'This ban was removed already.'
          : actionProblem(kind, code);
      }
      setNote(typeof done === 'function' ? done(answer) : done);
      setReload((n) => n + 1);
      changed.current();
      return null;
    },
    [lost],
  );

  const back = (
    <Pill className="mod-back-user" onClick={onBack}>
      Back
    </Pill>
  );

  if (!view)
    return (
      <Area data-testid="moderation-user">
        <div className="mod-detail kit-scroll">
          {back}
          {status === 'failed' ? (
            <p className="mod-problem" role="alert" data-testid="user-failed">
              {failure}.{' '}
              {retry ? (
                <button type="button" className="mod-link" onClick={() => setReload((n) => n + 1)}>
                  Try again
                </button>
              ) : null}
            </p>
          ) : (
            <p className="mod-quiet" role="status">
              Loading the user…
            </p>
          )}
        </div>
      </Area>
    );

  const { account } = view;
  const name = personName(account);
  const now = Date.now();
  const chips = userChips(view, now);
  const shownProblem =
    problem ?? (status === 'failed' ? `${failure}. What is shown may be out of date.` : null);
  const banned = view.ban !== null;
  const blocked = account.reportBlockedAt !== null;

  /** An action of the owner without a window: the problem, if any, is shown on the page. */
  async function ownerAction(act: () => Promise<unknown>, done: string) {
    setWorking(true);
    setNote(null);
    setProblem(await run(act, done));
    setWorking(false);
  }

  async function dismissAll() {
    setWorking(true);
    setProblem(
      await run(
        () => calls.dismissReports(account.id),
        (done) => dismissedNote(name, done),
      ),
    );
    setWorking(false);
  }

  return (
    <>
      <Area data-testid="moderation-user" data-user-id={account.id}>
        <div className="mod-detail kit-scroll">
          {back}
          <p className="mod-eyebrow">Everything about this user</p>
          <header className="mod-head">
            <h2 data-testid="user-name">{name}</h2>
            <p className="mod-head-line">
              <span className="mod-quiet">
                {account.deleted ? 'Account deleted' : `Joined ${stamp(account.createdAt)}`}
                {account.role === 'moderator' ? ' · moderator' : ''}
              </span>
            </p>
          </header>

          <ul className="mod-chips" aria-label="History" data-testid="user-chips">
            {chips.map((chip) => (
              <li
                key={chip.key}
                className="mod-chip"
                data-tone={chip.tone}
                data-testid={`chip-${chip.key}`}
              >
                {chip.text}
              </li>
            ))}
          </ul>

          {view.ban ? (
            <p className="mod-state" data-tone="danger" data-testid="user-ban">
              Banned {timeAgo(now, view.ban.givenAt)}
              {view.ban.givenBy ? (
                <>
                  {' '}
                  by <b>{personName(view.ban.givenBy)}</b>
                </>
              ) : null}
              {view.ban.reason ? <>: “{view.ban.reason}”</> : '.'}
            </p>
          ) : null}
          {blocked ? (
            <p className="mod-state" data-tone="warn" data-testid="user-blocked">
              May not report since {timeAgo(now, account.reportBlockedAt ?? now)}.
            </p>
          ) : null}

          {note ? (
            <p className="mod-flash" role="status" data-testid="user-note">
              {note}
            </p>
          ) : null}
          {shownProblem ? (
            <p className="mod-problem" role="alert" data-testid="user-problem">
              {shownProblem}
            </p>
          ) : null}

          <div className="mod-actions mod-actions-user">
            <Pill
              data-testid="action-dismiss-all"
              disabled={working || view.reports.counts.open === 0}
              onClick={dismissAll}
            >
              Dismiss all open reports
              {view.reports.counts.open > 0 ? ` (${view.reports.counts.open})` : ''}
            </Pill>
            <Pill
              data-testid={blocked ? 'action-unblock' : 'action-block'}
              disabled={working || (account.deleted && !blocked)}
              onClick={() => setAsking({ kind: blocked ? 'unblock' : 'block' })}
            >
              {blocked ? 'Let them report again' : 'Block reports'}
            </Pill>
            {banned ? (
              <Pill
                data-testid="action-unban"
                disabled={working}
                onClick={() => setAsking({ kind: 'unban' })}
              >
                Unban {name}
              </Pill>
            ) : (
              <Pill
                tone="danger"
                data-testid="action-ban-user"
                disabled={working || account.deleted}
                title={account.deleted ? 'This account was deleted.' : undefined}
                onClick={() => setAsking({ kind: 'ban' })}
              >
                Ban {name}
              </Pill>
            )}
          </div>

          {owner ? (
            <div className="mod-actions mod-actions-user" data-testid="owner-actions">
              {account.role === 'moderator' ? (
                <>
                  <Pill
                    data-testid="action-remove-moderator"
                    disabled={working}
                    onClick={() =>
                      ownerAction(
                        () => ownerOnly.removeModerator(account.id),
                        `${name} is not a moderator any more.`,
                      )
                    }
                  >
                    Remove as moderator
                  </Pill>
                </>
              ) : (
                <Pill
                  data-testid="action-appoint"
                  disabled={working || account.deleted}
                  title={account.deleted ? 'This account was deleted.' : undefined}
                  onClick={() =>
                    ownerAction(() => ownerOnly.appoint(account.id), `${name} is a moderator now.`)
                  }
                >
                  Appoint as moderator
                </Pill>
              )}
              {/* Any account: a moderator who was removed is the one whose work needs undoing most. */}
              <Pill
                data-testid="action-undo-period"
                disabled={working}
                onClick={() => setAsking({ kind: 'undo-period' })}
              >
                {account.role === 'moderator' ? 'Undo their period…' : 'Undo what they did…'}
              </Pill>
              <Pill
                tone="danger"
                data-testid="action-erase"
                disabled={working}
                onClick={() => setAsking({ kind: 'erase' })}
              >
                Erase this account…
              </Pill>
            </div>
          ) : null}

          <h3 className="mod-eyebrow" data-testid="user-removed-title">
            Removed tanks · {view.chips.removedTanks}
          </h3>
          {view.removedTanks.length < view.chips.removedTanks ? (
            <p className="mod-quiet" data-testid="user-removed-cut">
              Showing the newest {view.removedTanks.length}.
            </p>
          ) : null}
          {view.removedTanks.length === 0 ? (
            <p className="mod-quiet" data-testid="user-removed-empty">
              None of their tanks was removed.
            </p>
          ) : (
            <ul className="mod-reports">
              {view.removedTanks.map((tank) => (
                <li
                  key={tank.entryId}
                  className="mod-report mod-report-block"
                  data-testid="user-removed"
                >
                  <span className="mod-report-who">{tank.name ?? 'A tank that is gone'}</span>
                  <span className="mod-quiet">
                    removed by {personName(tank.removedBy)}, {timeAgo(now, tank.removedAt)}
                  </span>
                  {tank.reason ? <span className="mod-report-note">“{tank.reason}”</span> : null}
                  {owner ? (
                    <Pill
                      className="mod-small"
                      data-testid="action-restore"
                      disabled={working}
                      onClick={() =>
                        ownerAction(
                          () => ownerOnly.restoreTank(tank.tankId),
                          `Restored ${tank.name ?? 'the tank'}.`,
                        )
                      }
                    >
                      Restore this tank
                    </Pill>
                  ) : null}
                </li>
              ))}
            </ul>
          )}

          <h3 className="mod-eyebrow" data-testid="user-reports-title">
            Reports they filed · {view.reports.counts.total}
            {view.reports.counts.total > 0
              ? ` (${view.reports.counts.open} open, ${view.reports.counts.confirmed} confirmed, ${view.reports.counts.dismissed} dismissed)`
              : ''}
          </h3>
          {view.reports.items.length > 0 &&
          view.reports.items.length < view.reports.counts.total ? (
            <p className="mod-quiet" data-testid="user-reports-cut">
              Showing the newest {view.reports.items.length}.
            </p>
          ) : null}
          {view.reports.items.length === 0 ? (
            <p className="mod-quiet" data-testid="user-reports-empty">
              They filed no reports you may see.
            </p>
          ) : (
            <ul className="mod-reports">
              {view.reports.items.map((report) => (
                <li key={report.id} className="mod-report" data-testid="user-report">
                  <span className="mod-report-who">{report.tank.name}</span>
                  <span className="mod-quiet">
                    by <UserPill person={report.tank.publisher} />
                  </span>
                  <span className="mod-reason-pill">{reasonLabel(report.reason)}</span>
                  <span className="mod-outcome" data-outcome={outcomeOf(report)}>
                    {OUTCOME_LABEL[outcomeOf(report)]}
                  </span>
                  <time className="mod-quiet" dateTime={new Date(report.filedAt).toISOString()}>
                    {timeAgo(now, report.filedAt)}
                  </time>
                </li>
              ))}
            </ul>
          )}

          {view.bans.length > 0 ? (
            <>
              <h3 className="mod-eyebrow">Bans</h3>
              <ul className="mod-reports">
                {view.bans.map((ban) => (
                  <li
                    key={ban.id}
                    className="mod-report mod-report-block"
                    data-testid="user-ban-row"
                  >
                    <span className="mod-report-who">
                      {ban.endedAt === null ? 'In force' : 'Ended'} · given {stamp(ban.givenAt)}
                      {ban.givenBy ? ` by ${personName(ban.givenBy)}` : ''}
                    </span>
                    {ban.endedAt !== null ? (
                      <span className="mod-quiet">
                        ended {stamp(ban.endedAt)}
                        {ban.endedBy ? ` by ${personName(ban.endedBy)}` : ''}
                      </span>
                    ) : null}
                    {ban.reason ? <span className="mod-report-note">“{ban.reason}”</span> : null}
                    {owner ? (
                      <Pill
                        tone="danger"
                        className="mod-small"
                        data-testid="action-remove-ban"
                        disabled={working}
                        onClick={() => setAsking({ kind: 'remove-ban', ban })}
                      >
                        Remove this ban
                      </Pill>
                    ) : null}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>

        <LogColumn publisherId={account.id} reloadKey={reload} />
      </Area>

      {asking?.kind === 'ban' ? (
        <ReasonDialog
          danger
          title={`Ban ${name}`}
          intro={`${name} can no longer publish or report. Playing and browsing stay. Write why.`}
          confirmLabel={`Ban ${name}`}
          onCancel={() => setAsking(null)}
          onConfirm={async (reason) => {
            const refused = await run(() => banCall(account.id, reason), `Banned ${name}.`);
            if (refused === null) setAsking(null);
            return refused;
          }}
        />
      ) : null}
      {asking?.kind === 'unban' ? (
        <ReasonDialog
          optional
          title={`Unban ${name}`}
          intro={`${name} may publish and report again.`}
          confirmLabel={`Unban ${name}`}
          onCancel={() => setAsking(null)}
          onConfirm={async (reason) => {
            const refused = await run(() => calls.unban(account.id, reason), `Unbanned ${name}.`);
            if (refused === null) setAsking(null);
            return refused;
          }}
        />
      ) : null}
      {asking?.kind === 'block' ? (
        <ReasonDialog
          optional
          title={`Block the reports of ${name}`}
          intro={`${name} can no longer report tanks. Nothing else changes, and a ban stays possible.`}
          confirmLabel="Block reports"
          onCancel={() => setAsking(null)}
          onConfirm={async (reason) => {
            const refused = await run(
              () => calls.blockReports(account.id, reason),
              `${name} may not report any more.`,
            );
            if (refused === null) setAsking(null);
            return refused;
          }}
        />
      ) : null}
      {asking?.kind === 'unblock' ? (
        <ReasonDialog
          optional
          title={`Let ${name} report again`}
          intro={`${name} may report tanks again.`}
          confirmLabel="Let them report"
          onCancel={() => setAsking(null)}
          onConfirm={async (reason) => {
            const refused = await run(
              () => calls.unblockReports(account.id, reason),
              `${name} may report again.`,
            );
            if (refused === null) setAsking(null);
            return refused;
          }}
        />
      ) : null}
      {asking?.kind === 'erase' ? (
        <ReasonDialog
          optional
          title={`Erase ${name}`}
          intro="Erase the account because the person asked for it through Discord. The Discord id is wiped, the account cannot come back, and its tanks stay under “deleted user”."
          confirmLabel="Erase account"
          danger
          typeToConfirm={account.handle ?? 'erase'}
          onCancel={() => setAsking(null)}
          onConfirm={async (reason) => {
            const refused = await run(
              () => ownerOnly.erase(account.id, reason),
              `Erased the account of ${name}.`,
            );
            if (refused === null) setAsking(null);
            return refused;
          }}
        />
      ) : null}
      {asking?.kind === 'undo-period' ? (
        <PeriodDialog
          title={`Undo what ${name} did`}
          onCancel={() => setAsking(null)}
          onConfirm={async (from, to) => {
            const refused = await run(
              () => ownerOnly.undoPeriod(account.id, from, to),
              (done) =>
                `Undid ${done.undone} ${done.undone === 1 ? 'entry' : 'entries'}; ${done.restoredTanks} ${
                  done.restoredTanks === 1 ? 'tank' : 'tanks'
                } restored.`,
            );
            if (refused === null) setAsking(null);
            return refused;
          }}
        />
      ) : null}
      {asking?.kind === 'remove-ban' ? (
        <ReasonDialog
          optional
          danger
          title="Remove this ban"
          intro="A ban that was not justified disappears from the profile and from the chips. The log keeps its lines."
          confirmLabel="Remove ban"
          onCancel={() => setAsking(null)}
          onConfirm={async (reason) => {
            const ban = asking.ban;
            const refused = await run(() => calls.removeBan(ban.id, reason), 'Removed the ban.');
            if (refused === null) setAsking(null);
            return refused;
          }}
        />
      ) : null}
    </>
  );
}
