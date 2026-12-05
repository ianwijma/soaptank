'use client';
import { useEffect, useRef, useState } from 'react';
import { drivableInArena } from '@/game/core/arena-setup';
import type { TankDesign } from '@/game/core/types';
import { decodeTankCode, encodeTankCode } from '@/game/services/tank-code';
import { Dialog } from './ui';
export function TankCodeDialog({
  tank,
  onImport,
  onTry,
  onClose,
}: {
  tank?: TankDesign;
  onImport?: (t: TankDesign) => void;
  /** Offers "try it": the pasted tank is driven in the arena and stays out of the library. */
  onTry?: (t: TankDesign) => void;
  onClose: () => void;
}) {
  const [code, setCode] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(!!tank),
    [copied, setCopied] = useState(false);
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
  useEffect(() => {
    if (!tank) return;
    let cancelled = false;
    void encodeTankCode(tank)
      .then((value) => {
        if (!cancelled) {
          setCode(value);
          setBusy(false);
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setError(e.message);
          setBusy(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [tank]);
  return (
    <Dialog title={tank ? 'Share tank code' : 'Import tank code'} onClose={onClose} busy={busy}>
      <p>
        {tank
          ? 'Copy this code to share your tank.'
          : onTry
            ? 'Paste a tank code to add it to your local library, or to try it in the arena.'
            : 'Paste a tank code to add it to your local library.'}
      </p>
      <textarea
        className="tank-code"
        aria-label="Tank code"
        spellCheck={false}
        value={code}
        readOnly={!!tank}
        placeholder="Paste tank code…"
        onChange={(e) => setCode(e.target.value)}
        onFocus={(e) => {
          if (tank) e.currentTarget.select();
        }}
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
        {tank ? (
          <button
            className="game-button"
            disabled={busy || !code}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(code);
                setCopied(true);
              } catch {
                setError('Select and copy the code from the box.');
              }
            }}
          >
            {copied ? 'COPIED' : 'COPY CODE'}
          </button>
        ) : (
          <>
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
                  onImport?.(design);
                  onClose();
                })
              }
            >
              {busy ? 'READING…' : 'IMPORT'}
            </button>
          </>
        )}
      </div>
    </Dialog>
  );
}
