'use client';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { PROFILE_NAME_MAX } from '@/game/core/profile-validation';
import type { AccountSession } from '@/game/services/account-session';
import { Dialog } from './ui';
import './editor/editor.css';
import './account.css';

/**
 * The account, in the window beside the stage (real pixels, like the version picker and the
 * editor): a small glass pill in the corner of the menu that says who is logged in, and the
 * dialog behind it. Logged out it offers the Discord login; logged in it shows the account, a
 * banned account's reason and the way to appeal (decision 15), and Log out. Everything is in the
 * game's lighter look: glass pills (`.editor-pill`), no dark box.
 *
 * The game plays the same without any of it: nothing here asks the network (`AccountSession`
 * does, and only for a player who logged in on this device).
 */

export function useAccountState(session: AccountSession) {
  useSyncExternalStore(
    session.subscribe,
    () => session.state,
    () => session.state,
  );
  return { state: session.state, error: session.error };
}

/** The pill's words: the handle when there is one, else what the account is. */
export function pillLabel(state: AccountSession['state']): string {
  if (state.status === 'in') return state.account.handle ?? 'Logged in';
  // Not known yet (asking, or the API is down): never "Log in" to a player who may be logged in.
  if (state.status === 'checking' || state.status === 'unreachable') return 'Account';
  return 'Log in';
}

/**
 * `covered`: the dialog is open over it. The pill stays in the page, unseen and out of the reading
 * order, so the dialog can give focus back to it when it closes.
 */
export function AccountPill({
  session,
  onOpen,
  covered = false,
  placement = 'corner',
  opensPage = false,
}: {
  session: AccountSession;
  onOpen: () => void;
  covered?: boolean;
  /** `corner`: the menu's, in the window's top left. `header`: in a page's header bar, at its end. */
  placement?: 'corner' | 'header';
  /** The press leads to the player's own page (the workshop's header) instead of the dialog. */
  opensPage?: boolean;
}) {
  const { state } = useAccountState(session);
  // A build without the API's address has no login to offer, so no pill to a dead end. The menu's
  // pill stays: the dialog behind it holds "Your name" (decision 171), which needs no login.
  if (state.status === 'out' && !session.canLogin() && placement !== 'corner') return null;
  const label = state.status === 'out' && !session.canLogin() ? 'Account' : pillLabel(state);
  return (
    <button
      type="button"
      className="editor-pill account-pill"
      data-account={state.status}
      data-placement={placement}
      data-covered={covered || undefined}
      aria-hidden={covered || undefined}
      tabIndex={covered ? -1 : undefined}
      aria-label={
        label === 'Log in'
          ? 'Account: log in'
          : opensPage
            ? `Account: ${label}, your page`
            : `Account: ${label}`
      }
      onClick={onOpen}
    >
      <span className="account-pill-dot" aria-hidden="true" />
      {label}
    </button>
  );
}

/**
 * "Your name" (decision 171): the profile's name, which is the author of the tanks built from now
 * on. It is set here, logged in or not. It is not the public handle (decision 121), which is
 * picked when publishing. `onRename` answers with the reason when the name is not accepted.
 */
