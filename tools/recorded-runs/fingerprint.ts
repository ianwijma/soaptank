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
    // The frame of each mounted part's animation, which hit tests read. Only a tank whose poses
    // the world advances is read (`has`), so reading creates nothing. Parts that share a key
    // share one pose, and a part without a timeline has none. Status, infection and forcefield
    // clips are not read: a read of one that is not held would make a fallback pose.
    if (poses.has(t)) {
      const seen = new Set<string>();
      for (const part of t.design.parts) {
        if (seen.has(part.key) || !poses.art.hasPartTimeline(part.type)) continue;
        seen.add(part.key);
        hash.number(poses.partClip(t, part).frame);
      }
    }
  };
  const tanks = (list: readonly Tank[]) => {
    hash.number(list.length);
    for (const t of list) tank(t);
  };

  tank(world.player);
  tanks(field.enemies);
  tanks(world.allies);

  // `world.fields` is a Map: its order is insertion order, the same in every run. Enemies of a
  // field the player has left wait in the field cache, which has public readers.
  hash.number(world.fields.size);
  for (const [key, other] of world.fields) {
    hash.string(key);
    hash.bool(other.cleared);
    hash.bool(other.boss);
    maybeBool(hash, other.destroyed);
    hash.number(other.scale);
    if (other === field) {
      hash.bool(true);
      continue;
    }
    const stored = world.cache.get(other.col, other.row);
    hash.bool(stored !== undefined);
    tanks(stored ? stored.enemies.map((entry) => entry.tank) : other.enemies);
  }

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
      bullet.infectionTries,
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
