'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MIRROR_MODES, type MirrorMode } from '@/game/simulation/editor-mirror';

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
 * parts are placed with; the mirror lines on the canvas follow it.
 */
export function EditorMirrorDock({
  mode,
  onChange,
}: {
  mode: MirrorMode;
  onChange: (mode: MirrorMode) => void;
}) {
  const [held, setHeld] = useState<MirrorMode | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hold = useRef<{ mode: MirrorMode; fired: boolean } | null>(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  function press(next: MirrorMode) {
    clearTimeout(timer.current);
    hold.current = { mode: next, fired: false };
    timer.current = setTimeout(() => {
      if (hold.current) hold.current.fired = true;
      setHeld(next);
    }, MIRROR_HOLD_MS);
  }
  function release() {
    clearTimeout(timer.current);
    if (!hold.current?.fired) {
      hold.current = null;
      return;
    }
    // The name stays a moment after the finger lifts; the click that follows must not choose.
    timer.current = setTimeout(() => {
      hold.current = null;
      setHeld(null);
    }, TIP_AFTER_HOLD_MS);
  }

  return (
    <div className="editor-mirror" role="group" aria-label="Mirror">
      {MIRROR_MODES.map((id) => (
        <button
          key={id}
          type="button"
          aria-label={LABEL[id]}
          aria-pressed={mode === id}
          data-held={held === id ? '' : undefined}
          onPointerDown={() => press(id)}
          onPointerUp={release}
          onPointerCancel={release}
          onPointerLeave={release}
          onContextMenu={(event) => event.preventDefault()}
          onClick={() => {
            const wasHold = hold.current?.fired;
            hold.current = null;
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
        </button>
      ))}
    </div>
  );
}
