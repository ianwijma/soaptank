import { creatorSavePrerequisite } from '../../src/game/core/creator-save';
import { TIER_COUNT, MAX_LEVEL } from '../../src/game/core/tiers';
import {
  designPartsFromBuild,
  type BuildMarks,
  type TankBuild,
} from '../../src/game/core/tank-build';
import { MAX_CODE_LENGTH, decodeBuildCode } from '../../src/game/core/tank-code-v2';
import type { TankPart } from '../../src/game/core/types';
import {
  CREATOR_EDIT_ERRORS,
  creatorBudget,
  creatorEditError,
  editorSaveCheck,
} from '../../src/game/simulation/editor-validation';
import {
  STAT_FORMULA_VERSION,
  tankStats,
  type TankRole,
  type TankStats,
} from '../../src/game/simulation/tank-stats';

/**
 * What the server does with a tank code that someone sends (plan, section 4: "the server runs the
 * same validation and stat calculation as the browser"). Nothing here is a copy: it imports the
 * code the game's editor runs, from the same repository, and only puts it in order.
 *
 * - Reading the code is `decodeBuildCode`: the one standard text, the limits on parts, positions,
 *   scale and hit size, the part count and the length (`MAX_CODE_LENGTH`).
 * - The rules are the editor's: a bubble (and a weapon for a tank the player drives), no more
 *   than 100 complexity, the gun points of the top level, one behavior, parts that fit the tier,
 *   nothing past the edge (`creatorEditError`, `creatorSavePrerequisite`, `editorSaveCheck`),
 *   checked for each role the tank is marked for, as the editor checks the role being edited.
 * - The stats are `tankStats`, for each marked role.
 *
 * The server never takes a number from the sender: tier and stats come from the build alone.
 */

/** The highest tier the editor allows (its own `MAX_TIER`, 6 today). */
const MAX_TIER = TIER_COUNT;
/** The editor outside a run allows the top level's gun points. */
const EDITOR_LEVEL = MAX_LEVEL;

/** The stats of the roles a tank is marked for. A role the tank is not marked for has none. */
export interface RoleStats {
  enemy?: TankStats;
  player?: TankStats;
}

/** What a stored version holds of the build's result: all of it comes from the build. */
export interface CheckedTank {
  /** The code, exactly as sent: a code is accepted only in its one standard form. */
  code: string;
  marks: BuildMarks;
  /** From the size of the body alone, so one number for both roles. */
  tier: number;
  stats: RoleStats;
  /** `STAT_FORMULA_VERSION` the stats were calculated with. */
  statsVersion: number;
}

export type TankCheck = { ok: true; tank: CheckedTank } | { ok: false; error: string };

const refuse = (error: string): TankCheck => ({ ok: false, error });

/** The roles a build is marked for, in the order the stats list them. */
function rolesOf(marks: BuildMarks): TankRole[] {
  return [
    ...(marks.enemy ? (['enemy'] as const) : []),
    ...(marks.player ? (['player'] as const) : []),
  ];
}

/** `tankStats` for each marked role, on the parts the browser makes from the same build. */
export function statsOfBuild(build: TankBuild): RoleStats {
  const parts = designPartsFromBuild(build);
  const stats: RoleStats = {};
  for (const role of rolesOf(build)) stats[role] = tankStats({ parts, role });
  return stats;
}

/** The one tier of a build, from the size of its body: the same for both roles. */
export const tierOfStats = (stats: RoleStats): number => (stats.enemy ?? stats.player)!.tier;

/**
 * What a stored version caches of its build: the tier and the stats of the marked roles, worked out
 * from the code alone, with the same functions a publish uses. Null when the code does not read or
 * marks no role (a stored code does, so null means the formulas or the reader changed).
 */
export function calculateStoredStats(code: string): { tier: number; stats: RoleStats } | null {
  try {
    const build = decodeBuildCode(code);
    if (rolesOf(build).length === 0) return null;
    const stats = statsOfBuild(build);
    return { tier: tierOfStats(stats), stats };
  } catch {
    return null;
  }
}

/** The editor's rules for one role, as its Save, Share and Test do: a message, or null. */
function roleProblem(parts: TankPart[], tier: number, role: TankRole): string | null {
  const asPlayer = role === 'player';
  const missing = creatorSavePrerequisite({ avatar: asPlayer, parts }, 'share');
  if (missing) return missing;
  const limit = creatorEditError(
    parts,
    tier,
    MAX_TIER,
    creatorBudget(tier, EDITOR_LEVEL, asPlayer),
  );
  if (limit) return CREATOR_EDIT_ERRORS[limit];
  const saved = editorSaveCheck(parts, tier, MAX_TIER);
  return saved.blocked ? saved.message : null;
}

/**
 * Checks a tank code that came in from outside, which can be anything. Never throws: the answer
 * is the tank, or the message to give back. The text is read as it is (no cleaning of blanks: that
 * is for a person pasting, not for an API).
 */
export function checkTankCode(input: unknown): TankCheck {
  if (typeof input !== 'string') return refuse('A tank code must be text.');
  if (input.length > MAX_CODE_LENGTH) return refuse('This tank code is too long.');
  let build: TankBuild;
  try {
    build = decodeBuildCode(input);
  } catch (error) {
    return refuse(error instanceof Error ? error.message : 'This tank code cannot be read.');
  }
  const roles = rolesOf(build);
  if (roles.length === 0)
    return refuse('A tank must be usable as an enemy, usable by the player, or both.');
  const parts = designPartsFromBuild(build);
  const stats = statsOfBuild(build);
  const tier = tierOfStats(stats);
  for (const role of roles) {
    const problem = roleProblem(parts, tier, role);
    if (problem) return refuse(roles.length > 1 ? `As ${role}: ${problem}` : problem);
  }
  return {
    ok: true,
    tank: {
      code: input,
      marks: { enemy: build.enemy, player: build.player },
      tier,
      stats,
      statsVersion: STAT_FORMULA_VERSION,
    },
  };
}

/** The columns of a stored version that the check decides, for the data layer to write. */
export function versionFieldsOf(tank: CheckedTank) {
  return {
    code: tank.code,
    usableAsEnemy: tank.marks.enemy,
    usableByPlayer: tank.marks.player,
    tier: tank.tier,
    stats: JSON.stringify(tank.stats),
    statsVersion: tank.statsVersion,
  };
}
