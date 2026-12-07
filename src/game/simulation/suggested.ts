import type { TankDesign } from '../core/types';
import type { Random } from '../core/math';
import { mixedSeed } from './pinata';
import type { UsableTank } from './usable-tanks';

/**
 * The Suggested section of the upgrade screen (plan, workstream H, "As the player's tank";
 * decisions rows 26, 55, 56 and 58, 2026-12-07): four tanks, the player's favorites first, the
 * rest random usable tanks.
 */
export const SUGGESTED_COUNT = 4;
/** At most this many of the four are favorites, so at least one is random. */
export const SUGGESTED_FAVORITES_MAX = 3;

/**
 * The seed of the suggestions' own random stream: the run's seed mixed with a number of its own,
 * so it differs from the run's stream and the piñata's. The rules never read it, so adding it
 * moves no recorded run.
 */
export function suggestSeed(seed: number): number {
  return mixedSeed(seed, 0x5bd1e995);
}

/** One uniform draw from the pool; the drawn item leaves it. */
function draw<T>(pool: T[], rng: Random): T {
  return pool.splice(Math.floor(rng.next() * pool.length), 1)[0];
}

/**
 * What the Suggested section shows. `usable` is every tank the player can use now (one entry per
 * id), `favorites` the ids the player marked (an id with no usable tank is not suggested).
 *
 * - Up to `SUGGESTED_FAVORITES_MAX` usable favorites come first. With more favorites than that, a
 *   draw picks which ones (the favorites in the order they were marked, otherwise).
 * - The other slots, at least one, are random usable tanks that are not shown yet, so a player
 *   with no favorites sees four random tanks and an empty favorite slot is filled the same way.
 * - With fewer than four usable tanks, all of them are shown.
 * - The tank the player drives now (`currentId`) is never suggested, not even as a favorite
 *   (decisions row 61): it stays in the Browse list.
 *
 * The draws come from `rng`, the suggestions' own stream. No draw is made when none is needed.
 */
export function pickSuggested(
  usable: readonly UsableTank[],
  favorites: readonly string[],
  rng: Random,
  currentId?: string,
): TankDesign[] {
  const byId = new Map(
    usable
      .filter((found) => found.tank.id !== currentId)
      .map((found) => [found.tank.id, found.tank]),
  );
  const total = Math.min(SUGGESTED_COUNT, byId.size);
  const pool = [...new Set(favorites)].flatMap((id) => byId.get(id) ?? []);
  const shown: TankDesign[] = [];
  const wanted = Math.min(SUGGESTED_FAVORITES_MAX, pool.length, total);
  if (pool.length <= wanted) shown.push(...pool);
  else while (shown.length < wanted) shown.push(draw(pool, rng));
  const rest = [...byId.values()].filter((tank) => !shown.includes(tank));
  while (shown.length < total) shown.push(draw(rest, rng));
  return shown;
}
