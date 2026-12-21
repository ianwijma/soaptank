import type { World } from './world';

/** How many enemy designs get their own count, most numerous first. */
export const CENSUS_TOP_ENEMY_DESIGNS = 5;

/**
 * What is alive in the world, as counts, for the developer tools' performance panel. A pure
 * read: nothing here changes the world or is read by a rule.
 *
 * Keys (all whole numbers, absent keys are 0):
 * - `tanks`: player, allies and enemies that are not dead; `tanks.player` (0 or 1), `tanks.allies`,
 *   `tanks.enemies` of the fields on stage (two while crossing)
 * - `enemy:<design id>`: the most numerous enemy designs, at most `CENSUS_TOP_ENEMY_DESIGNS`
 * - `bullets` and `bullet:<kind>`: shots of the fields on stage, by weapon kind
 * - `bubbles`: pickups of the fields on stage that are not collected or dead
 * - `effects`: queued and running effects (the fx particles) of the fields on stage
 * - `fields`: fields the run has loaded so far
 */
export function censusOf(world: World): Record<string, number> {
  const census: Record<string, number> = {};
  const add = (key: string, n = 1) => {
    census[key] = (census[key] ?? 0) + n;
  };

  const player = world.player;
  const playerAlive = player !== undefined && !player.dead;
  if (playerAlive) add('tanks.player');

  const designs = new Map<string, number>();
  // The fields on stage, read without `activeFields()`: that makes a runtime for a field that has
  // none yet, and a census must not add state to the world.
  const onStage = world.transit
    ? [world.currentWrapper, world.transit.next]
    : [world.currentWrapper];
  for (const field of onStage) {
    for (const enemy of field.enemies) {
      if (enemy.dead) continue;
      add('tanks.enemies');
      designs.set(enemy.design.id, (designs.get(enemy.design.id) ?? 0) + 1);
    }
    const runtime = world.peekRuntime(field);
    if (!runtime) continue;
    for (const ally of runtime.allies) if (!ally.dead) add('tanks.allies');
    for (const bullet of runtime.bullets) {
      add('bullets');
      add(`bullet:${bullet.kind}`);
    }
    for (const pickup of runtime.pickups) if (!pickup.collected && !pickup.dead) add('bubbles');
    add('effects', runtime.effects.length + runtime.queuedEffectRequests.length);
  }
  census.tanks =
    (census['tanks.player'] ?? 0) + (census['tanks.enemies'] ?? 0) + (census['tanks.allies'] ?? 0);
  const top = [...designs].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  for (const [id, n] of top.slice(0, CENSUS_TOP_ENEMY_DESIGNS)) census[`enemy:${id}`] = n;
  census.fields = world.fields.size;
  return census;
}
