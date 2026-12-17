import type { Tank } from '../../src/game/core/types';
import type { World } from '../../src/game/simulation/world';

/*
 * A short hash of the rule state, the same in Bun and in a browser: numbers go in by their
 * float64 bits, strings by char codes, and two 32-bit lanes (FNV-1a and a multiplicative mix)
 * are mixed with Math.imul only. It reads the World and changes nothing in it.
 */
class Hash {
  private a = 0x811c9dc5;
  private b = 0x9e3779b9;
  private readonly view = new DataView(new ArrayBuffer(8));

  private word(value: number) {
    this.a = Math.imul(this.a ^ value, 0x01000193);
    this.b = Math.imul(this.b ^ value, 0x85ebca6b);
    this.b ^= this.b >>> 15;
  }
  number(value: number) {
    // One NaN, whatever payload an engine gives it.
    this.view.setFloat64(0, value);
    if (Number.isNaN(value)) {
      this.view.setUint32(0, 0x7ff80000);
      this.view.setUint32(4, 0);
    }
    this.word(this.view.getUint32(0));
    this.word(this.view.getUint32(4));
  }
  bool(value: boolean) {
    this.word(value ? 1 : 0);
  }
  string(value: string) {
    this.word(value.length);
    for (let i = 0; i < value.length; i++) this.word(value.charCodeAt(i));
  }
  hex() {
    const lane = (value: number) => (value >>> 0).toString(16).padStart(8, '0');
    return lane(this.a) + lane(this.b);
  }
}

// A fixed key order: Stats is an object, and its order is not the hash's to rely on.
const STATS = [
  'damageDone',
  'enemyShots',
  'friendlyMissed',
  'enemyMissed',
  'kills',
  'deadheads',
  'fighters',
  'sumo',
  'collected',
  'completed',
  'visited',
  'shots',
  'frames',
] as const;

// A fixed order for Tank.status, a record whose key order the hash does not rely on.
const STATUSES = ['stun', 'jam', 'sticky', 'ink', 'weaken', 'infect'] as const;

/** An optional number: whether it is there, then its value. */
const maybe = (hash: Hash, value: number | undefined) => {
  hash.bool(value !== undefined);
  hash.number(value ?? 0);
};
const maybeBool = (hash: Hash, value: boolean | undefined) => {
  hash.bool(value !== undefined);
  hash.bool(value ?? false);
};

