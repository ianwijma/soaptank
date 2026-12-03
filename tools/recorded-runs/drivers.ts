import { SIMULATION_BOX } from '../../src/game/core/constants';
import { movementFrom } from '../../src/game/core/movement';
import type { InputFrame } from '../../src/game/core/types';
import { WEAPONS } from '../../src/game/data/weapons';
import { emptyInput, type World } from '../../src/game/simulation/world';
import { PlaythroughPilot } from '../playthrough/pilot';
import type { Driver } from './run';

/**
 * What a recording and a replay of one source use. `observe` sees the world after every frame
 * (recording calls it from `onFrame`, replay from its `onFrame`) and is the only place that
 * keeps facts. `reached` judges the final world, with those facts, in both. The driver exists
 * only when recording, and may read the facts to decide when to stop.
 */
export interface Start {
  driver: Driver;
  observe?: (world: World, frame: number) => void;
  reached: (world: World) => boolean;
}

/** What a steering function does with a frame: a driver that always plays (never stops). */
export type Steer = (world: World, frame: number) => InputFrame;

/** The playthrough bot: fights, collects, chooses upgrades and walks to the next field. */
export const botSteer = (): Steer => {
  const pilot = new PlaythroughPilot();
  return (world) => pilot.input(world);
};

/**
 * Walks to the edge of the field in a direction, first lining up across it so that the edge it
 * reaches is the one meant (the exit is the nearest edge to where the avatar leaves).
 */
export const leaveToward = (world: World, key: 'left' | 'right' | 'up' | 'down'): InputFrame => {
  const input = emptyInput();
  if (world.mode !== 'playing') return input;
  const horizontal = key === 'left' || key === 'right';
  const across = horizontal ? world.player.y : world.player.x;
  let way = key;
  if (Math.abs(across) > 40) {
    if (horizontal) way = across > 0 ? 'up' : 'down';
    else way = across > 0 ? 'left' : 'right';
  }
  return { ...input, ...movementFrom({ [way]: true }) };
};

/**
 * The bot, except that a cleared field is left to the east instead of by the bot's own route,
 * which circles the start. A straight line is how a run gets far from the start in few frames.
 */
export const eastBotSteer = (): Steer => {
  const pilot = new PlaythroughPilot();
  return (world) => {
    const input = pilot.input(world);
    if (world.mode !== 'playing' || !world.field.cleared || world.pickups.length) return input;
    return { ...input, ...movementFrom({ right: true }) };
  };
};

/**
 * Runs at the nearest enemy until the muzzle touches it, holding the keys given: for weapons
 * with a short reach, which the bot (it keeps its distance) hardly ever uses on a target.
 */
export const chargeSteer = (keys: { fire?: boolean; secondary?: boolean }): Steer => {
  const pilot = new PlaythroughPilot();
  return (world) => {
    const input = pilot.input(world);
    if (world.mode !== 'playing') return input;
    const target = world.field.enemies
      .filter((enemy) => !enemy.dead)
      .sort(
        (a, b) =>
          Math.hypot(a.x - world.player.x, a.y - world.player.y) -
          Math.hypot(b.x - world.player.x, b.y - world.player.y),
      )[0];
    if (!target) return input;
    const dx = target.x - world.player.x,
      dy = target.y - world.player.y;
    return {
      ...emptyInput(),
      ...movementFrom({ left: dx < -8, right: dx > 8, up: dy < -8, down: dy > 8 }),
      fire: !!keys.fire,
      secondary: !!keys.secondary,
      aim: { x: Math.round(SIMULATION_BOX.cx + dx), y: Math.round(SIMULATION_BOX.cy + dy) },
    };
  };
};

/** Walks east through the fields without fighting until `here` holds, and then plays `then`. */
export const dashSteer =
  (here: (world: World) => boolean, then: Steer): Steer =>
  (world, frame) => {
    const input = then(world, frame);
    if (world.mode !== 'playing' || world.transit || here(world)) return input;
    return leaveToward(world, 'right');
  };

/** Marks the first frame at which each named fact held. */
export class Seen {
  private readonly firsts = new Map<string, number>();
  mark(name: string, holds: boolean, frame: number) {
    if (holds && !this.firsts.has(name)) this.firsts.set(name, frame);
  }
  has(name: string) {
    return this.firsts.has(name);
  }
  /** The frame at which the last of the names was first seen, or undefined while one is missing. */
  allSeenAt(names: readonly string[]) {
    let at = 0;
    for (const name of names) {
      const first = this.firsts.get(name);
      if (first === undefined) return undefined;
      at = Math.max(at, first);
    }
    return at;
  }
}

export interface Scenario {
  steer: Steer;
  /**
   * Facts about the world, looked at after each frame, in the recording and in the replay. The
   * run must see every one of them, and it ends `settle` frames after the last was seen. A fact
   * function may keep memory; steering may read what facts kept, but only facts write it.
   */
  facts?: Record<string, (world: World) => boolean>;
  /** A run of a fixed length instead: it ends after this many frames, whatever was seen. */
  frames?: number;
  /** Frames to go on after the last fact. */
  settle?: number;
  /** Also required at the end. */
  final?: (world: World) => boolean;
}

/** Turns a scenario into a start. Each call gives a fresh driver with its own memory. */
export const scenario = (make: () => Scenario) => (): Start => {
  const { steer, facts = {}, frames, settle = 100, final } = make();
  const seen = new Seen();
  const names = Object.keys(facts);
  return {
    driver: (world, frame) => {
      const done = seen.allSeenAt(names);
      if (frames !== undefined ? frame >= frames : done !== undefined && frame >= done + settle)
        return 'stop';
      return steer(world, frame);
    },
    observe: (world, frame) => {
      for (const name of names) seen.mark(name, facts[name](world), frame);
    },
    reached: (world) => seen.allSeenAt(names) !== undefined && (final?.(world) ?? true),
  };
};

/** Is a projectile of the player's alive, of this kind and from one of these parts? */
export const playerShot = (world: World, kind?: string, parts?: readonly number[]) =>
  world.bullets.some(
    (bullet) =>
      !bullet.dead &&
      !bullet.enemy &&
      (kind === undefined || bullet.kind === kind) &&
      (parts === undefined || (bullet.partType !== undefined && parts.includes(bullet.partType))),
  );

/** Is an enemy projectile of one of these parts alive? */
export const enemyShot = (world: World, parts: readonly number[]) =>
  world.bullets.some(
    (bullet) =>
      !bullet.dead &&
      bullet.enemy &&
      bullet.partType !== undefined &&
      parts.includes(bullet.partType),
  );

/** Does an enemy in the field fire projectiles that hurt (and not only touch, spawn or help)? */
export const shootingEnemyPresent = (world: World) =>
  world.field.enemies.some(
    (enemy) =>
      !enemy.dead &&
      enemy.guns.some((gun) => {
        const spec = WEAPONS[gun.part.type];
        return (
          Math.floor(gun.part.type / 1000) === 4 &&
          spec !== undefined &&
          spec.rate > 0 &&
          spec.damage > 0 &&
          spec.speed > 0
        );
      }),
  );

/** Has the player some real combat behind them? */
export const fought = (world: World) =>
  world.stats.kills > 0 && world.stats.shots > 0 && world.stats.damageDone > 0;
