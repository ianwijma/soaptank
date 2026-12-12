import { emptyInput, type World } from '../../src/game/simulation/world';
import { movementFrom } from '../../src/game/core/movement';
import { ENEMIES } from '../../src/game/data/catalog';
import type { InputFrame, TankDesign } from '../../src/game/core/types';
import { avatar, defaultAvatar, enemy, historyTo, variant } from './designs';
import {
  botSteer,
  eastBotSteer,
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

/** How many frames a tier run lasts. */
const TIER_FRAMES = 1500;

/**
 * The bot plays a fixed time as the built-in tank of the tier, and really fights. The replay
 * counts the frames and requires the intended design (its id and class) on every one of them, so
 * a shorter recording fails, and so does one in which the avatar was changed by an upgrade or a
 * death (all combat then happened as the intended design). 1,500 frames is too short for an
 * upgrade: the growth it needs is far above what the bot collects in that time.
 */
const tierRun = (tier: number): RunSource => {
  const top = tierAvatar(tier);
  return source(`tier-${tier}`, configOf(1, historyTo(top)), TIER_FRAMES + 500, () => {
    let seen = 0,
      other = 0;
    return {
      steer: botSteer(),
      frames: TIER_FRAMES,
      facts: {
        wholeCourse: (w) => {
          seen++;
          if (w.player.design.id !== top.id || w.player.design.classId !== tier) other++;
          return seen >= TIER_FRAMES && other === 0;
        },
      },
      final: fought,
    };
  });
};

// ---------------------------------------------------------------- The boss

/**
 * From level 6 with full health and an empty growth bar. The boss comes in the first new field
 * once the growth bar holds 1000 of its 2000, and that takes a long time: the bot has to collect
 * it. Walking east meets richer enemies sooner. `trigger` checks the crossing that brought the
 * boss: level 6 and at least 1000 growth.
 */
const BOSS = source('boss', configOf(1, historyTo(avatar('Assassin'), 6)), 25000, () => {
  let before = { triggered: false, growth: 0, level: 0 },
    trigger = false;
  return {
    steer: eastBotSteer(),
    facts: {
      trigger: (w) => {
        if (w.bossTriggered && !before.triggered)
          trigger = before.level === 6 && w.progression.level === 6 && before.growth >= 1000;
        before = { triggered: w.bossTriggered, growth: w.growth, level: w.progression.level };
        return trigger;
      },
      won: (w) => w.bossTriggered && w.bossDefeated && w.mode === 'won',
    },
    settle: 0,
  };
});

// ---------------------------------------------------------------- Death

/** Walks east through the fields, and stands still in the first one that has a shooting enemy. */
const waitForShooter = (): Steer => (world) => {
  const input = emptyInput();
  if (world.mode !== 'playing') return input;
  if (!shootingEnemyPresent(world)) return { ...input, ...movementFrom({ right: true }) };
  return input;
};

/** The level the downgrade run starts at. */
const DOWNGRADE_LEVEL = 2;

/**
 * A level 2 avatar takes lethal damage and drops a level. `downgraded` checks the frame the level
 * dropped: one level down, the earlier tank with full health and an empty growth bar.
 */
const DOWNGRADE = source('downgrade', configOf(1, historyTo(avatar('Punisher'))), 9000, () => {
  let dropped: boolean | undefined;
  return {
    steer: waitForShooter(),
    facts: {
      downgraded: (w) => {
        if (dropped === undefined && w.progression.level < DOWNGRADE_LEVEL)
          dropped =
            w.progression.level === DOWNGRADE_LEVEL - 1 &&
            w.player.life === w.player.maxLife &&
            w.growth === 0;
        return dropped === true;
      },
    },
  };
});

/**
 * At level 0 a lethal hit does not downgrade: the avatar gets full health and a half-full growth
 * bar and is thrown into the field it came from, or the nearest neighbouring field if it has not
 * left the start field (`escapeAtLevelZero`, which calls `jump(..., deadhead = true)`). The
 * direct sign is the new transit's `stopShoot`: an ordinary exit sets it to true as it starts,
 * while the escape skips that step and keeps the false of an avatar that was not crossing. The
 * run must see the escape start (level 0, full health, half growth) and then the arrival: the
 * transit over, in another field than the one the avatar left, still at level 0 with full health
 * and half growth.
 */
const ESCAPE_AT_LEVEL_0 = source('escape-level-0', configOf(1, []), 9000, () => {
  let transit: unknown = null,
    home = { col: 0, row: 0 },
    left: { col: number; row: number } | undefined;
  return {
    steer: waitForShooter(),
    facts: {
      escaped: (w) => {
        const level0 = w.progression.level === 0,
          full = w.player.life === w.player.maxLife,
          half = w.growth === Math.floor(w.growthLength / 2);
        let arrived = false;
        if (w.transit === null) {
          arrived =
            left !== undefined &&
            level0 &&
            full &&
            half &&
            (w.mapPosition.col !== left.col || w.mapPosition.row !== left.row);
          home = { ...w.mapPosition };
        } else if (w.transit !== transit && !w.transit.stopShoot && level0 && full && half)
          left = home;
        transit = w.transit;
        return arrived;
      },
    },
  };
});

// ---------------------------------------------------------------- Field crossing

/**
 * Out of the start field to the east into a new field A, damage dealt there, back west into the
 * start field (restored from the cache), then north into a second new field B and damage dealt
 * there. `reached` is the last step of that story, which `observe` follows in order, so a replay
 * that skips a step does not pass. The steering only reads the stage.
 */
const FIELD_CROSSING = source(
  'field-crossing',
  configOf(1, historyTo(avatar('Punisher'))),
  9000,
  () => {
    const bot = botSteer();
    // The story in order: 0 at home, 1 arrived in A, 2 damage dealt in A, 3 arrived home again
    // (a cached field), 4 arrived in B (new, not A, not home), 5 damage dealt in B.
    let stage = 0;
    let fieldA = { col: 0, row: 0 },
      damageThen = 0;
    const same = (w: World, field: { col: number; row: number }) =>
      w.mapPosition.col === field.col && w.mapPosition.row === field.row;
    const steer: Steer = (world, frame): InputFrame => {
      if (world.mode !== 'playing' || world.transit) return bot(world, frame);
      if (stage === 0) return leaveToward(world, 'right');
      if (stage === 2) return leaveToward(world, 'left');
      if (stage === 3) return leaveToward(world, 'up');
      return bot(world, frame);
    };
    return {
      steer,
      facts: {
        story: (w) => {
          if (w.transit) return false;
          const home = { col: 0, row: 0 };
          if (stage === 0 && !same(w, home)) {
            fieldA = { ...w.mapPosition };
            damageThen = w.stats.damageDone;
            stage = 1;
          } else if (stage === 1 && same(w, fieldA) && w.stats.damageDone > damageThen) stage = 2;
          else if (stage === 2 && same(w, home)) stage = 3;
          else if (stage === 3 && !same(w, home) && !same(w, fieldA)) {
            damageThen = w.stats.damageDone;
            stage = 4;
          } else if (stage === 4 && w.stats.damageDone > damageThen) stage = 5;
          return stage === 5;
        },
      },
    };
  },
);

// ---------------------------------------------------------------- Custom enemy tanks

/**
 * A deadhead (taken as SmallDeadHead: its build calculates 3 life, so a hit does not kill it) and
 * a drifter. The `reward` and `life` given here are stored on the design only; an enemy's life,
 * reward and speed in play come from its parts.
 */
const RUSTBUCKET = variant(enemy('Deadhead'), 'E9000020', 'Rustbucket', { reward: 2, life: 3 });
const DRIFTWOOD = variant(enemy('Floaty'), 'E9000021', 'Driftwood');
/** A custom avatar that the first upgrade offers, in place of the built-in one of its class. */
const TWIN_INFILTRATOR = variant(avatar('Infiltrator'), 'A9000020', 'Twin Infiltrator', {
  swap: { 2003: 2006 },
});

const hurt = (id: string) => (world: World) =>
  world.field.enemies.some((e) => e.design.id === id && (e.life < e.maxLife || e.dead));

/**
 * From level 0, with two custom enemies that the first fields can hold (TinyDeadHead and
 * SmallDeadHead roster entries) and a custom avatar. `reached` is exactly this: both custom
 * enemies were in the field and were hurt, and the bot chose the custom avatar at its first
 * upgrade (the last, around frame 2,800, so a shorter recording fails). A third enemy, for the
 * later fields, never turned up in so short a run, so it was dropped from the roster.
 */
const CUSTOM_ENEMIES = source(
  'custom-enemies',
  // Seed 4: after step 10 (fields grow, tier 7/8 enemies) the old seed 6 never met Driftwood.
  configOf(4, [], [RUSTBUCKET, DRIFTWOOD, TWIN_INFILTRATOR]),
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

// ---------------------------------------------------------------- Enemy sources

const SOURCE_TANKS = [RUSTBUCKET, DRIFTWOOD];
const SOURCE_TANK_IDS = new Set(SOURCE_TANKS.map((tank) => tank.id));
const BUILT_IN_IDS = new Set(ENEMIES.map((tank) => tank.id));
const library = (mix: 'mixed' | 'community'): RunConfig['enemySources'] => ({
  mix,
  sources: ['library'],
});

/** A built-in tank (the piñata is not one) of the field that has been hurt. */
const builtInHurt = (world: World) =>
  world.field.enemies.some((e) => BUILT_IN_IDS.has(e.design.id) && (e.life < e.maxLife || e.dead));

/** Roster entries that hold a custom tank and a built-in one side by side. */
const sharedKeys = (world: World) =>
  [...world.roster.units].filter(
    ([, tanks]) =>
      tanks.some((tank) => SOURCE_TANK_IDS.has(tank.id)) &&
      tanks.some((tank) => BUILT_IN_IDS.has(tank.id)),
  );

/**
 * Mixed enemy sources (step 9, H1): the two custom enemies sit in the pool with the built-in
 * tanks that fit the same rules, and a wave picks uniformly from all of them. `reached`: a custom
 * enemy and a built-in one were both in the field and were hurt, and at the end a roster entry
 * holds a custom tank and a built-in one together.
 */
const SOURCES_MIXED = source(
  'sources-mixed',
  { ...configOf(2, [], SOURCE_TANKS), enemySources: library('mixed') },
  9000,
  () => ({
    steer: botSteer(),
    facts: {
      custom: (w) => hurt(RUSTBUCKET.id)(w) || hurt(DRIFTWOOD.id)(w),
      builtIn: builtInHurt,
    },
    final: (w) => w.enemySources.mix === 'mixed' && sharedKeys(w).length > 0,
  }),
);

/**
 * Community only (decision 68): only the custom enemies fight, and a rule none of them fits takes
 * the one that fits it best, so no wave comes up short and no built-in tank turns up. `reached`:
 * both custom enemies were hurt, a field from distance 3 on (where every wave has a gap) held
 * custom tanks only, and at the end the two roster keys of the custom tanks hold custom tanks and
 * nothing else, and no roster entry holds a built-in tank.
 */
const SOURCES_COMMUNITY = source(
  'sources-community-only',
  { ...configOf(3, [], SOURCE_TANKS), enemySources: library('community') },
  9000,
  () => ({
    steer: eastBotSteer(),
    facts: {
      rustbucket: hurt(RUSTBUCKET.id),
      driftwood: hurt(DRIFTWOOD.id),
      // From distance 3 on every wave asks for a rule the custom tanks do not fit (a gap), so a
      // field there holds custom tanks only because the gap took them (decision 68).
      gapFilled: (w) =>
        w.field.col * w.field.col + w.field.row * w.field.row >= 9 &&
        w.field.enemies.some((e) => SOURCE_TANK_IDS.has(e.design.id)) &&
        w.field.enemies.every((e) => !BUILT_IN_IDS.has(e.design.id)),
    },
    final: (w) =>
      w.enemySources.mix === 'community' &&
      [...w.roster.units.values()].every((tanks) =>
        tanks.every((tank) => !BUILT_IN_IDS.has(tank.id)),
      ) &&
      ['TinyDeadHead', 'SmallDeadHead'].every((key) => {
        const tanks = w.roster.units.get(key) ?? [];
        return tanks.length > 0 && tanks.every((tank) => SOURCE_TANK_IDS.has(tank.id));
      }),
  }),
);

export const TARGETED_SOURCES: RunSource[] = [
  ...[1, 2, 3, 4, 5, 6].map(tierRun),
  BOSS,
  DOWNGRADE,
  ESCAPE_AT_LEVEL_0,
  FIELD_CROSSING,
  CUSTOM_ENEMIES,
  SOURCES_MIXED,
  SOURCES_COMMUNITY,
];
