'use client';
import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';
import { shownStep } from '@/game/simulation/editor-keys';
import { type NudgeStep, nudgeStep } from '@/game/simulation/editor-transform';
import { Pill, Well } from '../kit/kit';

/** How long an arrow is held before it repeats, and how often it repeats then. */
export const NUDGE_REPEAT_DELAY_MS = 400;
export const NUDGE_REPEAT_MS = 70;

type Arrow = 'up' | 'left' | 'right' | 'down';
/** The tank's y grows downward: the up arrow is a negative y. */
const DIRECTION: Record<Arrow, [number, number]> = {
  up: [0, -1],
  left: [-1, 0],
  right: [1, 0],
  down: [0, 1],
};
const LABEL: Record<Arrow, string> = {
  up: 'Nudge up',
  left: 'Nudge left',
  right: 'Nudge right',
  down: 'Nudge down',
};
const CHEVRON: Record<Arrow, string> = {
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  left: 'M15 6l-6 6 6 6',
  right: 'M9 6l6 6-6 6',
};

/**
 * The nudge pad (E1): four arrows round a centre that shows the step in counts (hundredths of a
 * tank unit, like the X and Y fields). Holding Ctrl, Shift or both on the keyboard (`held`) lights
 * the centre and the key line and sets the step; with none held the base step counts, which the
 * centre button cycles through 1, 10, 50, 100 (the way on a touch screen, which has no keys). An
 * arrow pressed with the pointer nudges at once and repeats while held; one step is one undo step
 * (`onEnd` when it is let go).
 */
export function EditorNudgePad({
  base,
  held,
  onNudge,
  onEnd,
  onCycle,
}: {
  /** The step with no Ctrl or Shift held. */
  base: NudgeStep;
  /** Which of Ctrl and Shift are held on the keyboard now. */
  held: { ctrl: boolean; shift: boolean };
  onNudge: (dx: number, dy: number) => void;
  /** An arrow was let go: what it nudged is one undo step. */
  onEnd: () => void;
  onCycle: () => void;
}) {
  const modified = held.ctrl || held.shift,
    shown = shownStep(held, base);
  const repeat = useRef<{
    delay?: ReturnType<typeof setTimeout>;
    every?: ReturnType<typeof setInterval>;
    id?: number;
  }>({});
  const latest = useRef({ onNudge, onEnd });
  latest.current = { onNudge, onEnd };
  const stop = () => {
    clearTimeout(repeat.current.delay);
    clearInterval(repeat.current.every);
    repeat.current = {};
  };
  /** Ends a hold that was cut short (the pad leaves, or the window loses the keyboard): one step. */
  const cutShort = () => {
    if (repeat.current.id === undefined) return;
    stop();
    latest.current.onEnd();
  };
  useEffect(() => {
    window.addEventListener('blur', cutShort);
    return () => {
      window.removeEventListener('blur', cutShort);
      cutShort();
    };
    // `cutShort` only reads refs, so the first one stays right.
  }, []);

  /** The step of a press: the keys held at that moment, else the base step. */
  const stepOf = (event: { ctrlKey: boolean; shiftKey: boolean }): NudgeStep =>
    event.ctrlKey || event.shiftKey
      ? nudgeStep({ ctrl: event.ctrlKey, shift: event.shiftKey })
      : modified
        ? shown
        : base;
  function press(event: PointerEvent<HTMLButtonElement>, arrow: Arrow) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (repeat.current.id !== undefined) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const step = stepOf(event),
      [x, y] = DIRECTION[arrow];
    repeat.current = { id: event.pointerId };
    latest.current.onNudge(x * step, y * step);
    repeat.current.delay = setTimeout(() => {
      repeat.current.every = setInterval(
        () => latest.current.onNudge(x * step, y * step),
        NUDGE_REPEAT_MS,
      );
    }, NUDGE_REPEAT_DELAY_MS);
  }
  function release(event: PointerEvent<HTMLButtonElement>) {
    if (repeat.current.id !== event.pointerId) return;
    stop();
    latest.current.onEnd();
  }
  /** A key on a focused arrow (Enter or Space) is a click without a pointer: one nudge, one step. */
  function keyboardClick(event: MouseEvent<HTMLButtonElement>, arrow: Arrow) {
    if (event.detail !== 0) return;
    const step = stepOf(event),
      [x, y] = DIRECTION[arrow];
    latest.current.onNudge(x * step, y * step);
    latest.current.onEnd();
  }
  const arrow = (which: Arrow) => (
    <Pill
      data-round
      className={`editor-nudge-${which}`}
      aria-label={LABEL[which]}
      // The press keeps the focus where it is (a slider being used is not let go mid-hold).
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={(event) => press(event, which)}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onClick={(event) => keyboardClick(event, which)}
    >
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={CHEVRON[which]} />
      </svg>
    </Pill>
  );

  return (
    <div className="editor-nudge" role="group" aria-label="Nudge">
      <Well className="editor-nudge-pad" data-held={modified ? '' : undefined}>
        {arrow('up')}
        {arrow('left')}
        <Pill
          data-round
          tone={modified ? 'sun' : 'water'}
          className="editor-nudge-step"
          aria-label={`Nudge step ${shown}, press to change`}
          // Touch and the keyboard cycle the step; a mouse has Ctrl and Shift (decision 49: no
          // step chooser on the desktop).
          onClick={(event) => {
            if ((event.nativeEvent as unknown as { pointerType?: string }).pointerType !== 'mouse')
              onCycle();
          }}
        >
          {shown}
        </Pill>
        {arrow('right')}
        {arrow('down')}
      </Well>
      <p className="editor-nudge-keys">
        <span data-lit={held.ctrl && !held.shift ? '' : undefined}>
          <kbd>Ctrl</kbd> 10
        </span>
        <span data-lit={held.shift && !held.ctrl ? '' : undefined}>
          <kbd>Shift</kbd> 50
        </span>
        <span data-lit={held.ctrl && held.shift ? '' : undefined}>
          <kbd>Ctrl</kbd>+<kbd>Shift</kbd> 100
        </span>
      </p>
    </div>
  );
}
