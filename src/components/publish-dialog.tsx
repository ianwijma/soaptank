'use client';
import { useMemo, useState } from 'react';
import type { AccountInfo } from '@/game/core/account-api';
import {
  PUBLISH_HANDLE_MAX,
  PUBLISH_NAME_MAX,
  PUBLISH_NOTE_MAX,
  handleProblem,
  nameProblem,
  noteProblem,
  publishSteps,
  rolesProblem,
  suggestedName,
  tidy,
  type PublishRoles,
  type PublishStep,
} from '@/game/core/publish';
import type { TankDesign } from '@/game/core/types';
import type { WorkshopCard } from '@/game/core/workshop-api';
import type { AccountClient } from '@/game/services/account-client';
import type { AccountSession } from '@/game/services/account-session';
import {
  codeForPublish,
  publishFailure,
  publishNewTank,
  publishNewVersion,
  type Published,
} from '@/game/services/account-publish';
import { useAccountState } from './account-layer';
import { Dialog } from './ui';
import { WorkshopTankCard } from './workshop/tank-card';
import './editor/editor.css';
import './account.css';

/**
 * Publish, in the editor (plan G3; mockup `publish.png`, variant B: three steps). The steps are
 * Handle (the first publish only, decision 121), Details (name, change note, the two role boxes
 * and the card as the workshop will show it) and Confirm (the terms statement; there is no "I
 * understand" tick, decision 124). A new version of one's own tank (`version`) has no handle step
 * and no name: the name is permanent (decision 109). Everything the server refuses is shown in the
 * words the server used (decision 137), on the step that holds the field. Not logged in, a banned
 * account and an unreachable workshop each get their own plain panel instead of the steps.
 */

export interface PublishTarget {
  /** The saved library tank being published. */
  design: TankDesign;
  /** Its tier, as the editor calculated it. */
  tier: number;
  /** Set when the player already published this tank: the next version goes to it. */
  version: { id: string; next: number; name: string } | null;
  /** The roles the tank was saved with (the Save step's boxes); both when none were ticked. */
  roles: PublishRoles;
}

const STEP_LABEL: Record<PublishStep, string> = {
  handle: 'Handle',
  details: 'Details',
  confirm: 'Confirm',
};

export function PublishDialog({
  session,
  client,
  target,
  onRoles,
  onPublished,
  onClose,
}: {
  session: AccountSession;
  client: Pick<AccountClient, 'request'>;
  target: PublishTarget;
  /** The player changed a role box here: the editor takes the same value into its Save step. */
  onRoles?: (roles: PublishRoles) => void;
  /** The version went out, for the roles the code was marked with (the boxes as they were then). */
  onPublished: (result: Published, roles: PublishRoles) => void;
  onClose: () => void;
}) {
  const { state } = useAccountState(session);
  const account = state.status === 'in' ? state.account : null;
  // While a publish is on its way the dialog cannot be closed: the answer would come to a screen
  // the player thinks they left, and a second press would publish the tank twice.
  const [busy, setBusy] = useState(false);
  return (
    <div className="vp-window account-window">
      <Dialog
        title="Publish"
        onClose={busy ? undefined : onClose}
        busy={busy}
        className="glass-dialog publish-dialog"
      >
        {account ? (
          account.banned ? (
            <Banned account={account} onClose={onClose} />
          ) : (
            <Steps
              key={account.id}
              session={session}
              account={account}
              client={client}
              target={target}
              onRoles={onRoles}
              busy={busy}
              setBusy={setBusy}
              onPublished={onPublished}
              onClose={onClose}
            />
          )
        ) : (
          <Needs session={session} status={state.status} onClose={onClose} />
        )}
      </Dialog>
    </div>
  );
}

/** Not logged in, checking, or the workshop out of reach: what to do instead of the steps. */
function Needs({
  session,
  status,
  onClose,
}: {
  session: AccountSession;
  status: AccountSession['state']['status'];
  onClose: () => void;
}) {
  const [offline, setOffline] = useState(false);
  if (status === 'checking')
    return (
      <p className="account-line" aria-live="polite">
        Checking your login…
      </p>
    );
  if (status === 'unreachable')
    return (
      <>
        <p className="account-line">The workshop cannot be reached right now.</p>
        <p>Your tank is safe in your library. You can publish it in a moment.</p>
        <div className="account-actions">
          <button type="button" className="editor-pill" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="editor-pill primary"
            onClick={() => void session.retry()}
          >
            Try again
          </button>
        </div>
      </>
    );
  return (
    <>
      <p className="account-line">Log in with Discord to publish this tank.</p>
      <p>
        Your tank stays in your library. After the login you come back to the editor and can press
        Publish again.
      </p>
      {offline ? (
        <p className="account-error" role="alert">
          Login is not available in this build.
        </p>
      ) : null}
      <div className="account-actions">
        <button type="button" className="editor-pill" onClick={onClose}>
          Not now
        </button>
        <button
          type="button"
          className="editor-pill primary"
          onClick={() => {
            if (!session.login()) setOffline(true);
          }}
        >
          Log in with Discord
        </button>
      </div>
    </>
  );
}

