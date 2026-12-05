/**
 * Press and hold, for a control that acts on a tap and shows a text when a mouse hovers over it
 * (decided by the maintainer: a normal tap acts as before; holding a finger on the control shows
 * its hint; lifting hides it and does not act). Pure logic: the browser side feeds it events and
 * keeps the control from acting (`services/press-hold.ts`). Only a finger starts a press, so a
 * mouse and a keyboard are as they were.
 */

/** How long a finger rests before the hint shows. A starting value, NOT confirmed. */
export const HOLD_MS = 500;
/** A finger that moves farther than this, in CSS pixels, has moved away. NOT confirmed. */
export const HOLD_SLOP = 10;

export interface PressPoint {
  readonly pointerType: string;
  readonly pointerId: number;
  readonly clientX: number;
  readonly clientY: number;
}
export interface HoldHint {
  /** Shows the text, the way hovering shows it. */
  show(): void;
  hide(): void;
}
export type Schedule = (run: () => void, ms: number) => () => void;

export class PressHold<Control> {
  private press: {
    id: number;
    x: number;
    y: number;
    control: Control;
    hint: HoldHint;
    /** The hold completed: the hint was shown, and the press is no tap any more. */
    held: boolean;
    /** The finger moved away: no hint shows from here on. */
    away: boolean;
    cancel: () => void;
  } | null = null;
  constructor(private schedule: Schedule) {}

  /** The control a finger is pressing now, if any. */
  get pressed(): Control | null {
    return this.press?.control ?? null;
  }

  /** A pointer went down on `control`, which has `hint`. */
  down(point: PressPoint, control: Control, hint: HoldHint) {
    // A second finger leaves the first one's press, and its control, alone.
    if (point.pointerType !== 'touch' || this.press) return;
    const press = {
      id: point.pointerId,
      x: point.clientX,
      y: point.clientY,
      control,
      hint,
      held: false,
      away: false,
      cancel: () => {},
    };
    press.cancel = this.schedule(() => {
      if (press.away) return;
      press.held = true;
      press.hint.show();
    }, HOLD_MS);
    this.press = press;
  }

  move(point: PressPoint) {
    const press = this.press;
    if (!press || point.pointerId !== press.id || press.away) return;
    const dx = point.clientX - press.x,
      dy = point.clientY - press.y;
    // Squared on both sides: the core layers take no square roots from the browser's Math.
    if (dx * dx + dy * dy <= HOLD_SLOP * HOLD_SLOP) return;
    press.away = true;
    press.cancel();
    if (press.held) press.hint.hide();
  }

  /**
   * The finger lifted, or the browser took the pointer away. Returns the control that must not act:
   * the pressed one, if its hint was shown. Otherwise null, and what the browser makes of the press
   * is left alone (a tap that shook a little still acts).
   */
  up(point: PressPoint): Control | null {
    const press = this.press;
    if (!press || point.pointerId !== press.id) return null;
    this.press = null;
    press.cancel();
    if (press.held && !press.away) press.hint.hide();
    return press.held ? press.control : null;
  }
}
