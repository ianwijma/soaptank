import { emptyInput, type World } from '../../src/game/simulation/world';
import type { InputFrame, TankDesign } from '../../src/game/core/types';
import { avatar, defaultAvatar, enemy, historyTo, variant } from './designs';
import {
  botSteer,
  eastBotSteer,
  edgeRatio,
  fought,
  leaveToward,
  scenario,
  shootingEnemyPresent,
  type Scenario,
  type Steer,
} from './drivers';
import type { RunConfig } from './recording';
import type { RunSource } from './sources';

/*
 * Short runs that each prove one thing. Every run starts from its `RunConfig` alone (seed, custom
 * tanks, starting progression) and goes on with ordinary input and commands, so a run says in a
 * few lines what it is for. The facts a run must reach are kept by `observe`, which a replay calls
 * too, and each run ends a little after its facts have been seen, so a change of rules moves the
 * end of a run but breaks it only if a fact never comes.
 */

export const configOf = (
  seed: number,
  history: TankDesign[],
  localTanks: TankDesign[] = [],
): RunConfig => ({ seed, localTanks, history, secondaryHelpSeen: true });

export const source = (
  name: string,
  config: RunConfig,
  maxFrames: number,
  make: () => Scenario,
): RunSource => ({ name, config, maxFrames, start: scenario(make) });

/** Is an enemy of this design in the field? */
export const present = (id: string) => (world: World) =>
  world.field.enemies.some((e) => e.design.id === id);

// ---------------------------------------------------------------- Tiers

/** The built-in avatar of a tier (class) at the lowest level that has one. */
const tierAvatar = (tier: number) => defaultAvatar(tier, Math.max(1, tier - 1))!;

/** The bot plays a fixed time as the built-in tank of the tier, and really fights. */
const tierRun = (tier: number): RunSource =>
  source(`tier-${tier}`, configOf(1, historyTo(tierAvatar(tier))), 3000, () => ({
    steer: botSteer(),
    frames: 1500,
    final: (world) => world.player.design.classId === tier && fought(world),
  }));

// ---------------------------------------------------------------- The boss

/**
 * From level 6 with 27 life. The boss comes in the first new field once the avatar has 1000 life,
 * and that takes a long time: the bot has to collect it. Walking east meets richer enemies sooner.
 */
const BOSS = source('boss', configOf(1, historyTo(avatar('Assassin'), 6)), 25000, () => ({
  steer: eastBotSteer(),
  facts: { won: (w) => w.bossTriggered && w.bossDefeated && w.mode === 'won' },
  settle: 0,
}));

// ---------------------------------------------------------------- Death

/** Walks east through the fields, and stands still in the first one that has a shooting enemy. */
const waitForShooter = (): Steer => (world) => {
  const input = emptyInput();
  if (world.mode !== 'playing') return input;
  if (!shootingEnemyPresent(world)) input.right = true;
  return input;
};

/** The level the downgrade run starts at. */
const DOWNGRADE_LEVEL = 2;

const DOWNGRADE = source('downgrade', configOf(1, historyTo(avatar('Punisher'))), 9000, () => ({
  steer: waitForShooter(),
  facts: { downgraded: (w) => w.progression.level < DOWNGRADE_LEVEL },
}));

/**
 * At level 0 a lethal hit does not downgrade: the avatar keeps 1 life and is thrown into another
 * field. That is a crossing that starts well inside the field, not at its edge.
 */
const ESCAPE_AT_LEVEL_0 = source('escape-level-0', configOf(1, []), 9000, () => {
  let before = 0;
  return {
    steer: waitForShooter(),
    facts: {
      escaped: (w) => {
        const thrown = w.transit !== null && before < 0.8 && w.progression.level === 0;
        before = edgeRatio(w);
        return thrown && w.player.life === 1;
      },
    },
  };
});

// ---------------------------------------------------------------- Field crossing

/**
 * Out of the start field to the east (a new field), a short fight there, back west into the
 * start field (restored from the cache), then north into a second new field and a short fight.
 * The facts keep where the avatar has been; the steering only reads them.
 */
const FIELD_CROSSING = source(
  'field-crossing',
  configOf(1, historyTo(avatar('Punisher'))),
  9000,
  () => {
    const bot = botSteer();
    let away = false,
      returned = false,
      arrivedAtSecond = -1,
      shotsAtSecond = 0;
    let fightFrames = 0;
    const at = (w: World, col: number, row: number) =>
      !w.transit && w.mapPosition.col === col && w.mapPosition.row === row;
    const steer: Steer = (world, frame): InputFrame => {
      if (world.mode !== 'playing' || world.transit) return bot(world, frame);
      if (!away) return leaveToward(world, 'right');
      if (!returned)
        return !world.field.cleared && fightFrames++ < 300
          ? bot(world, frame)
          : leaveToward(world, 'left');
      if (world.stats.visited < 2) return leaveToward(world, 'up');
      return bot(world, frame);
    };
    return {
      steer,
      facts: {
        returned: (w) => {
          if (!w.transit && !at(w, 0, 0)) away = true;
          if (away && at(w, 0, 0)) returned = true;
          return returned;
        },
        second: (w) => {
          if (returned && w.stats.visited >= 2 && !w.transit && arrivedAtSecond < 0) {
            arrivedAtSecond = w.stats.frames;
            shotsAtSecond = w.stats.shots;
          }
          return arrivedAtSecond >= 0;
        },
        fought: (w) => arrivedAtSecond >= 0 && w.stats.shots > shotsAtSecond + 5,
      },
      final: (w) => w.stats.visited >= 2,
    };
  },
);

// ---------------------------------------------------------------- Custom enemy tanks

/** A deadhead (taken as SmallDeadHead: it has 3 life, so a hit does not kill it) and a drifter. */
const RUSTBUCKET = variant(enemy('Deadhead'), 'E9000020', 'Rustbucket', { reward: 2, life: 3 });
const DRIFTWOOD = variant(enemy('Floaty'), 'E9000021', 'Driftwood');
/** A small fighter with a mine dropper, for the fields after the first ones. */
export const MINE_GNAT = variant(enemy('Gnat'), 'E9000006', 'Mine Gnat', {
  swap: { 4001: 4009 },
});
/** A custom avatar that the first upgrade offers, in place of the built-in one of its class. */
const TWIN_INFILTRATOR = variant(avatar('Infiltrator'), 'A9000020', 'Twin Infiltrator', {
  swap: { 2003: 2006 },
});

const hurt = (id: string) => (world: World) =>
  world.field.enemies.some((e) => e.design.id === id && (e.life < e.design.life || e.dead));

/**
 * From level 0, with two custom enemies that the first fields can hold (TinyDeadHead and
 * SmallDeadHead roster entries), a third for the fields after them, and a custom avatar. The
 * bot fights both enemies and chooses the avatar at its first upgrade.
 */
const CUSTOM_ENEMIES = source(
  'custom-enemies',
  configOf(5, [], [RUSTBUCKET, DRIFTWOOD, MINE_GNAT, TWIN_INFILTRATOR]),
  9000,
  () => ({
    steer: botSteer(),
    facts: {
      rustbucket: hurt(RUSTBUCKET.id),
      driftwood: hurt(DRIFTWOOD.id),
      avatar: (w) => w.player.design.id === TWIN_INFILTRATOR.id,
    },
  }),
);

export const TARGETED_SOURCES: RunSource[] = [
  ...[1, 2, 3, 4, 5, 6].map(tierRun),
  BOSS,
  DOWNGRADE,
  ESCAPE_AT_LEVEL_0,
  FIELD_CROSSING,
  CUSTOM_ENEMIES,
];
