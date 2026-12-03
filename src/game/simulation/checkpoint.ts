import type { Field, Stats, TankDesign, Vec } from '../core/types';
import { STAT_FORMULA_VERSION } from './tank-stats';
import type { FieldConnection, World } from './world';

/** The version of the checkpoint's own shape. Only a change of it makes a save no longer match. */
export const CHECKPOINT_VERSION = 1;

/** A visited field as the map knows it, without the tanks in it. */
export type CheckpointField = Omit<Required<Field>, 'enemies'>;

/**
 * A run as plain data (plan, workstream C): a copy that shares nothing with the live `World`.
 * Shots in flight and running effects are never part of it.
 *
 * Not complete yet: the surviving enemies of every field, the boss's state, cooldowns and status
 * effects are still to be added.
 */
export interface Checkpoint {
  version: number;
  /** The `STAT_FORMULA_VERSION` the run's numbers were calculated with. */
  statFormulaVersion: number;
  /** The state of the rules' random generator. */
  rng: number;
  level: number;
  /** The player's tank of every level the run has had one for. */
  history: TankDesign[];
  /** The player's tank, with its place in the field it is in and the way it faces. */
  tank: Vec & { rotation: number; design: TankDesign; life: number };
  growth: number;
  unlockedParts: number[];
  /** The player's saved avatars the run draws its upgrade offers from. */
  avatarLibrary: TankDesign[];
  stats: Stats;
  map: {
    /** The field the player is in. */
    position: { col: number; row: number };
    cameFrom: { col: number; row: number } | null;
    fields: CheckpointField[];
    connections: FieldConnection[];
  };
  enemySources: {
    localTanks: TankDesign[];
    /** The tanks picked for the run's waves, and how far the roster has moved on. */
    roster: {
      units: { key: string; tanks: TankDesign[] }[];
      stage: number;
      traversed: number;
      tenLoaded: boolean;
    };
  };
}

/**
 * A design as plain JSON data: the fields of `TankDesign` and of its parts, copied one by one. A
 * design the run was given can carry more than that, and that is left behind.
 */
function copyDesign(design: TankDesign): TankDesign {
  return {
    ...(typeof design.sourceCode === 'string' && { sourceCode: design.sourceCode }),
    id: design.id,
    name: design.name,
    author: design.author,
    avatar: design.avatar,
    classId: design.classId,
    life: design.life,
    reward: design.reward,
    speed: design.speed,
    // Profile validation checks neither this nor a part's `twin`, so anything else than a finite
    // number or a string link is replaced.
    difficulty: Number.isFinite(design.difficulty) ? design.difficulty : 0,
    parts: design.parts.map((part) => ({
      key: part.key,
      type: part.type,
      twin: typeof part.twin === 'string' ? part.twin : '',
      x: part.x,
      y: part.y,
      rotation: part.rotation,
      scale: part.scale,
      radius: part.radius,
    })),
  };
}

const copyCell = ({ col, row }: { col: number; row: number }) => ({ col, row });

/**
 * Reads the run into a checkpoint and changes nothing. It is meant for ordinary play and the pause
 * that interrupts it; when a save is taken is not decided here.
 */
export function captureCheckpoint(world: World): Checkpoint {
  const { rng, unlockedParts } = world.keptDraws;
  const { player } = world;
  const roster = world.roster.snapshot();
  return {
    version: CHECKPOINT_VERSION,
    statFormulaVersion: STAT_FORMULA_VERSION,
    rng,
    level: world.progression.level,
    history: world.progression.history.map(copyDesign),
    tank: {
      x: player.x,
      y: player.y,
      rotation: player.rotation,
      design: copyDesign(player.design),
      life: player.life,
    },
    growth: world.growth,
    unlockedParts: [...unlockedParts],
    avatarLibrary: world.avatarLibrary.map(copyDesign),
    stats: { ...world.stats },
    map: {
      position: copyCell(world.mapPosition),
      cameFrom: world.cameFrom && copyCell(world.cameFrom),
      fields: [...world.fields.values()].map((field) => ({
        col: field.col,
        row: field.row,
        scale: field.scale,
        cleared: field.cleared,
        boss: field.boss,
        tutorial: field.tutorial,
        destroyed: field.destroyed === true,
      })),
      connections: [...world.connections.values()].map(({ from, to }) => ({
        from: copyCell(from),
        to: copyCell(to),
      })),
    },
    enemySources: {
      localTanks: world.localTanks.map(copyDesign),
      roster: {
        ...roster,
        units: roster.units.map(({ key, tanks }) => ({ key, tanks: tanks.map(copyDesign) })),
      },
    },
  };
}
