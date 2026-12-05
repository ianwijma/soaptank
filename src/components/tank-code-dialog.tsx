'use client';
import { useState } from 'react';
import type { TankDesign } from '@/game/core/types';
import { decodeTankCode } from '@/game/services/tank-code';
import { Dialog } from './ui';
export function TankCodeDialog({
  onImport,
  onClose,
}: {
  onImport: (t: TankDesign) => void;
  onClose: () => void;
}) {
  const [code, setCode] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  return (
    <Dialog title="Import tank code" onClose={onClose} busy={busy}>
      <p>Paste a tank code to add it to your local library.</p>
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
        <button
          className="game-button"
          disabled={busy || !code}
          onClick={async () => {
            setBusy(true);
            setError('');
            try {
              const design = await decodeTankCode(code);
              onImport(design);
              onClose();
            } catch (e) {
              setError(e instanceof Error ? e.message : 'Unable to import this tank.');
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? 'READING…' : 'IMPORT'}
        </button>
      </div>
    </Dialog>
  );
}
