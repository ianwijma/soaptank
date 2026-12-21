import type { WorldCommand } from '../core/commands';
import { PLAYER_MAX_LEVEL } from '../core/tiers';
import type { TankDesign } from '../core/types';
import { fitsInField } from './arena';
import { fieldConnectionKey, type World } from './world';
import { healTank } from './tank';
import { direction } from '../core/math';

/**
 * The developer cheats (`dev-*` commands): rules for preview and development builds. A world
 * refuses every one unless `world.devTools` is set; an accepted one is noted in
 * `world.cheatsUsed`. Units stay per frame: nothing here reads a clock.
 */
export type DevCommand = Extract<WorldCommand, { type: `dev-${string}` }>;

/**
 * The one predicate behind `dev-unlock-all`: the level the unlock checks judge by. With the cheat
 * on, every tank and part counts as unlocked and allowed (the top level); off, the run's level.
 * Consulted by `World.getOffers` (upgrade offers), `World.usableOffers` (the usable list and
 * suggestions) and `World.withinClassLimit` (offers, `place-upgrade`, `edit-player`, edit).
 */
export const unlockLevel = (world: World) =>
  world.devUnlockAll ? PLAYER_MAX_LEVEL : world.progression.level;
/** Whether the checks treat the first boss as beaten; with `dev-unlock-all`, yes. */
export const unlockBossBeaten = (world: World) => world.devUnlockAll || world.firstBossBeaten;

/** The largest crowd one `dev-spawn-enemy` makes. */
export const DEV_SPAWN_MAX = 20;
/** How far from the player a spawned enemy first tries to stand. */
const SPAWN_DISTANCE = 160;
const SPAWN_TRIES = 12;

/** Applies a `dev-*` command; false when refused (also every command while `devTools` is off). */
export function applyDevCommand(world: World, command: DevCommand): boolean {
  if (!world.devTools || !apply(world, command)) return false;
  world.cheatsUsed.add(command.type);
  world.revision++;
  return true;
}

function apply(world: World, command: DevCommand): boolean {
  const player = world.player;
  switch (command.type) {
    case 'dev-invisible':
      world.devInvisible = command.on;
      if (command.on) forgetPlayer(world);
      return true;
    case 'dev-invulnerable':
      world.invulnerable = command.on;
      return true;
    case 'dev-enemy-fire':
      world.enemyFire = command.on;
      return true;
    case 'dev-heal':
      if (player.life <= 0) return false;
      healTank(player, player.maxLife);
      return true;
    case 'dev-growth': {
      if (!Number.isFinite(command.amount)) return false;
      world.growth = Math.min(
        world.growthLength,
        Math.max(0, world.growth + Math.trunc(command.amount)),
      );
      return true;
    }
    case 'dev-rank-up':
      if (world.progression.level >= PLAYER_MAX_LEVEL) return false;
      // The next step's `checkProgression` runs the normal level-up.
      world.growth = world.growthLength;
      return true;
    case 'dev-unlock-all':
      world.devUnlockAll = command.on;
      return true;
    case 'dev-kill-self':
      if (player.life <= 0) return false;
      player.life = 0;
      // Damage resolves these two at once; any other level waits for the step's `checkProgression`.
      if (world.arena) world.respawnInArena();
      else if (world.progression.level === 0) world.escapeAtLevelZero();
      return true;
    case 'dev-teleport':
      return teleport(world, command.col, command.row);
    case 'dev-pull-bubbles':
      for (const pickup of world.runtimeFor(world.currentWrapper).pickups) {
        pickup.forced = true;
        pickup.scattering = false;
      }
      return true;
    case 'dev-clear-field':
      for (const enemy of [...world.currentWrapper.enemies]) world.kill(enemy);
      return true;
    case 'dev-spawn-enemy':
      return spawnEnemies(world, command.count);
  }
}

/** Enemies that already aim at the player let go of it, so the cheat works at once. */
function forgetPlayer(world: World) {
  for (const field of world.fields.values())
    for (const enemy of field.enemies)
      for (const gun of enemy.guns) {
        if (gun.targeting?.target === world.player) gun.targeting.target = null;
        if (gun.behaviorTarget?.target === world.player) gun.behaviorTarget.target = null;
        if (gun.turretTarget === world.player) gun.turretTarget = null;
      }
}

/**
 * Moves the run to another field (`col`, `row`) by the game's own crossing: the map position is
 * set on the target's neighbour nearest the current field, then the normal jump crosses into the
 * target. Rows grow southward, columns eastward. The crossing plays out in the following steps.
 * Refused in the arena (no crossing), outside play, and for the current field. The connection the
 * borrowed position would draw on the map is taken away again.
 */
function teleport(world: World, col: number, row: number) {
  if (!Number.isInteger(col) || !Number.isInteger(row) || world.arena) return false;
  if (world.mode !== 'playing' && world.mode !== 'transit') return false;
  const here = world.mapPosition;
  const dCol = col - here.col;
  const dRow = row - here.row;
  if (dCol === 0 && dRow === 0) return false;
  const dir =
    Math.abs(dCol) >= Math.abs(dRow) ? { x: Math.sign(dCol), y: 0 } : { x: 0, y: Math.sign(dRow) };
  const from = { col: col - dir.x, row: row - dir.y };
  const borrowed = from.col !== here.col || from.row !== here.row;
  const key = fieldConnectionKey(from, { col, row });
  const had = world.connections.has(key);
  world.mapPosition = from;
  world.jump(dir);
  if (borrowed && !had) world.connections.delete(key);
  return true;
}

/** Spawns `count` enemies of the kinds the current field holds, around the player, inside it. */
function spawnEnemies(world: World, count: number) {
  if (!Number.isInteger(count) || count < 1 || count > DEV_SPAWN_MAX) return false;
  const field = world.currentWrapper;
  const kinds: TankDesign[] = field.enemies
    .filter((enemy) => !enemy.dead && !enemy.pinata && !enemy.boss && enemy.bayOwner === undefined)
    .map((enemy) => enemy.design);
  if (!kinds.length) return false;
  for (let i = 0; i < count; i++) {
    const design = kinds[world.rng.int(0, kinds.length - 1)];
    let at = { x: 0, y: 0 };
    for (let tries = 0; tries < SPAWN_TRIES; tries++) {
      const ring = direction(world.rng.int(0, 359), SPAWN_DISTANCE - tries * 10);
      const point = { x: world.player.x + ring.x, y: world.player.y + ring.y };
      if (fitsInField(design, point, field)) {
        at = point;
        break;
      }
    }
    world.spawnEnemy(design, at, field);
  }
  return true;
}
