/**
 * The clock render-only animation reads (the beam view's wobble, strand twist and splash phase):
 * wall-clock milliseconds, or a value a fixture pinned so a capture is the same every time. Render
 * side only; never read it from a rule. Same pattern as `pinWorldLight`.
 */
let pinned: number | null = null;

/** Fixture only: freeze the render clock at `ms` (null releases it). */
export function pinRenderTime(ms: number | null) {
  pinned = ms;
}

/** Render time in milliseconds. */
export const renderTimeMs = (): number => pinned ?? performance.now();