function Banned({ account, onClose }: { account: AccountInfo; onClose: () => void }) {
  return (
    <div className="account-banned" role="note" data-testid="publish-banned">
      <strong>Publishing is switched off for this account.</strong>
      <p>
        You can still play, browse, subscribe to tanks and keep your library. If you think this is a
        mistake, you can appeal in the Soap Tank Discord server.
      </p>
      <div className="account-actions">
        {account.appealUrl ? (
          <a
            className="editor-pill"
            href={account.appealUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Appeal on Discord
          </a>
        ) : null}
        <button type="button" className="editor-pill primary" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

function Counter({ text, max, form }: { text: string; max: number; form?: 'NFC' | 'NFKC' }) {
  // Counted as the server counts: in one normal form, spaces folded.
  const length = Array.from(tidy(text, form)).length;
  return (
    <span className="publish-count" data-over={length > max || undefined} aria-hidden="true">
      {length} / {max}
    </span>
  );
}

function Steps({
  session,
  account,
  client,
  target,
  onRoles,
  busy,
  setBusy,
  onPublished,
  onClose,
}: {
  session: AccountSession;
  account: AccountInfo;
  client: Pick<AccountClient, 'request'>;
  target: PublishTarget;
  onRoles?: (roles: PublishRoles) => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onPublished: (result: Published, roles: PublishRoles) => void;
  onClose: () => void;
}) {
  const { design, tier } = target;
  // A link that leads nowhere (the workshop does not know the tank any more) is let go of here:
  // the tank then goes out as a new one.
  const [detached, setDetached] = useState(false);
  // The account got its handle while this dialog was open (a first try whose answer was lost).
  const [handleSet, setHandleSet] = useState(false);
  const version = detached ? null : target.version;
  const isNew = version === null;
  const needsHandle = isNew && account.handle === null && !handleSet;
  const steps = publishSteps({ needsHandle });
  const [step, setStep] = useState<PublishStep>(() =>
    target.version === null && account.handle === null ? 'handle' : 'details',
  );
  const [handle, setHandle] = useState('');
  const [name, setName] = useState(() => suggestedName(design.name));
  const [note, setNote] = useState('');
  // The roles saved with the tank: the same value the Save step shows (decision 40).
  const [roles, setRoles] = useState<PublishRoles>(target.roles);
  const changeRoles = (next: PublishRoles) => {
    setRoles(next);
    // A choice with no role is refused here (Next stays off); the editor keeps the last valid one.
    if (next.enemy || next.player) onRoles?.(next);
  };
  const [error, setError] = useState('');

  const code = useMemo(() => {
    try {
      return codeForPublish(design, roles);
    } catch {
      return null;
    }
  }, [design, roles]);
  const card: WorkshopCard | null = useMemo(
    () =>
      code === null
        ? null
        : {
            id: 'preview',
            name: version?.name ?? (suggestedName(name) || 'Your tank'),
            publisher: { id: account.id, handle: account.handle ?? (handle.trim() || null) },
            version: version?.next ?? 1,
            code,
            tier,
            fromLevel: null,
            usableAsEnemy: roles.enemy,
            usableByPlayer: roles.player,
            uses: { total: 0, recent: 0 },
            createdAt: 0,
            updatedAt: 0,
          },
    [code, version, name, account, handle, tier, roles],
  );

  /** What stops the player leaving this step, in words (the server checks again). */
  function stepProblem(at: PublishStep): string | null {
    if (at === 'handle') return handleProblem(handle);
    if (at === 'details')
      return (isNew ? nameProblem(name) : null) ?? noteProblem(note) ?? rolesProblem(roles);
    return null;
  }
  const at = steps.indexOf(step);
  const problem = stepProblem(step);

  function go(to: PublishStep) {
    setError('');
    setStep(to);
  }

  async function publish() {
    if (code === null || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = version
        ? await publishNewVersion(client, version.id, { code, note })
        : await publishNewTank(client, {
            name,
            code,
            note,
            ...(needsHandle ? { handle } : {}),
          });
      onPublished(result, roles);
    } catch (failure) {
      const reason = publishFailure(failure, { onVersion: version !== null });
      setError(
        reason.kind === 'unreachable'
          ? // The tank may have gone through before the answer was lost: say where to look.
            `${reason.message} If your tank was published a moment ago, it is in the workshop under your name: look before you try again.`
          : reason.message,
      );
      if (reason.kind === 'gone') setDetached(true);
      if (reason.kind === 'handle-set') setHandleSet(true);
      if (reason.step && (reason.step === 'details' || steps.includes(reason.step)))
        setStep(reason.step);
      // The login ended or the account was banned while the dialog was open: the panel for that
      // takes over (the session asks who is logged in).
      if (reason.kind === 'login' || reason.kind === 'banned') void session.retry();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <ol className="publish-steps" aria-label="Steps">
        {steps.map((one, index) => (
          <li
            key={one}
            data-state={index < at ? 'done' : index === at ? 'now' : 'next'}
            aria-current={index === at ? 'step' : undefined}
          >
            <span className="publish-step-dot" aria-hidden="true">
              {index < at ? '✓' : index + 1}
            </span>
            {STEP_LABEL[one]}
          </li>
        ))}
      </ol>

      {step === 'handle' ? (
        <>
          <p className="account-line">
            Choose the name that goes on your tanks. You do this once, the first time you publish.
          </p>
          <label className="publish-field">
            <span className="publish-label">Your public handle</span>
            <span className="editor-field glass-field">
              <input
                type="text"
                aria-label="Your public handle"
                value={handle}
                autoFocus
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setHandle(event.target.value)}
              />
              <Counter text={handle} max={PUBLISH_HANDLE_MAX} form="NFKC" />
            </span>
          </label>
          <p>Shown on every tank you publish and on your page. Your Discord name stays private.</p>
        </>
      ) : null}

      {step === 'details' ? (
        <>
          {isNew ? (
            <label className="publish-field">
              <span className="publish-label">Tank name</span>
              <span className="editor-field glass-field">
                <input
                  type="text"
                  aria-label="Tank name"
                  value={name}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => setName(event.target.value)}
                />
                <Counter text={name} max={PUBLISH_NAME_MAX} />
              </span>
              <small>The name belongs to the tank. It can never be changed.</small>
            </label>
          ) : (
            <p className="account-line">
              New version of <strong>{version.name}</strong>. A tank keeps its name.
            </p>
          )}
          <label className="publish-field">
            <span className="publish-label">Change note (optional)</span>
            <span className="editor-field glass-field">
              <input
                type="text"
                aria-label="Change note"
                value={note}
                placeholder="What is new in this version?"
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setNote(event.target.value)}
              />
              <Counter text={note} max={PUBLISH_NOTE_MAX} />
            </span>
          </label>
          <fieldset className="publish-roles">
            <legend className="publish-label">Who can use this tank</legend>
            <label>
              <input
                type="checkbox"
                checked={roles.enemy}
                onChange={(event) => changeRoles({ ...roles, enemy: event.target.checked })}
              />
              Usable as an enemy
            </label>
            <label>
              <input
                type="checkbox"
                checked={roles.player}
                onChange={(event) => changeRoles({ ...roles, player: event.target.checked })}
              />
              Usable by the player
            </label>
          </fieldset>
          <p className="publish-version">
            This will be <strong>v{version?.next ?? 1}</strong>.
          </p>
          <span className="publish-label">Its card in the workshop</span>
          <div className="publish-card" data-testid="publish-card">
            {card ? (
              <WorkshopTankCard card={card} />
            ) : (
              <p className="account-error">This tank cannot be turned into a code yet.</p>
            )}
          </div>
        </>
      ) : null}

      {step === 'confirm' ? (
        <>
          <div className="publish-terms" data-testid="publish-terms">
            <strong>What you agree to</strong>
            <span className="publish-placeholder">Placeholder terms</span>
            <ul>
              <li>
                A published tank stays published. You can hide it: it is then reached only by its
                link, and people who subscribed keep it.
              </li>
              <li>Others may copy your tank, change it and publish it as their own.</li>
              <li>
                A moderator can remove a tank after a report. Nothing is erased: you can ask to have
                it restored.
              </li>
              <li>The final terms come with the public launch.</li>
            </ul>
          </div>
          <p className="publish-version">
            {version ? (
              <>
                Publishing <strong>{version.name}</strong> as <strong>v{version.next}</strong>
              </>
            ) : (
              <>
                Publishing <strong>{suggestedName(name)}</strong> as <strong>v1</strong>
              </>
            )}
            {needsHandle ? (
              <>
                {' '}
                under the handle <strong>{tidy(handle, 'NFKC')}</strong>
              </>
            ) : account.handle ? (
              <>
                {' '}
                under <strong>{account.handle}</strong>
              </>
            ) : null}
            .
          </p>
        </>
      ) : null}

      <div className="publish-footer">
        {error ? (
          <p className="account-error" role="alert" data-testid="publish-error">
            {error}
          </p>
        ) : null}
        {!error && problem && step !== 'confirm' ? (
          <p className="publish-hint" role="status">
            {problem}
          </p>
        ) : null}

        <div className="account-actions">
          {at > 0 ? (
            <button
              type="button"
              className="editor-pill"
              disabled={busy}
              onClick={() => go(steps[at - 1]!)}
            >
              Back
            </button>
          ) : (
            <button type="button" className="editor-pill" disabled={busy} onClick={onClose}>
              Cancel
            </button>
          )}
          {step === 'confirm' ? (
            <button
              type="button"
              className="editor-pill primary"
              disabled={busy || code === null}
              onClick={() => void publish()}
            >
              {busy ? 'Publishing…' : version ? 'Publish version' : 'Publish'}
            </button>
          ) : (
            <button
              type="button"
              className="editor-pill primary"
              disabled={problem !== null}
              onClick={() => go(steps[at + 1]!)}
            >
              Next
            </button>
          )}
        </div>
      </div>
    </>
  );
}
