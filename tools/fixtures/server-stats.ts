import {
  BUILD_LIMITS,
  BUILT_IN_MIN_HIT,
  PLAYER_MIN_HIT,
  canonicalBuild,
  designPartsFromBuild,
  marksOfDesign,
  type BuildPart,
  type TankBuild,
} from '../../src/game/core/tank-build';
import { encodeBuildCode, decodeBuildCode } from '../../src/game/core/tank-code-v2';
import { AVATARS, BOSSES, ENEMIES } from '../../src/game/data/catalog';
import { tankStats, type TankRole, type TankStats } from '../../src/game/simulation/tank-stats';
import { checkTankCode } from '../../server/src/tank-submission';

/**
 * Tank codes whose stats the browser and the server must give alike (plan, section 5: "the browser
 * and the server return identical stats for the same build"; "deliberately abusive builds
 * (stacked, tiny, scattered) get sensible stats"). Pure: the Bun tests and the browser fixture both
 * make the list, so a code that differs between the two engines shows up as a different list.
 */
export interface StatExample {
  label: string;
  code: string;
  /** The floor the code is read with: the built-in one for the built-in tanks, else a player's. */
  minHit: number;
}

const BUBBLE = 1003;
const CANNON = 2001;
const BEHAVIOR_A = 6001;
const BEHAVIOR_B = 6002;
const part = (type: number, x = 0, y = 0, scale = 10000, extra: Partial<BuildPart> = {}) =>
  ({ type, x, y, rotation: 0, scale, twin: -1, ...extra }) satisfies BuildPart;
const build = (parts: BuildPart[], enemy = true, player = false): TankBuild => ({
  enemy,
  player,
  parts,
});
const MAX = BUILD_LIMITS.maxPosition;
const many = (count: number, make: (index: number) => BuildPart) =>
  Array.from({ length: count }, (_, i) => make(i));

/**
 * The 75 built-in tanks, as the game's own code of each: the built-in floor is the one door the
 * Boss's smaller hit sizes pass, so the server (a player's door) refuses the Boss's code.
 */
function builtIn(): StatExample[] {
  return [...AVATARS, ...ENEMIES, ...BOSSES].map((design) => ({
    label: `built-in ${design.name} (${design.avatar ? 'player' : 'enemy'})`,
    minHit: BUILT_IN_MIN_HIT,
    code: encodeBuildCode(
      canonicalBuild(design.parts, marksOfDesign(design.avatar), BUILT_IN_MIN_HIT),
      BUILT_IN_MIN_HIT,
    ),
  }));
}

/** Builds made to be hard on the formulas and on the limits. */
function abusive(): StatExample[] {
  const examples: [string, TankBuild][] = [
    ['one small bubble', build([part(1001)])],
    ['both marks, a bubble and a cannon', build([part(BUBBLE), part(CANNON, 500)], true, true)],
    ['player, a bubble and a cannon', build([part(BUBBLE), part(CANNON, 500)], false, true)],
    ['400 bubbles stacked in one place', build(many(400, () => part(BUBBLE)))],
    ['400 tiny bubbles stacked', build(many(400, () => part(BUBBLE, 0, 0, 1)))],
    [
      '400 tiny bubbles scattered to the limits',
      build(
        many(400, (i) => part(BUBBLE, i % 2 ? MAX : -MAX, i % 4 < 2 ? MAX : -MAX, 1 + (i % 7))),
      ),
    ],
    [
      '400 bubbles on a grid',
      build(many(400, (i) => part(BUBBLE, ((i % 20) - 10) * 700, (Math.floor(i / 20) - 10) * 700))),
    ],
    ['one bubble at the biggest scale', build([part(BUBBLE, 0, 0, BUILD_LIMITS.maxScale)])],
    ['a bubble at the far corner', build([part(BUBBLE, MAX, -MAX)])],
    [
      'a bubble with the largest hit size',
      build([part(BUBBLE, 0, 0, 10000, { hit: BUILD_LIMITS.maxHit })]),
    ],
    [
      '400 cannons around a bubble (more weapon than any tier carries)',
      build([
        part(BUBBLE),
        ...many(399, (i) => part(CANNON, (i % 40) * 20, Math.floor(i / 40) * 20)),
      ]),
    ],
    ['two different behaviors', build([part(BUBBLE), part(BEHAVIOR_A), part(BEHAVIOR_B)])],
    ['no bubble at all', build([part(CANNON)])],
    ['neither mark', build([part(BUBBLE)], false, false)],
    ['player with no weapon', build([part(BUBBLE)], false, true)],
  ];
  // Encoded and read with a player's floor: an abusive build under 100 % is refused here, not skipped.
  return examples.map(([label, tank]) => ({
    label,
    code: encodeBuildCode(tank),
    minHit: PLAYER_MIN_HIT,
  }));
}

export function statExamples(): StatExample[] {
  return [...builtIn(), ...abusive()];
}

/**
 * What the browser's own path gives for a code: the editor's `tankStats` on the build's parts.
 * Read with the floor of its example: the built-in one for the built-in tanks, as the catalog reads
 * them (only the Boss's code is under a player's), a player's for the abusive builds.
 */
export function browserStats(
  code: string,
  minHit = PLAYER_MIN_HIT,
): { enemy?: TankStats; player?: TankStats } {
  const build = decodeBuildCode(code, minHit);
  const parts = designPartsFromBuild(build, minHit);
  const stats: { enemy?: TankStats; player?: TankStats } = {};
  for (const role of ['enemy', 'player'] as TankRole[])
    if (build[role]) stats[role] = tankStats({ parts, role });
  return stats;
}

/** Each example with the stats of the browser's path and the verdict of the server's check. */
export interface StatReportRow {
  label: string;
  code: string;
  /** `browserStats`. */
  browser: { enemy?: TankStats; player?: TankStats };
  /** `checkTankCode`: the stats it gives, or the message it refuses with. */
  server: { stats: { enemy?: TankStats; player?: TankStats }; tier: number } | { error: string };
}
export function statReport(): StatReportRow[] {
  return statExamples().map(({ label, code, minHit }) => {
    const checked = checkTankCode(code);
    return {
      label,
      code,
      browser: browserStats(code, minHit),
      server: checked.ok
        ? { stats: checked.tank.stats, tier: checked.tank.tier }
        : { error: checked.error },
    };
  });
}
