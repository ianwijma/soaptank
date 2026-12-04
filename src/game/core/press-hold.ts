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

export class PressHold {
  private press: {
    id: number;
    x: number;
    y: number;
    hint: HoldHint;
    state: 'down' | 'held' | 'away';
    cancel: () => void;
  } | null = null;
  constructor(private schedule: Schedule) {}

  /** A pointer went down on a control with `hint`. */
  down(point: PressPoint, hint: HoldHint) {
    // A second finger leaves the first one's press alone.
    if (point.pointerType !== 'touch' || this.press) return;
    const press = {
      id: point.pointerId,
      x: point.clientX,
      y: point.clientY,
      hint,
      state: 'down' as 'down' | 'held' | 'away',
      cancel: () => {},
    };
    press.cancel = this.schedule(() => {
      if (press.state !== 'down') return;
      press.state = 'held';
      press.hint.show();
    }, HOLD_MS);
    this.press = press;
  }

  move(point: PressPoint) {
    const press = this.press;
    if (!press || point.pointerId !== press.id || press.state === 'away') return;
    const dx = point.clientX - press.x,
      dy = point.clientY - press.y;
    // Squared on both sides: the core layers take no square roots from the browser's Math.
    if (dx * dx + dy * dy <= HOLD_SLOP * HOLD_SLOP) return;
    press.cancel();
    if (press.state === 'held') press.hint.hide();
    press.state = 'away';
  }

  /**
   * The finger lifted, or the browser took the pointer away. True when the press was not a tap (it
   * was held, or moved away), so the control must not act.
   */
  up(point: PressPoint): boolean {
    const press = this.press;
    if (!press || point.pointerId !== press.id) return false;
    this.press = null;
    press.cancel();
    if (press.state === 'held') press.hint.hide();
    return press.state !== 'down';
  }
}
