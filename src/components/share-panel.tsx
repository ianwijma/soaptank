'use client';
import { useEffect, useState } from 'react';
import type { TankDesign } from '@/game/core/types';
import { encodeTankCode } from '@/game/services/tank-code';
import { Dialog } from './ui';

/**
 * A phone or tablet has a share window of its own; a desktop browser that has one too gets the
 * copy button only (plan, "Share button").
 */
const hasShareWindow = () =>
  typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches;

/**
 * What the Share button opens. No tank is published yet, so there is no link to give: the panel
 * offers the tank's code and says what whoever enters it gets.
 */
export function SharePanel({ tank, onClose }: { tank: TankDesign; onClose: () => void }) {
  const [code, setCode] = useState(''),
    [status, setStatus] = useState(''),
    [shareWindow] = useState(hasShareWindow);
  useEffect(() => {
    let cancelled = false;
    void encodeTankCode(tank)
      .then((value) => {
        if (!cancelled) setCode(value);
      })
      .catch((error) => {
        if (!cancelled) setStatus(error instanceof Error ? error.message : 'Cannot share tank.');
      });
    return () => {
      cancelled = true;
    };
  }, [tank]);
  return (
    <Dialog title="Share tank" onClose={onClose}>
      <p className="share-explanation">
        This tank is not published, so it has no link. Share its code instead: anyone who enters the
        code gets a copy of the tank.
      </p>
      <textarea
        className="tank-code"
        aria-label="Tank code"
        spellCheck={false}
        readOnly
        value={code}
        onFocus={(event) => event.currentTarget.select()}
      />
      <p role="status">{status}</p>
      <div className="dialog-actions">
        <button className="text-button" onClick={onClose}>
          Back
        </button>
        {shareWindow ? (
          <button
            className="game-button"
            disabled={!code}
            onClick={async () => {
              try {
                // A tank the editor has not saved yet has no name.
                await navigator.share({ title: tank.name || 'Soap Tank tank', text: code });
              } catch (error) {
                // Closing the share window without choosing is no failure.
                if (error instanceof Error && error.name === 'AbortError') return;
                setStatus('The share window did not open. Copy the code instead.');
              }
            }}
          >
            SHARE…
          </button>
        ) : null}
        <button
          className="game-button"
          disabled={!code}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(code);
              setStatus('Tank code copied.');
            } catch {
              setStatus('Select and copy the code from the box.');
            }
          }}
        >
          COPY CODE
        </button>
      </div>
    </Dialog>
  );
}