function NameField({
  name,
  onRename,
}: {
  name: string;
  onRename: (name: string) => string | null;
}) {
  const id = useId();
  const [text, setText] = useState(name),
    [error, setError] = useState(''),
    [saved, setSaved] = useState(false);
  const changed = text.trim() !== name;
  return (
    <form
      className="account-name"
      onSubmit={(event) => {
        event.preventDefault();
        // Nothing changed: nothing to save (the button says so with aria-disabled and stays in
        // the Tab order, so a keyboard press on it never drops the focus out of the dialog).
        if (!changed) return;
        const problem = onRename(text);
        setError(problem ?? '');
        setSaved(problem === null);
        if (problem === null) setText(text.trim());
      }}
    >
      <label htmlFor={id}>Your name</label>
      <div className="account-name-row">
        <input
          id={id}
          value={text}
          maxLength={PROFILE_NAME_MAX}
          autoComplete="off"
          onChange={(event) => {
            setText(event.target.value);
            setSaved(false);
            setError('');
          }}
        />
        <button type="submit" className="editor-pill" aria-disabled={!changed || undefined}>
          Save name
        </button>
      </div>
      <p className="account-name-note">
        The author of the tanks you build. Your public handle is a separate name.
      </p>
      {/* Always in the page, so a screen reader announces the words when they arrive. */}
      <p className="account-name-saved" role="status">
        {saved && !changed ? 'Name saved.' : ''}
      </p>
      {error ? (
        <p className="account-error" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}

export function AccountDialog({
  session,
  onClose,
  profileName,
  onRename,
}: {
  session: AccountSession;
  onClose: () => void;
  /** The profile's name, and how to change it (decision 171). */
  profileName: string;
  onRename: (name: string) => string | null;
}) {
  const { state, error } = useAccountState(session);
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  // "Delete my account" asks once more before it acts (decisions 73, 74).
  const [confirming, setConfirming] = useState(false);
  const [deleted, setDeleted] = useState(false);
  // A message left by an earlier try (a failed log out) is not shown again on a later visit.
  useEffect(() => session.clearError(), [session]);
  // The swap between the buttons and the second ask removes the button that had the focus: it goes
  // to the ask itself (which a screen reader then reads), and back to "Delete my account".
  const group = useRef<HTMLDivElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (confirming) {
      asked.current = true;
      group.current?.focus();
    } else if (asked.current) {
      asked.current = false;
      deleteButton.current?.focus();
    }
  }, [confirming]);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="vp-window account-window">
      <Dialog
        title="Account"
        // While a log out or a delete is on its way the dialog stays: its answer is read here.
        onClose={busy ? undefined : onClose}
        className="glass-dialog account-dialog"
        busy={busy}
      >
        <NameField name={profileName} onRename={onRename} />
        {state.status === 'in' ? (
          <>
            <p className="account-line" data-testid="account-name">
              {state.account.handle ? (
                <>
                  Logged in as <strong>{state.account.handle}</strong>
                </>
              ) : state.account.banned ? (
                <>You are logged in.</>
              ) : (
                <>You are logged in. You pick your public name the first time you publish a tank.</>
              )}
            </p>
            {state.account.banned ? (
              <div className="account-banned" role="note" data-testid="account-banned">
                <strong>Publishing and reporting are switched off for this account.</strong>
                <p>
                  You can still play, browse, subscribe to tanks and keep your library. If you think
                  this is a mistake, you can appeal in the Soap Tank Discord server.
                </p>
                {state.account.appealUrl ? (
                  <a
                    className="editor-pill"
                    href={state.account.appealUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Appeal on Discord
                  </a>
                ) : null}
              </div>
            ) : null}
            {error ? (
              <p className="account-error" role="alert">
                {error}
              </p>
            ) : null}
            {confirming ? (
              <div
                ref={group}
                className="account-confirm"
                role="group"
                tabIndex={-1}
                data-tab-start
                aria-labelledby="delete-account-title"
                aria-describedby="delete-account-text"
              >
                <strong id="delete-account-title">Delete your account?</strong>
                <p id="delete-account-text">
                  You are logged out and your public name is free to take again. Your published
                  tanks stay in the workshop, shown under &ldquo;deleted user&rdquo;. Your private
                  library is kept. If you log in with Discord again you get your account back: your
                  name if it is still free, your library and your tanks.
                  {state.account.banned ? ' A ban stays with the account.' : ''}
                </p>
                <div className="account-actions">
                  <button
                    type="button"
                    className="editor-pill"
                    disabled={busy}
                    onClick={() => {
                      session.clearError();
                      setConfirming(false);
                    }}
                  >
                    Keep my account
                  </button>
                  <button
                    type="button"
                    className="editor-pill primary"
                    disabled={busy}
                    data-testid="confirm-delete-account"
                    onClick={() =>
                      void run(async () => {
                        const done = await session.deleteAccount();
                        setConfirming(false);
                        if (done) setDeleted(true);
                      })
                    }
                  >
                    {busy ? 'Deleting…' : 'Yes, delete my account'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="account-actions">
                <button
                  ref={deleteButton}
                  type="button"
                  className="editor-pill"
                  disabled={busy}
                  onClick={() => {
                    session.clearError();
                    setConfirming(true);
                  }}
                >
                  Delete my account
                </button>
                <button
                  type="button"
                  className="editor-pill"
                  disabled={busy}
                  onClick={() => void run(() => session.logout())}
                >
                  Log out
                </button>
                <button type="button" className="editor-pill primary" onClick={onClose}>
                  Done
                </button>
              </div>
            )}
          </>
        ) : state.status === 'unreachable' ? (
          <>
            <p className="account-line">The workshop cannot be reached right now.</p>
            <p>The game plays the same without it. You can try again in a moment.</p>
            <div className="account-actions">
              <button type="button" className="editor-pill" onClick={onClose}>
                Close
              </button>
              <button
                type="button"
                className="editor-pill primary"
                disabled={busy}
                onClick={() => void run(() => session.retry())}
              >
                Try again
              </button>
            </div>
          </>
        ) : (
          <>
            {/* Always in the page, so a screen reader announces the words when they arrive. */}
            <p className="account-line account-deleted" role="status" data-testid="account-deleted">
              {deleted
                ? 'Your account is deleted and you are logged out. Log in with Discord again whenever you want it back.'
                : ''}
            </p>
            {state.status !== 'checking' && !session.canLogin() ? (
              // A build without the API's address: only the name is here (decision 171).
              <>
                <p className="account-line">Login is not available in this build.</p>
                <div className="account-actions">
                  <button type="button" className="editor-pill primary" onClick={onClose}>
                    Close
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="account-line" aria-live="polite">
                  {state.status === 'checking'
                    ? 'Checking your login…'
                    : 'Log in with Discord to publish your tanks.'}
                </p>
                <p>
                  A login also keeps a library of your tanks that follows you to other devices.
                  Playing, browsing and subscribing never need one.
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
                    disabled={state.status === 'checking'}
                    onClick={() => {
                      if (!session.login()) setOffline(true);
                    }}
                  >
                    Log in with Discord
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </Dialog>
    </div>
  );
}
