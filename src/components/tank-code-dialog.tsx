'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { TankDesign } from '@/game/core/types';
import {
  isPastedBareId,
  pastedReference,
  type WorkshopReference,
} from '@/game/core/workshop-reference';
import { decodeTankCode } from '@/game/services/tank-code';
import { tankStats } from '@/game/simulation/tank-stats';
import { TankPreview, usePictureHold } from './tank-preview';
import { Field, Pill } from './kit/kit';
import { Dialog, DialogBody } from './ui';

/** What a pasted tank is, as the window shows it beside its picture. */
function tankFacts(design: TankDesign): [string, string][] {
  const stats = tankStats({ parts: design.parts, role: design.avatar ? 'player' : 'enemy' });
  return [
    ['Role', design.avatar ? 'Player' : 'Enemy'],
    ['Tier', String(stats.tier)],
    ['Life', String(stats.health)],
    ['Reward', String(stats.reward)],
    ['Weapon points', String(stats.weaponPoints)],
    ['Parts', String(design.parts.length)],
  ];
}

/**
 * The "enter tank code" window (plan, section 4). The player pastes a code and sees the tank it
 * holds, drawn, with its facts. From there the tank is copied to the library, and where the caller
 * offers it, tried in the arena. A workshop link or reference pasted instead opens that tank's
 * workshop page ("Both kinds of code"); it adds nothing to the library. A code that cannot be read
 * says why and changes nothing.
 */
export function TankCodeDialog({
  onImport,
  onLoad,
  onTry,
  onEdit,
  onReference,
  onClose,
}: {
  /** A pasted workshop reference opens that tank's page; the caller leaves for the workshop. */
  onReference: (reference: WorkshopReference) => void;
  /** Copies the tank to the library; absent where the window does not offer it. */
  onImport?: (t: TankDesign) => void;
  /** Offers "load in editor": the pasted tank becomes the editor's work, one undo step. */
  onLoad?: (t: TankDesign) => void;
  /**
   * Offers "try it": the pasted tank is tried in the arena and stays out of the library. A player
   * tank is driven; an enemy tank stands in the field as the opponent (plan, "What it does").
   */
  onTry?: (t: TankDesign) => void;
  /**
   * Offers "open in editor" where the editor is not already the window's screen: the pasted tank
   * opens there as an unsaved copy, and stays out of the library until it is saved.
   */
  onEdit?: (t: TankDesign) => void;
  onClose: () => void;
}) {
  const [code, setCode] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    // The tank the pasted code holds, once it has been read.
    [shown, setShown] = useState<TankDesign | null>(null);
  // Set when the pasted text is a workshop link or reference instead of a code. Read with the text,
  // not after it, so the buttons never belong to the text before.
  const reference = useMemo(() => pastedReference(code), [code]),
    // A bare tank id (decision 191) is said as one; a link is said as a link.
    bareId = useMemo(() => isPastedBareId(code), [code]);
  const open = useRef(true);
  // The picture shows as the code is pasted: the maker is there before.
  usePictureHold();
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  // The code is read as it is pasted, so the tank is on screen before any button is pressed.
  useEffect(() => {
    setShown(null);
    if (reference || !code.trim()) return setError('');
    let current = true;
    decodeTankCode(code).then(
      (design) => {
        if (!current) return;
        setError('');
        setShown(design);
      },
      (e) => {
        if (current) setError(e instanceof Error ? e.message : 'Unable to read this tank code.');
      },
    );
    return () => {
      current = false;
    };
  }, [code, reference]);
  /** Reads the pasted code and hands the tank on; a bad one says why and changes nothing. */
  async function read(use: (design: TankDesign) => void) {
    setBusy(true);
    setError('');
    try {
      const design = await decodeTankCode(code);
      // Closed while the code was being read: nothing is done with it.
      if (open.current) use(design);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to import this tank.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="Enter tank code" onClose={onClose} busy={busy} split>
      <DialogBody>
        <p>
          {onLoad
            ? 'Paste a tank code to see the tank, then load it into the editor. You can undo it.'
            : onTry
              ? 'Paste a tank code to see the tank, then copy it to your library or try it in the arena.'
              : 'Paste a tank code to see the tank, then copy it to your library.'}{' '}
          A link to a tank in the workshop, or the tank&apos;s id, opens its page.
        </p>
        <Field tall>
          <textarea
            // Shorter once the tank is shown, so the tank and the buttons stay in the window.
            className={shown ? 'tank-code tank-code-short' : 'tank-code'}
            aria-label="Tank code"
            spellCheck={false}
            value={code}
            placeholder="Paste tank code…"
            onChange={(e) => setCode(e.target.value)}
          />
        </Field>
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        {reference ? (
          <p role="status">
            {bareId
              ? 'This looks like the id of a tank in the workshop.'
              : 'This is a link to a tank in the workshop.'}{' '}
            Opening it shows the tank's page; nothing is added to your library.
          </p>
        ) : null}
        {shown ? (
          <div className="code-tank" aria-label="Tank in the code">
            <TankPreview tank={shown} size={110} />
            <div>
              <strong>{shown.name}</strong>
              <span>by {shown.author}</span>
              <dl>
                {tankFacts(shown).map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        ) : null}
      </DialogBody>
      <div className="dialog-actions code-actions">
        <Pill onClick={onClose}>Back</Pill>
        {reference ? (
          <Pill
            tone="sun"
            disabled={busy}
            onClick={() => {
              onReference(reference);
              onClose();
            }}
          >
            OPEN IN WORKSHOP
          </Pill>
        ) : null}
        {onTry && !reference ? (
          <Pill
            disabled={busy || !code}
            // (A player tank is driven and an enemy tank stands in the field as the opponent: the
            // caller decides, by the role rule.)
            onClick={() => void read((design) => onTry(design))}
          >
            TRY IT
          </Pill>
        ) : null}
        {onEdit && !reference ? (
          <Pill
            disabled={busy || !code}
            onClick={() =>
              void read((design) => {
                onEdit(design);
                onClose();
              })
            }
          >
            {busy ? 'READING…' : 'OPEN IN EDITOR'}
          </Pill>
        ) : null}
        {onImport && !reference ? (
          <Pill
            tone="sun"
            disabled={busy || !code}
            onClick={() =>
              void read((design) => {
                onImport(design);
                onClose();
              })
            }
          >
            {busy ? 'READING…' : 'COPY TO LIBRARY'}
          </Pill>
        ) : null}
        {onLoad && !reference ? (
          <Pill
            tone="sun"
            disabled={busy || !code}
            onClick={() =>
              void read((design) => {
                onLoad(design);
                onClose();
              })
            }
          >
            {busy ? 'READING…' : 'LOAD IN EDITOR'}
          </Pill>
        ) : null}
      </div>
    </Dialog>
  );
}
