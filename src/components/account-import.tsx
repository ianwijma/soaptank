'use client';
import { useEffect, useRef, useState } from 'react';
import type { ImportItem } from '@/game/core/account-login';
import { OWN_NAME_MAX } from '@/game/core/profile-validation';
import { uploadTanks, type UploadResult } from '@/game/services/account-library';
import type { AccountClient } from '@/game/services/account-client';
import { Field, Pill } from './kit/kit';
import { Dialog, DialogBody } from './ui';
import './account.css';

/**
 * Asked once, as part of account creation (decision 14): the tanks of the profile of this device
 * (the one profile, decision 170) can be copied into the new account. Each gets a placeholder name, `<username> tank
 * 1` and so on, which the player can change here. Nothing is sent until the player says so, the
 * copies are private and unpublished, and the tanks stay in their profiles.
 */

export function ImportDialog({
  offer,
  client,
  onClose,
  title = 'Bring your tanks along?',
  already = 0,
}: {
  offer: ImportItem[];
  title?: string;
  /** How many of the tanks have the name of a tank the account already holds. */
  already?: number;
  client: Pick<AccountClient, 'library'>;
  onClose: () => void;
}) {
  const [names, setNames] = useState(() => Object.fromEntries(offer.map((i) => [i.key, i.name])));
  const [sent, setSent] = useState<number | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);
  // What is still to go: all of them at first, then only the ones that did not go.
  const [todo, setTodo] = useState<ImportItem[]>(offer);
  const [gone, setGone] = useState(0);
  const busy = sent !== null && result === null;
  const slots = new Set(offer.map((item) => item.slot)).size;
  const resultLine = useRef<HTMLParagraphElement>(null);
  // The form is gone when the result shows: the focus goes to the answer, not to the page.
  useEffect(() => {
    if (result) resultLine.current?.focus();
  }, [result]);

  async function send() {
    setSent(0);
    setResult(null);
    const outcome = await uploadTanks(
      client,
      todo.map((item) => ({ name: names[item.key] ?? item.name, tank: item.tank })),
      (done) => setSent(done),
    );
    setGone((before) => before + outcome.done);
    setTodo(outcome.failed.map((f) => todo[f.index]).filter((item) => item !== undefined));
    setResult(outcome);
  }

  return (
    <div className="account-window">
      <Dialog
        title={title}
        onClose={busy ? undefined : onClose}
        className="glass-dialog import-dialog"
        busy={busy}
        split
      >
        {result ? (
          <>
            <DialogBody>
              <p
                className="account-line"
                data-testid="import-result"
                tabIndex={-1}
                ref={resultLine}
              >
                {result.failed.length === 0
                  ? `${gone} ${gone === 1 ? 'tank is' : 'tanks are'} in your account library now.`
                  : `${gone} of ${offer.length} tanks went into your account library.`}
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
            </DialogBody>
            <div className="account-actions">
              {result.failed.length ? (
                <Pill onClick={() => void send()}>
                  {result.failed.length === 1
                    ? 'Try the tank again'
                    : `Try ${result.failed.length} tanks again`}
                </Pill>
              ) : null}
              <Pill tone="sun" onClick={onClose}>
                Done
              </Pill>
            </div>
          </>
        ) : (
          <>
            <DialogBody>
              <p className="account-line">
                {todo.length === 1
                  ? 'There is 1 tank on this device.'
                  : `There are ${todo.length} tanks on this device${slots > 1 && todo.length === offer.length ? `, in ${slots} profiles` : ''}.`}{' '}
                Copy {todo.length === 1 ? 'it' : 'them'} into your account?
              </p>
              <p>
                The copies are private: nobody sees them until you publish one. The tanks on this
                device stay where they are. You can change the names.
              </p>
              {already > 0 ? (
                <p className="import-already" data-testid="import-already">
                  {already === 1
                    ? '1 of them has the name of a tank your account already holds.'
                    : `${already} of them have the name of a tank your account already holds.`}{' '}
                  Copying again makes a second one.
                </p>
              ) : null}
              <ul className="import-list" aria-label="Tanks to copy">
                {todo.map((item) => (
                  <li key={item.key}>
                    <label>
                      <span className="import-from">
                        {item.tank.name}
                        <small> · {item.slotName}</small>
                      </span>
                      <Field className="account-field">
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
                      </Field>
                    </label>
                  </li>
                ))}
              </ul>
            </DialogBody>
            <div className="account-actions">
              <Pill disabled={busy} onClick={onClose}>
                Not now
              </Pill>
              <Pill tone="sun" disabled={busy} onClick={() => void send()}>
                {busy
                  ? `Copying… ${sent} of ${todo.length}`
                  : todo.length === 1
                    ? 'Copy the tank'
                    : `Copy ${todo.length} tanks`}
              </Pill>
            </div>
          </>
        )}
      </Dialog>
    </div>
  );
}
