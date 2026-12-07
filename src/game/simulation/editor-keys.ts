import { type NudgeStep, nudgeStep } from './editor-transform';

/**
 * The editor's keyboard (spec row E14, decision 51): the arrows nudge the selection, and Delete,
 * Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y, Ctrl+A and Esc are the shortcuts. Pure: it reads a plain
 * description of the key press, so it runs in a test and the screen keeps the DOM.
 */

export interface EditorKey {
  key: string;
  ctrl: boolean;
  shift: boolean;
  /** Command on a Mac: counts as Ctrl for the shortcuts. */
  meta: boolean;
  alt: boolean;
}

export type EditorKeyAction =
  | { kind: 'nudge'; dx: number; dy: number; step: NudgeStep }
  | { kind: 'delete' }
  | { kind: 'undo' }
  | { kind: 'redo' }
  | { kind: 'select-all' }
  | { kind: 'clear' };

/** The tank's y grows downward, so the up arrow is a negative y. */
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/**
 * What a key press does in the editor, or undefined when it is not the editor's. `base` is the
 * step of an arrow with no Ctrl or Shift (the pad's centre button sets it, 1 at first).
 * `typing`: the press is in a field or on a control that uses the key itself (a text field, a
 * slider, the tabs): nothing here applies then.
 */
export function editorKeyAction(
  press: EditorKey,
  { typing, base = 1 }: { typing: boolean; base?: NudgeStep },
): EditorKeyAction | undefined {
  if (typing || press.alt) return undefined;
  const command = press.ctrl || press.meta,
    letter = press.key.length === 1 ? press.key.toLowerCase() : press.key;
  const arrow = ARROWS[press.key];
  if (arrow && !press.meta) {
    const step =
      press.ctrl || press.shift ? nudgeStep({ ctrl: press.ctrl, shift: press.shift }) : base;
    return { kind: 'nudge', dx: arrow[0] * step, dy: arrow[1] * step, step };
  }
  if (command && letter === 'z') return { kind: press.shift ? 'redo' : 'undo' };
  if (command && !press.shift && letter === 'y') return { kind: 'redo' };
  if (command && !press.shift && letter === 'a') return { kind: 'select-all' };
  if (!command && !press.shift && press.key === 'Delete') return { kind: 'delete' };
  if (!command && press.key === 'Escape') return { kind: 'clear' };
  return undefined;
}

/** The step the pad shows: the held Ctrl and Shift, or the base step when neither is held. */
export const shownStep = (held: { ctrl: boolean; shift: boolean }, base: NudgeStep): NudgeStep =>
  held.ctrl || held.shift ? nudgeStep(held) : base;
