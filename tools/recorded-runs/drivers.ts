import { FIELD_RADIUS } from '../../src/game/core/constants';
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
  if (Math.abs(across) > 40) {
    if (horizontal) input[across > 0 ? 'up' : 'down'] = true;
    else input[across > 0 ? 'left' : 'right'] = true;
  } else input[key] = true;
  return input;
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
    return { ...input, left: false, up: false, down: false, right: true };
  };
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

/** How far the player is from the middle of the field, as a part of the field's radius. */
export const edgeRatio = (world: World) =>
  Math.hypot(world.player.x, world.player.y) / (FIELD_RADIUS * world.field.scale);
