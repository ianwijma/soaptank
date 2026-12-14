/**
 * Where the renderer gets the world light of the picture it draws: the light of the field the
 * player is in, blended into the next field's light while a transit runs, or a value a fixture
 * pinned (`?light=`, plan section 4). Render side; every consumer (HUD, background, atlas) reads
 * it here. The pure curve is `core/world-light.ts`.
 */
import { fieldRadius } from '../core/field-radius';
import { NO_FIELD_LIGHT, transitLight, worldLight } from '../core/world-light';
import type { World } from '../simulation/world';

let pinned: number | null = null;

/** Fixture only: pin the light for every consumer (null releases it). */
export function pinWorldLight(light: number | null) {
  pinned = light;
}

/**
 * How far the crossing has come, 0..1: from the field's edge (where the transit starts) to the
 * place the avatar must reach (where it ends). Continuous, so the light has no jump on arrival.
 */
export function transitProgress(world: World): number {
  const transit = world.transit;
  if (!transit) return 0;
  const dir = transit.direction;
  const along = (p: { x: number; y: number }) => p.x * dir.x + p.y * dir.y;
  const start = fieldRadius(world.currentWrapper);
  const end = along(transit.target);
  if (end <= start) return 1;
  return Math.max(0, Math.min(1, (along(world.player) - start) / (end - start)));
}

/**
 * The world light at the player now: a pinned value first; no world (menus, editor, workshop,
 * library) or the test arena is `NO_FIELD_LIGHT` (decision 148); else the field's light, blended
 * into the next field's during a transit.
 */
export function fieldLight(world: World | null | undefined): number {
  if (pinned !== null) return pinned;
  if (!world || world.arena) return NO_FIELD_LIGHT;
  const here = worldLight(world.currentWrapper.col, world.currentWrapper.row);
  const transit = world.transit;
  if (!transit) return here;
  return transitLight(here, worldLight(transit.next.col, transit.next.row), transitProgress(world));
}
