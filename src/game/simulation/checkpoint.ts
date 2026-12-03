import type { Field, Stats, TankDesign } from '../core/types';
import { STAT_FORMULA_VERSION } from './tank-stats';
import type { FieldConnection, World } from './world';

/** The version of the checkpoint's own shape. */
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
  tank: { design: TankDesign; life: number };
  growth: number;
  unlockedParts: number[];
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
 * Reads the run into a checkpoint and changes nothing. It is meant for ordinary play and the pause
 * that interrupts it; when a save is taken is not decided here.
 */
export function captureCheckpoint(world: World): Checkpoint {
  const { rng, unlockedParts } = world.keptDraws;
  return structuredClone({
    version: CHECKPOINT_VERSION,
    statFormulaVersion: STAT_FORMULA_VERSION,
    rng,
    level: world.progression.level,
    history: world.progression.history,
    tank: { design: world.player.design, life: world.player.life },
    growth: world.growth,
    unlockedParts: [...unlockedParts],
    stats: world.stats,
    map: {
      position: world.mapPosition,
      cameFrom: world.cameFrom,
      fields: [...world.fields.values()].map((field) => ({
        col: field.col,
        row: field.row,
        scale: field.scale,
        cleared: field.cleared,
        boss: field.boss,
        tutorial: field.tutorial,
        destroyed: field.destroyed === true,
      })),
      connections: [...world.connections.values()],
    },
    enemySources: {
      localTanks: world.localTanks,
      roster: world.roster.snapshot(),
    },
  });
}
