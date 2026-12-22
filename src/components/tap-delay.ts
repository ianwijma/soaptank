// How long a touch tap on a photoreal chooser picture plays before the card is picked (decision 273).
export const TAP_PICK_DELAY_MS = 500;

export interface PickTimers {
  set(run: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const browserTimers: PickTimers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** One pick that is held back for a while: a second one while it waits is refused (a double tap). */
export class DelayedPick {
  private handle: unknown = null;
  private waiting = false;

  constructor(
    private readonly timers: PickTimers = browserTimers,
    private readonly delayMs = TAP_PICK_DELAY_MS,
  ) {}

  get pending(): boolean {
    return this.waiting;
  }

  /** Picks after the delay. Returns false, and does nothing, if a pick is already waiting. */
  start(pick: () => void): boolean {
    if (this.waiting) return false;
    this.waiting = true;
    this.handle = this.timers.set(() => {
      this.waiting = false;
      this.handle = null;
      pick();
    }, this.delayMs);
    return true;
  }

  /** Drops a waiting pick without making it. */
  cancel(): void {
    if (!this.waiting) return;
    this.timers.clear(this.handle);
    this.waiting = false;
    this.handle = null;
  }
}
