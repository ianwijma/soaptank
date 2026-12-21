// Keeps the photoreal switch from breaking the game: its startup is bounded in time, and a layer
// whose draw keeps throwing is switched off, so the normal look takes over. Render side only.

/** What `withDeadline` answers when the time ran out before the promise settled. */
export const TIMED_OUT = Symbol('timed out');

/** The promise's value, or `TIMED_OUT` when it has not settled within `ms`. A rejection passes through. */
export function withDeadline<T>(promise: Promise<T>, ms: number): Promise<T | typeof TIMED_OUT> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(TIMED_OUT), Math.max(0, ms));
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** How many draws in a row may throw before the photoreal layer is switched off. */
export const DRAW_FAILURE_LIMIT = 3;

/**
 * Counts the photoreal layer's draws that threw, one after the other. `failed` returns true when
 * the limit is reached (the layer must go); a draw that went well starts the count again.
 */
export class DrawFailures {
  private count = 0;
  constructor(private readonly limit = DRAW_FAILURE_LIMIT) {}
  failed(): boolean {
    this.count++;
    return this.count >= this.limit;
  }
  succeeded() {
    this.count = 0;
  }
}
