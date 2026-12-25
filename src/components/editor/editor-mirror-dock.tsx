'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MIRROR_MODES, type MirrorMode } from '@/game/simulation/editor-mirror';
import { Chip, Panel } from '../kit/kit';

/** How long a press lasts before it shows the name of the mode (and does not choose it). */
export const MIRROR_HOLD_MS = 600;
/** How long the name of a held mode stays after a finger lifts. */
const TIP_AFTER_HOLD_MS = 1200;

const LABEL: Record<MirrorMode, string> = {
  off: 'No mirror',
  'top-bottom': 'Top-bottom mirror',
  'left-right': 'Left-right mirror',
  'four-way': 'Four-way mirror',
};

/** The picture of each mode: the part (solid) and its copies (dashed) across the dashed line(s). */
const ICON: Record<MirrorMode, ReactNode> = {
  off: <circle cx="12" cy="12" r="4" />,
  'top-bottom': (
    <>
      <path d="M2 12h20" strokeDasharray="2.5 2.5" />
      <circle cx="12" cy="6" r="3" />
      <circle cx="12" cy="18" r="3" strokeDasharray="2 2" />
    </>
  ),
  'left-right': (
    <>
      <path d="M12 2v20" strokeDasharray="2.5 2.5" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="12" r="3" strokeDasharray="2 2" />
    </>
  ),
  'four-way': (
    <>
      <path d="M2 12h20M12 2v20" strokeDasharray="2.5 2.5" />
      <circle cx="6.5" cy="6.5" r="2.6" />
      <circle cx="17.5" cy="6.5" r="2.6" strokeDasharray="2 2" />
      <circle cx="6.5" cy="17.5" r="2.6" strokeDasharray="2 2" />
      <circle cx="17.5" cy="17.5" r="2.6" strokeDasharray="2 2" />
    </>
  ),
};

/**
 * The mirror dock: four round icon buttons (no mirror, top-bottom, left-right, four-way), no
 * words on them. The name shows on hover, on keyboard focus and while a press is held for
 * `MIRROR_HOLD_MS`; `aria-label` always has it. With nothing selected the mode is the one new
 * parts are placed with; with parts selected it is theirs ("mixed" when they differ) and a click
 * changes them (decision 47). The mirror lines on the canvas follow the mode shown.
 */
export function EditorMirrorDock({
  mode,
  onChange,
}: {
  /** `mixed`: the selected parts have different modes, so none is pressed. */
  mode: MirrorMode | 'mixed';
  onChange: (mode: MirrorMode) => void;
}) {
  const [held, setHeld] = useState<MirrorMode | null>(null);
  // Escape hides the names until the pointer or focus comes to a button again.
  const [dismissed, setDismissed] = useState(false);
  // The press being timed: one pointer at a time (a second finger is not a second hold).
  const hold = useRef<{ pointer: number; fired: boolean } | null>(null);
  // A held press ended on a button: the click that follows it must not choose the mode.
  const swallow = useRef(false);
  const holdTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const tipTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(
    () => () => {
      clearTimeout(holdTimer.current);
      clearTimeout(tipTimer.current);
    },
    [],
  );

  function press(pointer: number, next: MirrorMode) {
    if (hold.current) return;
    clearTimeout(tipTimer.current);
    setHeld(null);
    swallow.current = false;
    hold.current = { pointer, fired: false };
    holdTimer.current = setTimeout(() => {
      if (hold.current) hold.current.fired = true;
      setHeld(next);
    }, MIRROR_HOLD_MS);
  }
  /** The pointer of the press lifted (`up`, a click follows) or left or was cancelled. */
  function release(pointer: number, up: boolean) {
    if (hold.current?.pointer !== pointer) return;
    clearTimeout(holdTimer.current);
    const fired = hold.current.fired;
    hold.current = null;
    if (!fired) return;
    swallow.current = up;
    // The name stays a moment after the finger lifts.
    tipTimer.current = setTimeout(() => setHeld(null), TIP_AFTER_HOLD_MS);
  }

  return (
    <Panel
      className="editor-mirror"
      role="group"
      aria-label="Mirror"
      data-dismissed={dismissed ? '' : undefined}
      onKeyDown={(event) => event.key === 'Escape' && setDismissed(true)}
    >
      {mode === 'mixed' ? <output className="editor-mirror-mixed">mixed</output> : null}
      {MIRROR_MODES.map((id) => (
        <Chip
          key={id}
          data-round
          aria-label={LABEL[id]}
          on={mode === id}
          data-held={held === id ? '' : undefined}
          onPointerEnter={() => setDismissed(false)}
          onFocus={() => setDismissed(false)}
          onPointerDown={(event) => press(event.pointerId, id)}
          onPointerUp={(event) => release(event.pointerId, true)}
          onPointerCancel={(event) => release(event.pointerId, false)}
          onPointerLeave={(event) => release(event.pointerId, false)}
          onContextMenu={(event) => event.preventDefault()}
          onClick={(event) => {
            // A keyboard click has no pointer (detail 0) and always chooses.
            const wasHold = swallow.current && event.detail > 0;
            swallow.current = false;
            if (!wasHold) onChange(id);
          }}
        >
          <svg
            width="26"
            height="26"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            aria-hidden="true"
          >
            {ICON[id]}
          </svg>
          <em className="editor-tip" aria-hidden="true">
            {LABEL[id]}
          </em>
        </Chip>
      ))}
    </Panel>
  );
}
