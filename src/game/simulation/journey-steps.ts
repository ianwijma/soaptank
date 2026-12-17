// The photoreal test's planned transit length (docs/photoreal-test-spec.md, section 4.2): used only
// by a World made with the `journey` option, set by the hidden switch. One integer per distance,
// so no float curve runs in the rules.

/**
 * Steps of a journey by distance in fields (index 0..60), at 50 steps a second. Generated once as
 * `round(50 * journeySeconds(d))` with
 * `journeySeconds(d) = 7 + (1.5 - 7) * smoothstep(d / 60)` (`smoothstep(x) = x * x * (3 - 2 * x)`),
 * the formula of `design/photoreal-lab/live/journeys/journeys.js` (JOURNEY_SECONDS_CENTRE 7.0,
 * JOURNEY_SECONDS_FAR 1.5, WORLD_LIGHT_FAR 60). This table is the source, not the formula.
 */
export const JOURNEY_STEPS: readonly number[] = [
  350, 350, 349, 348, 346, 345, 342, 340, 337, 333, 330, 326, 321, 317, 312, 307, 302, 296, 291,
  285, 279, 273, 266, 260, 253, 247, 240, 233, 226, 219, 213, 206, 199, 192, 185, 178, 172, 165,
  159, 152, 146, 140, 134, 129, 123, 118, 113, 108, 104, 99, 95, 92, 88, 85, 83, 80, 79, 77, 76, 75,
  75,
];

/** The steps the next field's enemies move at the end of a journey, as an ordinary crossing. */
export const NEXT_FIELD_WAKE_STEPS = 55;

/** The eased share of the way covered at `t` (0 to 1) of a journey: 6t^5 - 15t^4 + 10t^3. */
export function smootherstep(t: number): number {
  return t * t * t * (t * (6 * t - 15) + 10);
}

/** The planned steps of a journey that leaves a field `distance` fields from the centre. */
export function journeySteps(distance: number): number {
  const index = Math.min(JOURNEY_STEPS.length - 1, Math.max(0, Math.floor(distance)));
  return JOURNEY_STEPS[index];
}
