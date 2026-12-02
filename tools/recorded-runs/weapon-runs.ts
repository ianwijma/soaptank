import type { TankDesign } from '../../src/game/core/types';
import type { World } from '../../src/game/simulation/world';
import { avatar, enemy, historyTo, variant } from './designs';
import { botSteer, eastBotSteer, enemyShot, playerShot } from './drivers';
import type { RunSource } from './sources';
import { configOf, present, source } from './targeted';
import { WEAPON_FAMILIES } from './weapon-families';

/*
 * One run for each weapon family of `weapon-families.ts` that has one: the player's tank fires a
 * weapon of the family, or, for weapons only enemies carry, a custom enemy tank in the roster
 * does. Runs that wait for a custom enemy tank to turn up have a high frame limit: which fields
 * hold the tank depends on the seed and on everything that happened before, so after a change of
 * rules it may take longer. The seeds were picked for runs that are short.
 */

/** A starter-sized avatar whose one gun is the given part. */
const armed = (part: number, name: string) =>
  variant(avatar('Infiltrator'), `A90${part}`, name, { swap: { 2003: part } });

const secondaryFired = (world: World) => world.secondaryCounter > 0;
const shellParts = [2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008, 2014, 2022];

/** An enemy of two seeker drones, which the flak shoots down and the converter takes over. */
const SEEKER_POD = variant(enemy('Returned'), 'E9000001', 'Seeker Pod', { swap: { 4016: 4002 } });

interface PlayerRun {
  family: keyof typeof WEAPON_FAMILIES;
  /** The avatar that carries the weapon, at the level it belongs to (a custom one is level 1). */
  top: TankDesign;
  /** What shows that the weapon acted. */
  fact: (world: World) => boolean;
  /** Custom enemy tanks that the run needs; the run then walks east until one has turned up. */
  enemies?: TankDesign[];
  /** The run walks east, to reach the fields with armed enemies. */
  far?: boolean;
  seed?: number;
}

const PLAYER_RUNS: PlayerRun[] = [
  { family: 'shell', top: avatar('Infiltrator'), fact: (w) => playerShot(w, 'shell', shellParts) },
  { family: 'pierce', top: avatar('Annihilator'), fact: (w) => playerShot(w, 'pierce', [2009]) },
  { family: 'area-cannon', top: avatar('Merciless'), fact: (w) => playerShot(w, 'shell', [3004]) },
  { family: 'leech', top: armed(2011, 'Leech Test'), fact: (w) => playerShot(w, 'leech') },
  { family: 'buster', top: armed(2012, 'Buster Test'), fact: (w) => playerShot(w, 'buster') },
  { family: 'bubble', top: avatar('Inferno'), fact: (w) => playerShot(w, 'grow') },
  { family: 'ricochet', top: avatar('Striker'), fact: (w) => playerShot(w, 'ricochet') },
  { family: 'beam', top: avatar('Aggressor'), fact: (w) => playerShot(w, 'beam') },
  { family: 'repulsor', top: armed(2018, 'Repulsor Test'), fact: (w) => playerShot(w, 'push') },
  { family: 'star-burst', top: avatar('Super Striker'), fact: (w) => playerShot(w, 'star') },
  { family: 'seeker', top: avatar('Heavy Seeker'), fact: (w) => playerShot(w, 'seeker', [3009]) },
  { family: 'rocket', top: avatar('Fury'), fact: (w) => playerShot(w, 'rocket', [3015]) },
  // A player's infection shot has no target and is removed in the frame it is made, so the
  // proof is the secondary volley, which this tank fires with this one part.
  { family: 'infect', top: armed(3013, 'Infector Test'), fact: secondaryFired },
  { family: 'whip', top: armed(3014, 'Whip Test'), fact: (w) => playerShot(w, 'whip') },
  {
    family: 'massive-cannon',
    top: avatar('The One Tank'),
    fact: (w) => playerShot(w, 'pierce', [3008]),
  },
  {
    family: 'stun-burst',
    top: avatar('Destroyer'),
    fact: (w) => w.field.enemies.some((e) => e.status.stun > 0),
  },
  // The only secondary parts of this tank are two area bursts.
  { family: 'area-burst', top: avatar('Shock and Awe'), fact: secondaryFired },
  {
    family: 'sticky',
    top: armed(3001, 'Sticky Test'),
    fact: (w) => w.field.enemies.some((e) => e.status.sticky > 0),
  },
  {
    family: 'converter',
    top: variant(avatar('Infiltrator'), 'A903006', 'Converter Test', { add: [3006] }),
    // The converter turns an enemy drone into a seeker of the player's with 15 damage.
    fact: (w) =>
      w.bullets.some((b) => !b.dead && !b.enemy && b.kind === 'seeker' && b.damage === 15),
    enemies: [SEEKER_POD],
    seed: 2,
  },
  { family: 'allies', top: avatar('Imperator'), fact: (w) => w.allies.length > 0 },
  { family: 'shield', top: avatar('Tripod'), fact: (w) => w.player.shield > 0 },
  { family: 'teleport', top: avatar('Inferno'), fact: (w) => w.player.teleportReady === false },
  {
    family: 'apocalypse',
    top: armed(3017, 'Apocalypse Test'),
    fact: (w) => playerShot(w, 'apocalypse'),
  },
  {
    family: 'auto-cannon',
    top: avatar('The One Tank'),
    fact: (w) => playerShot(w, 'shell', [5003]),
  },
  {
    family: 'flak',
    top: avatar('The One Tank'),
    fact: (w) => playerShot(w, 'flak'),
    enemies: [SEEKER_POD],
    seed: 3,
  },
  {
    // The orbitals are there from the first frame, so the run goes on until they have killed.
    family: 'orbital',
    top: avatar('The Harbinger'),
    fact: (w) => playerShot(w, 'orbital', [5006]) && w.stats.kills > 0,
  },
  {
    family: 'forcefield',
    top: avatar('Imperator'),
    // The field has taken a hit, and enemies shoot only in the fields to the east.
    fact: (w) => w.player.forcefield < 40,
    far: true,
    seed: 5,
  },
];

