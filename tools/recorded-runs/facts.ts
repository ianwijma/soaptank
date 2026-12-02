import type { Projectile } from '../../src/game/core/types';
import type { World } from '../../src/game/simulation/world';

/*
 * Facts for the weapon runs. Each is a function of the world after a frame that may keep memory,
 * and is called once a frame in the recording and in the replay. A fact must be something that
 * only the weapon's own rule can cause: not a cooldown, and not the work of another gun.
 */

/** Smallest turn of a projectile's angle, in degrees, that counts as steering. */
const TURN = 3;

/** Does a projectile of the player's, or an enemy's, turn after it was made? Only homing and wobbling ones do. */
export class Turning {
  private readonly first = new Map<number, number>();
  seen(world: World, matches: (bullet: Projectile) => boolean) {
    let turned = false;
    for (const bullet of world.bullets) {
      if (bullet.dead || !matches(bullet)) continue;
      const first = this.first.get(bullet.uid);
      if (first === undefined) this.first.set(bullet.uid, bullet.angle);
      else if (Math.abs(bullet.angle - first) > TURN) turned = true;
    }
    return turned;
  }
}

/** Did an enemy lose life, or die, since this was last asked? */
export class Damage {
  private lives = new Map<number, number>();
  private kills = 0;
  dealt(world: World) {
    let hurt = world.stats.kills > this.kills;
    this.kills = world.stats.kills;
    const lives = new Map<number, number>();
    for (const enemy of world.field.enemies) {
      const before = this.lives.get(enemy.uid);
      if (before !== undefined && enemy.life < before) hurt = true;
      lives.set(enemy.uid, enemy.life);
    }
    this.lives = lives;
    return hurt;
  }
}

/**
 * One custom enemy tank, followed from the frame it first stands in the field. What it does is
 * counted only if it is this tank (by its uid, which its projectiles carry as their owner), in
 * the field where the avatar is.
 */
export class Carrier {
  uid: number | undefined;
  /** The highest uid in the field when the carrier appeared: later tanks were made after it. */
  newest = 0;
  constructor(readonly designId: string) {}
  appeared = (world: World) => {
    if (this.uid === undefined) {
      const tank = world.field.enemies.find((e) => e.design.id === this.designId && !e.dead);
      if (tank) {
        this.uid = tank.uid;
        this.newest = Math.max(...world.field.enemies.map((e) => e.uid));
      }
    }
    return this.uid !== undefined;
  };
  /** The carrier, while it is alive in the field of the avatar. */
  tank(world: World) {
    return world.field.enemies.find((e) => e.uid === this.uid && !e.dead);
  }
  /** Enemy projectiles of this carrier, alive now, that match. */
  shots(world: World, matches: (bullet: Projectile) => boolean = () => true) {
    return world.bullets.filter(
      (bullet) => !bullet.dead && bullet.enemy && bullet.owner === this.uid && matches(bullet),
    );
  }
}
