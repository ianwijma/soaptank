'use client';
import { useEffect, useRef, useState } from 'react';
import { drivableInArena } from '@/game/core/arena-setup';
import type { TankDesign } from '@/game/core/types';
import { decodeTankCode } from '@/game/services/tank-code';
import { Dialog } from './ui';
export function TankCodeDialog({
  onImport,
  onTry,
  onClose,
}: {
  onImport: (t: TankDesign) => void;
  /** Offers "try it": the pasted tank is driven in the arena and stays out of the library. */
  onTry?: (t: TankDesign) => void;
  onClose: () => void;
}) {
  const [code, setCode] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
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
    <Dialog title="Import tank code" onClose={onClose} busy={busy}>
      <p>
        {onTry
          ? 'Paste a tank code to add it to your local library, or to try it in the arena.'
          : 'Paste a tank code to add it to your local library.'}
      </p>
      <textarea
        className="tank-code"
        aria-label="Tank code"
        spellCheck={false}
        value={code}
        placeholder="Paste tank code…"
        onChange={(e) => setCode(e.target.value)}
      />
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="dialog-actions">
        <button className="text-button" onClick={onClose}>
          Back
        </button>
        {onTry ? (
          <button
            className="game-button"
            disabled={busy || !code}
            onClick={() =>
              void read((design) => {
                if (!drivableInArena(design))
                  throw new Error('This is an enemy tank. Only a player tank can be driven.');
                onTry(design);
              })
            }
          >
            TRY IT
          </button>
        ) : null}
        <button
          className="game-button"
          disabled={busy || !code}
          onClick={() =>
            void read((design) => {
              onImport(design);
              onClose();
            })
          }
        >
          {busy ? 'READING…' : 'IMPORT'}
        </button>
      </div>
    </Dialog>
  );
}
