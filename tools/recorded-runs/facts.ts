import type { Projectile } from '../../src/game/core/types';
import type { World } from '../../src/game/simulation/world';

/*
 * Facts for the weapon runs. Each is a function of the world after a frame that may keep memory,
 * and is called once a frame in the recording and in the replay. A fact must be something that
 * only the weapon's own rule can cause: not a cooldown, and not the work of another gun or tank.
 */

/** Smallest turn of a projectile's angle, in degrees, that counts as steering. */
const TURN = 3;

/** Does a projectile turn after it was made? Only homing and wobbling ones do. */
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

export interface Hurt {
  uid: number;
  /** Where the enemy stood, and how big it was, before the frame (when the weapons went off). */
  x: number;
  y: number;
  radius: number;
}

/**
 * Which enemies lost life in the frame, with their place before it, and whether an enemy was
 * thrown out by the wall of the field in it (`stats.sumo`, which also counts as a kill and as
 * life lost, and has nothing to do with any weapon).
 */
export class Damage {
  private seen = new Map<number, { life: number; x: number; y: number; radius: number }>();
  private field: unknown;
  private sumo = 0;
  private kills = 0;
  frame(world: World): { hurt: Hurt[]; sumo: boolean } {
    const sumo = world.stats.sumo !== this.sumo;
    const hurt: Hurt[] = [];
    if (world.field === this.field) {
      const now = new Map(world.field.enemies.map((enemy) => [enemy.uid, enemy]));
      let gone = 0;
      for (const [uid, before] of this.seen) {
        const enemy = now.get(uid);
        if (!enemy) gone++;
        if (!enemy || enemy.life < before.life) hurt.push({ uid, ...before });
      }
      // An enemy that is no longer in the field was killed only if a kill was counted.
      if (gone && world.stats.kills === this.kills)
        hurt.splice(0, hurt.length, ...hurt.filter(({ uid }) => now.has(uid)));
    }
    this.field = world.field;
    this.sumo = world.stats.sumo;
    this.kills = world.stats.kills;
    this.seen = new Map(
      world.field.enemies.map((e) => [e.uid, { life: e.life, x: e.x, y: e.y, radius: e.radius }]),
    );
    return { hurt, sumo };
  }
}

/**
 * Shots of one kind that were alive a frame ago, remembered with their place. A shot "hit the
 * avatar" when it is gone now and was within reach of the avatar a frame ago: a shot that
 * reaches its target is removed in the frame it does.
 */
export class Consumed {
  private shots: { uid: number; x: number; y: number }[] = [];
  hitAvatar(world: World, matches: (bullet: Projectile) => boolean) {
    const alive = new Set(world.bullets.filter((b) => !b.dead).map((b) => b.uid));
    const hit = this.shots.some(
      (shot) =>
        !alive.has(shot.uid) &&
        Math.hypot(shot.x - world.player.x, shot.y - world.player.y) <= world.player.radius + 15,
    );
    this.shots = world.bullets
      .filter((b) => !b.dead && matches(b))
      .map((b) => ({ uid: b.uid, x: b.x, y: b.y }));
    return hit;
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
