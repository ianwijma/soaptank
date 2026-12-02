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

export function fingerprint(world: World): string {
  const hash = new Hash();
  hash.number(world.rng.state);
  hash.string(world.mode);
  hash.number(world.mapMode);
  for (const key of STATS) hash.number(world.stats[key]);
  hash.number(world.progression.level);
  hash.number(world.progression.history.length);
  for (const design of world.progression.history) hash.string(design.id);
  const field = world.field;
  hash.number(field.col);
  hash.number(field.row);
  hash.bool(field.cleared);
  hash.bool(field.boss);
  hash.number(world.fields.size);

  const player = world.player;
  hash.number(player.uid);
  hash.number(player.x);
  hash.number(player.y);
  hash.number(player.rotation);
  hash.number(player.velocity.x);
  hash.number(player.velocity.y);
  hash.number(player.life);
  hash.number(player.maxLife);
  hash.string(player.design.id);

  const tanks = (list: readonly Tank[]) => {
    hash.number(list.length);
    for (const tank of list) {
      hash.number(tank.uid);
      hash.number(tank.x);
      hash.number(tank.y);
      hash.number(tank.rotation);
      hash.number(tank.life);
      hash.bool(tank.dead);
      hash.string(tank.design.id);
    }
  };
  tanks(field.enemies);
  tanks(world.allies);

  hash.number(world.bullets.length);
  for (const bullet of world.bullets) {
    hash.string(bullet.kind);
    hash.number(bullet.x);
    hash.number(bullet.y);
    hash.number(bullet.angle);
    hash.bool(bullet.dead);
  }
  hash.number(world.pickups.length);
  for (const pickup of world.pickups) {
    hash.number(pickup.x);
    hash.number(pickup.y);
  }

  hash.number(world.shake.position.x);
  hash.number(world.shake.position.y);
  hash.number(world.shake.remaining);
  hash.bool(world.transit !== null);
  hash.bool(world.bossTriggered);
  hash.bool(world.bossDefeated);
  return hash.hex();
}
