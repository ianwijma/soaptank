'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { LibraryTank } from '@/game/core/account-api';
import { importOffer, type ImportItem } from '@/game/core/account-login';
import type { TankDesign } from '@/game/core/types';
import { AccountError, type AccountClient } from '@/game/services/account-client';
import { accountTankDesign, type CopyAccountTank } from '@/game/services/account-library';
import { libraryCardOf } from '@/game/core/library-card';
import { WorkshopTankCard } from './workshop/tank-card';

/** The mark under a card's publisher line: the tank is private, kept in the account. */
const ACCOUNT_MARK = 'In your account';

/**
 * The account's own library, in the library screen under the tanks of this device: private tanks
 * that follow the account to other devices (decision 81). Each can be copied to this device as an
 * own tank (the account keeps its copy) or removed; the player's own tanks can be saved to the
 * account on request (the dialog for that is the shell's, beside the library, `onSave`). The game
 * never syncs by itself: the two libraries only meet when the player presses one of these.
 */

const COPY_NOTICE: Record<CopyAccountTank['status'], (name: string) => string> = {
  copied: (name) => `${name} is now one of your own tanks on this device.`,
  full: () => 'Your library on this device is full. Delete a tank to make room.',
  unreadable: () => 'This tank cannot be read by this version of the game.',
};

function failure(error: unknown, doing: 'list' | 'remove'): string {
  if (error instanceof AccountError) {
    if (error.kind === 'not-logged-in') return 'You are not logged in any more.';
    if (doing === 'remove' && error.status === 404) return 'That tank was already removed.';
    if (error.kind === 'refused' || error.kind === 'banned') return error.message;
  }
  return 'The account library cannot be reached right now.';
}

export function AccountLibrarySection({
  client,
  username,
  tanks,
  onCopy,
  onSave,
}: {
  client: Pick<AccountClient, 'library'>;
  username: string | null;
  /** The tanks of the profile in play, for "Save my tanks to the account". */
  tanks: readonly TankDesign[];
  onCopy: (held: LibraryTank) => CopyAccountTank['status'];
  /** The player asked to save these tanks; `already` have the name of a tank held in the account. */
  onSave: (items: ImportItem[], already: number) => void;
}) {
  const [held, setHeld] = useState<LibraryTank[] | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [removing, setRemoving] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  const load = useCallback(async () => {
    try {
      setHeld(await client.library.list());
      setError('');
    } catch (problem) {
      setError(failure(problem, 'list'));
    }
  }, [client]);
  useEffect(() => {
    void load();
  }, [load]);

  async function remove(tank: LibraryTank) {
    setRemoving(null);
    // The pressed button goes away with its tank: the focus stays in the section.
    heading.current?.focus();
    try {
      await client.library.remove(tank.id);
      setHeld((now) => (now ? now.filter((one) => one.id !== tank.id) : now));
      setError('');
      setNotice(`${tank.name} is gone from your account.`);
    } catch (problem) {
      if (problem instanceof AccountError && problem.status === 404)
        setHeld((now) => (now ? now.filter((one) => one.id !== tank.id) : now));
      setNotice('');
      setError(failure(problem, 'remove'));
    }
  }

  const own = importOffer([{ slot: 0, name: '', tanks }], username);
  const names = new Set((held ?? []).map((tank) => tank.name.trim().toLowerCase()));
  const already = own.filter((item) => names.has(item.tank.name.trim().toLowerCase())).length;

  return (
    <>
      <h3 className="saved-heading" tabIndex={-1} ref={heading}>
        ACCOUNT
      </h3>
      {error ? (
        <p className="library-notice account-library-note" role="alert">
          {error}
          {held === null ? (
            <>
              {' '}
              <button type="button" className="library-pill" onClick={() => void load()}>
                Try again
              </button>
            </>
          ) : null}
        </p>
      ) : null}
      {/* Always in the page, so that a notice put into it is read out. */}
      <p className="library-notice account-library-note" role="status">
        {notice}
      </p>
      {held && held.length === 0 && !error ? (
        <p className="library-notice account-library-note" data-testid="account-library-empty">
          Nothing in your account library yet.
        </p>
      ) : null}
      {held && held.length > 0 ? (
        <ul className="wk-grid account-grid">
          {held.map((tank) => {
            const design = accountTankDesign(tank);
            // The strip under the card: the library's text links, as an own tank's have.
            const strip = (
              <>
                <button
                  type="button"
                  className="wk-link"
                  aria-label={`Copy ${tank.name} to this device`}
                  onClick={() => {
                    setError('');
                    setNotice(COPY_NOTICE[onCopy(tank)](tank.name));
                  }}
                >
                  Copy to this device
                </button>
                {removing === tank.id ? (
                  <>
                    <button
                      type="button"
                      className="wk-link"
                      aria-label={`Confirm: remove ${tank.name} from your account`}
                      onClick={() => void remove(tank)}
                    >
                      Confirm remove
                    </button>
                    <button type="button" className="wk-link" onClick={() => setRemoving(null)}>
                      Keep
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="wk-link"
                    aria-label={`Remove ${tank.name} from your account`}
                    onClick={() => setRemoving(tank.id)}
                  >
                    Remove
                  </button>
                )}
              </>
            );
            // The shared card (there is no second one); a tank this version of the game cannot
            // read has no picture to draw, so it keeps a plain row to be removed.
            const shown = design
              ? libraryCardOf({ kind: 'own', key: tank.id, tank: design }, design, [])
              : null;
            return (
              <li key={tank.id} data-account-tank={tank.id}>
                {shown ? (
                  <WorkshopTankCard
                    card={shown.card}
                    facts={shown.facts}
                    tank={design}
                    mark={ACCOUNT_MARK}
                    className="account-tank"
                  >
                    {strip}
                  </WorkshopTankCard>
                ) : (
                  <div className="account-tank-plain">
                    <strong>{tank.name}</strong>
                    <span>This version of the game cannot read this tank.</span>
                    <div>{strip}</div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
      {own.length ? (
        <div className="account-library-save">
          <button type="button" className="library-pill" onClick={() => onSave(own, already)}>
            Save my tanks to the account
          </button>
        </div>
      ) : null}
    </>
  );
}
