// The cleared pulse of the photoreal arena rim (decision 231): when the last enemy of an arena is
// beaten, the arena's edge pulses. The first PULSE_ARENAS arenas of a run breathe until the player
// leaves; later arenas show one shimmer that travels once round the rim. Render-side memory only:
// it reads `Field.cleared`, `stats.visited` and `stats.frames`, is not saved and writes nothing to
// the world. A field that is already cleared when first seen (the start field, a revisit) is quiet.

import type { Field } from '../../core/types';

/** The first this many arenas of a run (`stats.visited` 1..3) breathe; the start field is 0. */
export const PULSE_ARENAS = 3;
/** Frames of one breath, of the single shimmer round the rim, and of the ease in. */
export const BREATHE_PERIOD = 90;
export const SHIMMER_FRAMES = 50;
export const EASE_FRAMES = 15;
/** The steady breathing level shown with reduced motion (a slightly brighter rim, no animation). */
export const STEADY_LEVEL = 0.6;

export type PulseKind = 'breathe' | 'shimmer';

export interface PulseLevel {
  /** 0..1: how far the rim is lifted (the shader raises line and sheen by it). */
  breathe: number;
  /** 0 when off, else 0..1 progress of the arc travelling round the rim. */
  shimmer: number;
}

const OFF: PulseLevel = { breathe: 0, shimmer: 0 };

/** The arena count of the run (`stats.visited`) decides the kind. */
export function pulseKind(visited: number): PulseKind {
  return visited >= 1 && visited <= PULSE_ARENAS ? 'breathe' : 'shimmer';
}

interface Seen {
  cleared: boolean;
  pulse: { kind: PulseKind; at: number } | null;
}

export class ClearedPulse {
  private readonly seen = new WeakMap<Field, Seen>();
  private current: Field | null = null;

  /** Once per draw for the current field; a field that stopped being current forgets its pulse. */
  update(field: Field, cleared: boolean, visited: number, frame: number) {
    if (this.current && this.current !== field) {
      const left = this.seen.get(this.current);
      if (left) left.pulse = null;
    }
    this.current = field;
    const state = this.seen.get(field);
    if (!state) {
      // First sight: a field already cleared (start field, revisit) does not pulse.
      this.seen.set(field, { cleared, pulse: null });
      return;
    }
    if (!state.cleared && cleared) state.pulse = { kind: pulseKind(visited), at: frame };
    else if (!cleared) state.pulse = null;
    state.cleared = cleared;
  }

  level(field: Field, frame: number, reduced: boolean): PulseLevel {
    const pulse = this.seen.get(field)?.pulse;
    if (!pulse) return OFF;
    const t = Math.max(0, frame - pulse.at);
    if (pulse.kind === 'breathe') {
      if (reduced) return { breathe: STEADY_LEVEL, shimmer: 0 };
      const ease = Math.min(1, t / EASE_FRAMES);
      const smooth = ease * ease * (3 - 2 * ease);
      const wave = 0.5 - 0.5 * Math.cos((2 * Math.PI * t) / BREATHE_PERIOD);
      // Never fully dark while it runs: a 0.4 floor, so the arena reads cleared between breaths.
      return { breathe: smooth * (0.4 + 0.6 * wave), shimmer: 0 };
    }
    if (t >= SHIMMER_FRAMES) return OFF;
    // One shimmer: steady and slightly bright for its length with reduced motion, then gone.
    if (reduced) return { breathe: STEADY_LEVEL, shimmer: 0 };
    return { breathe: 0, shimmer: Math.max(t / SHIMMER_FRAMES, 1e-3) };
  }
}
