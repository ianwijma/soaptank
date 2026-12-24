'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { packTanks } from '@/game/core/pack-install';
import type { WorkshopPack } from '@/game/core/workshop-api';
import { weekTitle } from '@/game/core/workshop-packs';
import { Pill } from '../kit/kit';
import { Dialog, DialogBody } from '../ui';

/** A tank of the installed pack, as the switch window lists it. */
export interface PackHeld {
  id: string;
  name: string;
  handle: string | null;
  version: number;
}

/**
 * What the packs page does to the player's library (decisions 113, 114): the game owns the profile,
 * the page only asks. Each answers the sentence the page says.
 */
export interface PackHandlers {
  /** The date of the pack the player is subscribed to, or none. */
  installedWeek: string | null;
  /** The tanks of that pack the player still holds, in library order. */
  held: PackHeld[];
  /** Whether the library holds this workshop tank, from a pack or chosen. */
  isHeld: (id: string) => boolean;
  /** Subscribes to the pack's tanks; the old pack's tanks leave, except the ids in `keep`. */
  onInstall: (pack: WorkshopPack, keep: string[]) => string;
  /** Leaves the installed pack; its tanks go, except the ids in `keep`. */
  onLeave: (keep: string[]) => string;
}

/**
 * The pack's own buttons: "Subscribe to pack" (the tanks come in at the versions the pack froze),
 * "Switch to this pack" when another pack is installed (a window lists the old pack's tanks to
 * keep, none ticked at first), and "Leave pack" once it is installed (decisions 113, 114).
 */
export function PackInstall({ pack, handlers }: { pack: WorkshopPack; handlers: PackHandlers }) {
  const [dialog, setDialog] = useState<'switch' | 'leave' | null>(null);
  const [said, setSaid] = useState('');
  const wrap = useRef<HTMLSpanElement>(null);
  // After a switch or a leave the button that opened the window is gone: focus goes to the new first one.
  const [refocus, setRefocus] = useState(0);
  useEffect(() => {
    if (refocus > 0) wrap.current?.querySelector('button')?.focus();
  }, [refocus]);
  const here = handlers.installedWeek === pack.week;
  const other = handlers.installedWeek !== null && !here;
  // Tanks of this pack the library does not hold: a full library or an unreadable code left them out,
  // or the player removed them. One press adds them.
  const missing = packTanks(pack).filter((tank) => !handlers.isHeld(tank.id)).length;
  const subscribe = () =>
    other && handlers.held.length > 0 ? setDialog('switch') : setSaid(handlers.onInstall(pack, []));
  return (
    <span className="wk-install" ref={wrap}>
      {here ? (
        <>
          <span className="wk-pill wk-pill-ok" data-testid="pack-subscribed">
            Subscribed to this pack
          </span>
          {missing > 0 ? (
            <Pill tone="sun" onClick={() => setSaid(handlers.onInstall(pack, []))}>
              Add the {missing} missing
            </Pill>
          ) : null}
          <Pill onClick={() => setDialog('leave')}>Leave pack</Pill>
        </>
      ) : (
        <Pill tone="sun" onClick={subscribe}>
          {other ? 'Switch to this pack' : 'Subscribe to pack'}
        </Pill>
      )}
      <span className="wk-share-note" role="status" data-testid="install-note">
        {said}
      </span>
      {dialog && handlers.installedWeek !== null
        ? overScreen(
            <KeepDialog
              mode={dialog}
              from={handlers.installedWeek}
              to={pack.week}
              held={handlers.held}
              onClose={() => setDialog(null)}
              onConfirm={(keep) => {
                setSaid(
                  dialog === 'switch' ? handlers.onInstall(pack, keep) : handlers.onLeave(keep),
                );
                setDialog(null);
                setRefocus((n) => n + 1);
              }}
            />,
          )
        : null}
    </span>
  );
}

/**
 * A window opened from inside a panel is drawn on the screen itself: a panel of the kit would hold
 * the scrim in its own box.
 */
export function overScreen(window: ReactNode) {
  return createPortal(window, document.querySelector('.workshop-screen') ?? document.body);
}

/**
 * The window of a switch or a leave: the old pack's tanks, each with a "keep" tick, none ticked at
 * first. A ticked tank stays in the library as the player's own subscription, at the version they
 * hold; the others leave with the pack.
 */
function KeepDialog({
  mode,
  from,
  to,
  held,
  onConfirm,
  onClose,
}: {
  mode: 'switch' | 'leave';
  from: string;
  to: string;
  held: PackHeld[];
  onConfirm: (keep: string[]) => void;
  onClose: () => void;
}) {
  const [keep, setKeep] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) =>
    setKeep((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return (
    <Dialog
      title={mode === 'switch' ? `Switch to ${weekTitle(to)}?` : `Leave ${weekTitle(from)}?`}
      className="wk-dialog wk-keep-dialog"
      onClose={onClose}
      split
    >
      <DialogBody>
        <p>
          {weekTitle(from)}&rsquo;s tanks leave your library, unless you tick them to keep. A kept
          tank stays as it is, at the version you have.
        </p>
        <ul className="wk-keep-list" aria-label="Tanks to keep">
          {held.map((tank) => (
            <li key={tank.id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={keep.has(tank.id)}
                className="wk-keep"
                data-tank-id={tank.id}
                onClick={() => toggle(tank.id)}
              >
                <span className="wk-keep-box" aria-hidden="true" />
                <span className="wk-keep-text">
                  <b>{tank.name}</b>
                  <small>
                    {tank.handle ?? 'deleted user'} · v{tank.version}
                  </small>
                </span>
                <span className="wk-keep-word">keep</span>
              </button>
            </li>
          ))}
        </ul>
      </DialogBody>
      <div className="dialog-actions wk-dialog-actions">
        <Pill onClick={onClose}>Cancel</Pill>
        <Pill tone="sun" onClick={() => onConfirm([...keep])}>
          {mode === 'switch' ? 'Switch pack' : 'Leave pack'}
        </Pill>
      </div>
    </Dialog>
  );
}