const playerRun = ({ family, top, fact, enemies = [], far, seed = 1 }: PlayerRun): RunSource =>
  source(
    `weapon-${family}`,
    configOf(seed, historyTo(top), enemies),
    enemies.length ? 30000 : 9000,
    () => ({
      steer: far || enemies.length ? eastBotSteer() : botSteer(),
      facts: { acted: fact, ...(enemies.length ? { drones: (w) => enemyShot(w, [4002]) } : {}) },
    }),
  );

// ---------------------------------------------------------------- Weapons of enemy tanks

interface EnemyRun {
  family: keyof typeof WEAPON_FAMILIES;
  /** A custom enemy that carries the weapon, made to be taken into the roster early. */
  design: TankDesign;
  fact: (world: World) => boolean;
  seed: number;
}

/** A "Returned" (two guns' worth of cost, slow, 14 life) with another weapon: the roster takes it as EarlyHeavy. */
const pod = (n: number, name: string, weapon: number, extra: { reward?: number } = {}) =>
  variant(enemy('Returned'), `E90000${n}`, name, { swap: { 4016: weapon }, ...extra });

/** A small fighter with a mine dropper: the roster takes it as SmallFighter. */
const MINE_GNAT = variant(enemy('Gnat'), 'E9000006', 'Mine Gnat', { swap: { 4001: 4009 } });
const JAM_POD = pod(2, 'Jam Pod', 4025);
const HEALER_POD = pod(3, 'Healer Pod', 6002);
const PHASE_POD = pod(4, 'Phase Pod', 6004);
const TURRET_POD = pod(7, 'Turret Pod', 4032);
const SAPPER_POD = pod(8, 'Sapper Pod', 4012, { reward: 10 });

const ENEMY_RUNS: EnemyRun[] = [
  { family: 'mine', design: MINE_GNAT, fact: (w) => enemyShot(w, [4009]), seed: 6 },
  { family: 'jam', design: JAM_POD, fact: (w) => w.player.status.jam > 0, seed: 2 },
  {
    family: 'healer',
    design: HEALER_POD,
    fact: (w) => w.bullets.some((b) => !b.dead && b.kind === 'healBeam'),
    seed: 3,
  },
  {
    family: 'phasing',
    design: PHASE_POD,
    // Phasing tanks fade out and in; any other tank stays at alpha 1.
    fact: (w) => w.field.enemies.some((e) => e.design.id === PHASE_POD.id && e.alpha < 1),
    seed: 3,
  },
  {
    family: 'turret',
    design: TURRET_POD,
    fact: (w) => w.bullets.some((b) => !b.dead && b.kind === 'turret'),
    seed: 12,
  },
  { family: 'sapper', design: SAPPER_POD, fact: (w) => enemyShot(w, [4012]), seed: 12 },
];

const enemyRun = ({ family, design, fact, seed }: EnemyRun): RunSource =>
  source(
    `weapon-${family}`,
    configOf(seed, historyTo(avatar('Punisher')), [design]),
    30000,
    () => ({
      steer: eastBotSteer(),
      facts: { appeared: present(design.id), acted: fact },
    }),
  );

export const WEAPON_SOURCES: RunSource[] = [
  ...PLAYER_RUNS.map(playerRun),
  ...ENEMY_RUNS.map(enemyRun),
];
