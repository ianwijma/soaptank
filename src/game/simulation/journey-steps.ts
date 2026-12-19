// The photoreal test's planned transit length (docs/photoreal-test-spec.md, section 4.2): used only
// by a World made with the `journey` option, set by the hidden switch. One integer per distance,
// so no float curve runs in the rules.

/**
 * Steps of a journey by distance in fields (index 0..60), at 50 steps a second. Generated once as
 * `round(50 * journeySeconds(d))` with
 * `journeySeconds(d) = 2.1 + (1.4 - 2.1) * smoothstep(d / 60)` (`smoothstep(x) = x * x * (3 - 2 * x)`):
 * 105 steps at depth 0, 70 at depth 60 (decision 224, docs/photoreal-journey-spec.md, round 3).
 * This table is the source, not the formula.
 */
export const JOURNEY_STEPS: readonly number[] = [
  105, 105, 105, 105, 105, 104, 104, 104, 103, 103, 102, 102, 101, 101, 100, 100, 99, 98, 97, 97,
  96, 95, 94, 94, 93, 92, 91, 90, 89, 88, 88, 87, 86, 85, 84, 83, 82, 81, 81, 80, 79, 78, 78, 77,
  76, 75, 75, 74, 74, 73, 73, 72, 72, 71, 71, 71, 70, 70, 70, 70, 70,
];

/** The steps the next field's enemies move at the end of a journey, as an ordinary crossing. */
export const NEXT_FIELD_WAKE_STEPS = 55;

/** The largest entry slope: up to 3 the curve stays monotone (no overshoot, never backwards). */
export const MAX_ENTRY_SLOPE = 3;

/**
 * The entry slope of a journey (decision 225): the tank's speed along the path on the jump frame,
 * in path lengths per planned journey (`v * planned / distance`), clamped to 0..3.
 */
export function entrySlope(speedAlongPath: number, planned: number, distance: number): number {
  if (!(distance > 0)) return 0;
  return Math.min(MAX_ENTRY_SLOPE, Math.max(0, (speedAlongPath * planned) / distance));
}

/**
 * The share of the way covered at `t` (0 to 1) of a journey: a cubic Hermite curve that starts at
 * the entry slope `slope` and ends at rest, `(t^3 - 2t^2 + t) * slope + (3t^2 - 2t^3)`.
 */
export function journeyProgress(t: number, slope: number): number {
  const x = Math.min(1, Math.max(0, t));
  return (x * x * x - 2 * x * x + x) * slope + (3 * x * x - 2 * x * x * x);
}

/** The planned steps of a journey that leaves a field `distance` fields from the centre. */
export function journeySteps(distance: number): number {
  const index = Math.min(JOURNEY_STEPS.length - 1, Math.max(0, Math.floor(distance)));
  return JOURNEY_STEPS[index];
}
