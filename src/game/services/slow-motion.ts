/**
 * The test arena's paces: normal, half, quarter and tenth speed (chosen by the maintainer on
 * 2026-12-04). Each is the number of stage steps for one world step. The rules are per step and
 * stay so; only how often they run changes.
 */
export const PACES = [1, 2, 4, 10] as const;
export type Pace = (typeof PACES)[number];

/** Which stage steps move the world, and where the picture is between two of them. */
export class SlowMotion {
  /** Stage steps passed without a world step since the latest one. */
  private waited = 0;
  private pace: Pace = 1;
  /** Call once per stage step. True when the world takes its step now. */
  tick(pace: Pace) {
    this.pace = pace;
    if (this.waited + 1 < pace) {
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
    return (this.waited + alpha) / this.pace;
  }
}
