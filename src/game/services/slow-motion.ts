/**
 * Slow motion for the test arena: the world is stepped on one stage step in this many. The rules
 * are per step and stay so; only how often they run changes. A starting value.
 */
export const SLOW_MOTION_FACTOR = 4;

/** Which stage steps move the world, and where the picture is between two of them. */
export class SlowMotion {
  /** Stage steps passed without a world step since the latest one. */
  private waited = 0;
  private slow = false;
  /** Call once per stage step. True when the world takes its step now. */
  tick(slow: boolean) {
    this.slow = slow;
    if (slow && this.waited + 1 < SLOW_MOTION_FACTOR) {
      this.waited++;
      return false;
    }
    this.waited = 0;
    return true;
  }
  /**
   * The share of a world step that has passed, from the stage's share of its own step: what a
   * renderer blends by, so that the slowed picture still moves smoothly.
   */
  blend(alpha: number) {
    return this.slow ? (this.waited + alpha) / SLOW_MOTION_FACTOR : alpha;
  }
}
