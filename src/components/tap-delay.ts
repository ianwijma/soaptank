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

/**
 * One pick that is held back for a while, for all cards together: a second start by the same owner
 * while it waits is refused (a double tap), a start by another owner replaces it (tap A, then B:
 * only B picks).
 */
export class DelayedPick {
  private handle: unknown = null;
  private waiting = false;
  private owner: object | null = null;

  constructor(
    private readonly timers: PickTimers = browserTimers,
    private readonly delayMs = TAP_PICK_DELAY_MS,
  ) {}

  get pending(): boolean {
    return this.waiting;
  }

  /**
   * Picks after the delay. Returns false, and does nothing, if this owner's pick is already
   * waiting. Another owner's waiting pick is dropped.
   */
  start(owner: object, pick: () => void): boolean {
    if (this.waiting && this.owner === owner) return false;
    this.cancel();
    this.waiting = true;
    this.owner = owner;
    this.handle = this.timers.set(() => {
      this.waiting = false;
      this.handle = null;
      this.owner = null;
      pick();
    }, this.delayMs);
    return true;
  }

  /** Drops the waiting pick without making it, but only if it is this owner's. */
  cancel(owner?: object): void {
    if (!this.waiting) return;
    if (owner && this.owner !== owner) return;
    this.timers.clear(this.handle);
    this.waiting = false;
    this.handle = null;
    this.owner = null;
  }
}

/** The pick that waits now, across all cards. */
export const sharedPick = new DelayedPick();
