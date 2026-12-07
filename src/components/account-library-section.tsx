'use client';
import { useCallback, useEffect, useState } from 'react';
import type { LibraryTank } from '@/game/core/account-api';
import { importOffer, type ImportItem } from '@/game/core/account-login';
import type { TankDesign } from '@/game/core/types';
import { AccountError, type AccountClient } from '@/game/services/account-client';
import { accountTankDesign, type CopyAccountTank } from '@/game/services/account-library';
import { ImportDialog } from './account-import';
import { TankPreview } from './tank-preview';

/**
 * The account's own library, in the library screen under the tanks of this device: private tanks
 * that follow the account to other devices (decision 81). Each can be copied to this device as an
 * own tank (the account keeps its copy) or removed; the player's own tanks can be saved to the
 * account on request. The game never syncs by itself: the two libraries only meet when the player
 * presses one of these.
 */

const COPY_NOTICE: Record<CopyAccountTank['status'], (name: string) => string> = {
  copied: (name) => `${name} is now one of your own tanks on this device.`,
  full: () => 'Your library on this device is full. Delete a tank to make room.',
  unreadable: () => 'This tank cannot be read by this version of the game.',
};

function loadFailure(error: unknown): string {
  if (error instanceof AccountError && error.kind === 'not-logged-in')
    return 'You are not logged in any more.';
  return 'The account library cannot be reached right now.';
}

export function AccountLibrarySection({
  client,
  username,
  tanks,
  onCopy,
}: {
  client: Pick<AccountClient, 'library'>;
  username: string | null;
  /** The tanks of the profile in play, for "Save my tanks to the account". */
  tanks: readonly TankDesign[];
  onCopy: (held: LibraryTank) => CopyAccountTank['status'];
}) {
  const [held, setHeld] = useState<LibraryTank[] | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [removing, setRemoving] = useState<string | null>(null);
  const [saving, setSaving] = useState<ImportItem[] | null>(null);

  const load = useCallback(async () => {
    try {
      setHeld(await client.library.list());
      setError('');
    } catch (failure) {
      setError(loadFailure(failure));
    }
  }, [client]);
  useEffect(() => {
    void load();
  }, [load]);

  async function remove(tank: LibraryTank) {
    setRemoving(null);
    try {
      await client.library.remove(tank.id);
      setHeld((now) => (now ? now.filter((one) => one.id !== tank.id) : now));
      setNotice(`${tank.name} is gone from your account.`);
    } catch (failure) {
      setNotice('');
      setError(loadFailure(failure));
    }
  }

  const own = importOffer([{ slot: 0, name: '', tanks }], username);

  return (
    <>
      <h3 className="saved-heading">ACCOUNT</h3>
      {error ? (
        <p className="library-notice account-library-note" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="library-notice account-library-note" role="status">
          {notice}
        </p>
      ) : null}
      {held && held.length === 0 && !error ? (
        <p className="library-notice account-library-note" data-testid="account-library-empty">
          Nothing in your account library yet.
        </p>
      ) : null}
      {(held ?? []).map((tank) => {
        const design = accountTankDesign(tank);
        return (
          <article
            key={tank.id}
            className="subscribed-tank account-tank"
            data-account-tank={tank.id}
          >
            <div className="saved-tank-image">
              {design ? <TankPreview tank={design} size={110} /> : null}
              <strong>{tank.name}</strong>
              <span>Private · in your account</span>
            </div>
            <div className="subscribed-actions">
              <button
                type="button"
                className="library-pill"
                onClick={() => {
                  setError('');
                  setNotice(COPY_NOTICE[onCopy(tank)](tank.name));
                }}
              >
                Copy to this device
              </button>
              {removing === tank.id ? (
                <button type="button" className="library-pill" onClick={() => void remove(tank)}>
                  Confirm remove
                </button>
              ) : (
                <button type="button" className="library-pill" onClick={() => setRemoving(tank.id)}>
                  Remove
                </button>
              )}
            </div>
          </article>
        );
      })}
      {own.length ? (
        <div className="account-library-save">
          <button type="button" className="library-pill" onClick={() => setSaving(own)}>
            Save my tanks to the account
          </button>
        </div>
      ) : null}
      {saving ? (
        <ImportDialog
          title="Save your tanks to the account?"
          offer={saving}
          client={client}
          onClose={() => {
            setSaving(null);
            void load();
          }}
        />
      ) : null}
    </>
  );
}
