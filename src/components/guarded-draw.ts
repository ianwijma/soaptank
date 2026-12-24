// A canvas's own drawing that may fail, once or for ever (decision 130, photoreal-only spec 4b):
// what it throws stays here, is noted once, and it is drawn again after growing pauses and at the
// next change. It never reaches React, the game loop or the page.

import { PICTURE_PAUSE_MAX_MS, PICTURE_PAUSE_MS } from './photoreal-pictures';

export interface DrawTimers {
  now(): number;
  set(run: () => void, milliseconds: number): unknown;
  clear(timer: unknown): void;
}
const browserTimers: DrawTimers = {
  now: () => performance.now(),
  set: (run, milliseconds) => setTimeout(run, milliseconds),
  clear: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
};

export class GuardedDraw {
  /** The pause after the last failure; 0 while the drawing works. */
  private wait = 0;
  private due = 0;
  private timer: unknown = null;

  constructor(
    private readonly what: string,
    private readonly draw: () => void,
    /** After a failed draw, to forget what was on the canvas. What it throws is dropped. */
    private readonly failed?: () => void,
    private readonly timers: DrawTimers = browserTimers,
  ) {}

  /** A change: draws now. */
  run = () => {
    this.stop();
    try {
      this.draw();
      this.wait = this.due = 0;
    } catch (error) {
      if (!this.wait) console.warn(`${this.what} could not be drawn`, error);
      this.wait = this.wait ? Math.min(PICTURE_PAUSE_MAX_MS, this.wait * 2) : PICTURE_PAUSE_MS;
      this.due = this.timers.now() + this.wait;
      this.timer = this.timers.set(this.run, this.wait);
      try {
        this.failed?.();
      } catch {
        // The canvas that failed may fail here too.
      }
    }
  };

  /** A frame of a loop, which is no change: draws unless a failure's pause is on. */
  frame = () => {
    if (this.timers.now() >= this.due) this.run();
  };

  /** Takes back the try that is on its way. */
  stop() {
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = null;
  }
}