export function fingerprint(world: World): string {
  const hash = new Hash();
  hash.number(world.rng.state);
  hash.string(world.mode);
  // mapMode is in on purpose: `cycleMap` reflows the edit slider, and `World.canEdit` reads it.
  hash.number(world.mapMode);
  hash.bool(world.secondaryHelpSeen);
  hash.number(world.secondaryCounter);
  for (const key of STATS) hash.number(world.stats[key]);
  hash.number(world.progression.level);
  hash.number(world.progression.history.length);
  for (const design of world.progression.history) hash.string(design.id);
  hash.number(world.growth);
  hash.bool(world.cameFrom !== null);
  if (world.cameFrom) {
    hash.number(world.cameFrom.col);
    hash.number(world.cameFrom.row);
  }
  const field = world.field;
  hash.number(field.col);
  hash.number(field.row);
  hash.bool(field.cleared);
  hash.bool(field.boss);

  const poses = world.poses;
  const tank = (t: Tank) => {
    hash.number(t.uid);
    hash.number(t.x);
    hash.number(t.y);
    hash.number(t.rotation);
    hash.number(t.velocity.x);
    hash.number(t.velocity.y);
    hash.number(t.life);
    hash.number(t.maxLife);
    hash.number(t.reward);
    hash.bool(t.boss);
    hash.bool(t.dead);
    hash.bool(t.dataActive);
    hash.string(t.design.id);
    for (const key of STATUSES) hash.number(t.status[key]);
    hash.number(t.infectCounter);
    hash.bool(t.stunned);
    hash.number(t.shield);
    hash.number(t.hurtCounter);
    hash.number(t.forcefield);
    hash.bool(t.forcefieldReady);
    hash.number(t.forcefieldCounter);
    hash.bool(t.teleportReady);
    hash.number(t.age);
    hash.number(t.guns.length);
    for (const gun of t.guns) {
      hash.number(gun.counter);
      hash.number(gun.angle);
      hash.number(gun.burst);
      hash.number(gun.burstTimer);
    }
    // What hit tests read of the parts: which are lost or hidden (Set order is insertion order)
    // and which are mounted as display children.
    hash.number(t.removedParts.size);
    for (const key of t.removedParts) hash.string(key);
    hash.number(t.hiddenParts.size);
    for (const key of t.hiddenParts) hash.string(key);
    hash.number(t.displayChildren.length);
    for (const child of t.displayChildren) hash.string(child);
    hash.number(t.degradation.debt);
    // Where the tank's artwork stands in its frame. Only `phase` is read: it never creates a
    // pose. `partClip` and the other clip reads make a fallback pose for a part, status or
    // field the world holds none for, and the PoseReader has no public way to ask first, so the
    // frame of each part's own clip is not hashed.
    const phase = poses.phase(t);
    hash.bool(phase !== undefined);
    hash.number(phase?.frame ?? -1);
    hash.string(phase?.phase ?? '');
  };
  const tanks = (list: readonly Tank[]) => {
    hash.number(list.length);
    for (const t of list) tank(t);
  };

  tank(world.player);
  tanks(field.enemies);
  tanks(world.allies);

  // `world.fields` is a Map: its order is insertion order, the same in every run. A field's own
  // live enemies are hashed (the current field's are above), and so is its field cache entry,
  // which a revisit restores from: the scale, `destroyed`, and each enemy's restore position.
  hash.number(world.fields.size);
  for (const [key, other] of world.fields) {
    hash.string(key);
    hash.bool(other.cleared);
    hash.bool(other.boss);
    maybeBool(hash, other.destroyed);
    hash.number(other.scale);
    hash.number(other.tutorial);
    if (other !== field) tanks(other.enemies);
    const stored = world.cache.get(other.col, other.row);
    hash.bool(stored !== undefined);
    if (!stored) continue;
    hash.number(stored.scale);
    hash.bool(stored.destroyed);
    hash.number(stored.enemies.length);
    for (const entry of stored.enemies) {
      hash.number(entry.x);
      hash.number(entry.y);
      hash.number(entry.rotation);
      tank(entry.tank);
    }
  }

  // `world.bullets`, `pickups` and `allies` read the current field's runtime, which the World
  // makes on first use and offers no way to look at without making. On a world that has not
  // stepped, that is one FieldRuntime of empty arrays, timers at -1 and a field reference: no
  // rule state, no rng, and the first step makes the same object anyway. A test proves a run
  // that is fingerprinted every frame ends identical to one that never is.
  hash.number(world.bullets.length);
  for (const bullet of world.bullets) {
    hash.number(bullet.uid);
    hash.string(bullet.kind);
    hash.number(bullet.x);
    hash.number(bullet.y);
    hash.number(bullet.angle);
    hash.number(bullet.heading);
    hash.number(bullet.speed);
    hash.number(bullet.damage);
    hash.number(bullet.radius);
    hash.number(bullet.owner);
    hash.bool(bullet.enemy);
    hash.number(bullet.age);
    hash.number(bullet.life);
    hash.number(bullet.explode);
    hash.number(bullet.orbit);
    hash.number(bullet.targetId ?? -1);
    hash.bool(bullet.dead);
    hash.string(bullet.status ?? '');
    hash.number(bullet.hit.size);
    for (const id of bullet.hit) hash.number(id);
    for (const value of [
      bullet.health,
      bullet.build,
      bullet.splashDamage,
      bullet.bounces,
      bullet.scatter,
      bullet.detonating,
      bullet.beamLength,
      bullet.contactFrames,
      bullet.trailCounter,
      // Was the infect shot's retry count, gone with decision 189; the slot stays so the
      // fingerprints of runs without the Infector do not change.
      undefined,
      bullet.motion?.x,
      bullet.motion?.y,
      bullet.origin?.x,
      bullet.origin?.y,
    ])
      maybe(hash, value);
    for (const value of [
      bullet.returning,
      bullet.stopped,
      bullet.missExempt,
      bullet.movementEnabled,
      bullet.mineState?.armed,
    ])
      maybeBool(hash, value);
  }
  hash.number(world.pickups.length);
  for (const pickup of world.pickups) {
    hash.number(pickup.x);
    hash.number(pickup.y);
    hash.number(pickup.vx);
    hash.number(pickup.vy);
    hash.number(pickup.value);
    hash.bool(pickup.collected);
    hash.bool(pickup.forced);
    hash.bool(pickup.dead);
  }

  hash.number(world.shake.position.x);
  hash.number(world.shake.position.y);
  hash.number(world.shake.remaining);
  hash.bool(world.transit !== null);
  hash.bool(world.bossTriggered);
  hash.bool(world.bossDefeated);
  return hash.hex();
}
