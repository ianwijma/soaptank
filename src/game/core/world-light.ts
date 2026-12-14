/**
 * World light: how light the water is at a field. Pure, no state, never written back.
 * Plan: docs/art-direction-plan.md section 4. Decisions 140 (distance from the centre, every
 * direction alike), 146 (fully dark from 60 fields out) and 148 (no field means full light).
 */
import * as exactMath from './exact-math';
import { clamp } from './math';

/** Distance in fields from the start at which the water is fully dark (decision 146). */
export const WORLD_LIGHT_FAR = 60;

/** The light of every place that is not a field: arena, editor, workshop, library (decision 148). */
export const NO_FIELD_LIGHT = 1;

/** Standard clamped Hermite step: 0 at or below e0, 1 at or above e1. */
export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Light 1 (lightest) at the start field (0,0), falling to 0 (darkest) at WORLD_LIGHT_FAR. */
export function worldLight(col: number, row: number): number {
  return 1 - smoothstep(0, WORLD_LIGHT_FAR, exactMath.hypot(col, row));
}

/** Blends the old field's light into the new one over a transit; progress is clamped to 0..1. */
export function transitLight(fromLight: number, toLight: number, progress: number): number {
  const p = clamp(progress, 0, 1);
  return fromLight * (1 - p) + toLight * p;
}
