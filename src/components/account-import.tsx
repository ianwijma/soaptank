'use client';
import { useState } from 'react';
import type { ImportItem } from '@/game/core/account-login';
import { OWN_NAME_MAX } from '@/game/core/profile-validation';
import { uploadTanks, type UploadResult } from '@/game/services/account-library';
import type { AccountClient } from '@/game/services/account-client';
import { Dialog } from './ui';
import './editor/editor.css';
import './account.css';

/**
 * Asked once, as part of account creation (decision 14): the tanks of all six profile slots of
 * this device can be copied into the new account. Each gets a placeholder name, `<username> tank
 * 1` and so on, which the player can change here. Nothing is sent until the player says so, the
 * copies are private and unpublished, and the tanks stay in their profiles.
 */

export function ImportDialog({
  offer,
  client,
  onClose,
  title = 'Bring your tanks along?',
}: {
  offer: ImportItem[];
  title?: string;
  client: Pick<AccountClient, 'library'>;
  onClose: () => void;
}) {
  const [names, setNames] = useState(() => Object.fromEntries(offer.map((i) => [i.key, i.name])));
  const [sent, setSent] = useState<number | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);
  const busy = sent !== null && result === null;
  const slots = new Set(offer.map((item) => item.slot)).size;

  async function send() {
    setSent(0);
    const outcome = await uploadTanks(
      client,
      offer.map((item) => ({ name: names[item.key] ?? item.name, tank: item.tank })),
      (done) => setSent(done),
    );
    setResult(outcome);
  }

  return (
    <div className="account-window">
      <Dialog
        title={title}
        onClose={busy ? undefined : onClose}
        className="glass-dialog import-dialog"
        busy={busy}
      >
        {result ? (
          <>
            <p className="account-line" data-testid="import-result">
              {result.failed.length === 0
                ? `${result.done} ${result.done === 1 ? 'tank is' : 'tanks are'} in your account library now.`
                : `${result.done} of ${offer.length} tanks went into your account library.`}
            </p>
            {result.failed.length ? (
              <ul className="import-failed" role="alert">
                {result.failed.slice(0, 5).map((f, i) => (
                  <li key={i}>
                    <strong>{f.name}</strong>: {f.message}
                  </li>
                ))}
                {result.failed.length > 5 ? <li>and {result.failed.length - 5} more</li> : null}
              </ul>
            ) : null}
            <p>Your tanks on this device stay where they are.</p>
            <div className="account-actions">
              <button type="button" className="editor-pill primary" onClick={onClose}>
                Done
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="account-line">
              {offer.length === 1
                ? 'There is 1 tank on this device.'
                : `There are ${offer.length} tanks on this device${slots > 1 ? `, in ${slots} profiles` : ''}.`}{' '}
              Copy {offer.length === 1 ? 'it' : 'them'} into your account?
            </p>
            <p>
              The copies are private: nobody sees them until you publish one. The tanks on this
              device stay where they are. You can change the names.
            </p>
            <ul className="import-list" aria-label="Tanks to copy">
              {offer.map((item) => (
                <li key={item.key}>
                  <label>
                    <span className="import-from">
                      {item.tank.name}
                      <small> · {item.slotName}</small>
                    </span>
                    <span className="editor-field glass-field">
                      <input
                        type="text"
                        aria-label={`Name for ${item.tank.name}`}
                        value={names[item.key] ?? ''}
                        maxLength={OWN_NAME_MAX}
                        disabled={busy}
                        autoComplete="off"
                        spellCheck={false}
                        onChange={(event) =>
                          setNames((held) => ({ ...held, [item.key]: event.target.value }))
                        }
                      />
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <div className="account-actions">
              <button type="button" className="editor-pill" disabled={busy} onClick={onClose}>
                Not now
              </button>
              <button
                type="button"
                className="editor-pill primary"
                disabled={busy}
                onClick={() => void send()}
              >
                {busy
                  ? `Copying… ${sent} of ${offer.length}`
                  : offer.length === 1
                    ? 'Copy the tank'
                    : `Copy ${offer.length} tanks`}
              </button>
            </div>
          </>
        )}
      </Dialog>
    </div>
  );
}
