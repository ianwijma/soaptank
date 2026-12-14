/**
 * The light the background is drawn at: the world light of the player's field, blended into the
 * next field's light while a transit carries the camera there. Render only; reads the world,
 * changes nothing. Decisions 140, 146, 148; plan docs/art-direction-plan.md section 4.
 */
import { clamp } from '../core/math';
import { fieldRadius } from '../core/field-radius';
import type { Field, Vec } from '../core/types';
import { NO_FIELD_LIGHT, transitLight, worldLight } from '../core/world-light';

/** What the light reads of a world: a structural subset of `World`. */
export interface LightWorld {
  /** The test arena has no field: full light. */
  readonly arena: boolean;
  /** The field the player is in (the one the camera leaves during a transit). */
  readonly currentWrapper: Pick<Field, 'col' | 'row' | 'scale' | 'boss'>;
  /** In the current field's own pixels. */
  readonly player: Vec;
  readonly transit: {
    next: Pick<Field, 'col' | 'row'>;
    target: Vec;
    direction: Vec;
  } | null;
}

/**
 * A fixed light for every picture, set by the fixtures page (`light=`); null otherwise. It lives
 * here so that the one function the game draws its background light with honours it.
 */
export const backgroundLightOverride: { value: number | null } = { value: null };

/**
 * How far the avatar has gone from the edge of the old field to the spot it stops at in the new
 * one, 0..1: the share of the transit's camera move. The avatar leaves at the old field's radius
 * and the transit ends when it reaches `target`; both are measured along the transit direction.
 */
export function transitProgress(world: LightWorld): number {
  const tr = world.transit;
  if (!tr) return 0;
  const start = fieldRadius(world.currentWrapper),
    along = (v: Vec) => v.x * tr.direction.x + v.y * tr.direction.y,
    span = along(tr.target) - start;
  return span > 0 ? clamp((along(world.player) - start) / span, 0, 1) : 1;
}

/** Arena or no world: `NO_FIELD_LIGHT`; a field: its world light; in transit: the blend. */
export function backgroundLightOf(world: LightWorld | null | undefined): number {
  if (backgroundLightOverride.value !== null) return backgroundLightOverride.value;
  if (!world || world.arena) return NO_FIELD_LIGHT;
  const here = worldLight(world.currentWrapper.col, world.currentWrapper.row);
  const tr = world.transit;
  if (!tr) return here;
  return transitLight(here, worldLight(tr.next.col, tr.next.row), transitProgress(world));
}
