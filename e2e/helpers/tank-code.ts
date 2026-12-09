import { execFileSync } from 'node:child_process';
import type { TankDesign, TankPart } from '../../src/game/core/types';
/**
 * A tank in the old code, which carries the tank's name, author and id (the new code holds the
 * build only). The game reads it as an import and converts it. Uses the production codec in Bun;
 * Node ESM requires attributes on the catalog JSON imports.
 */
export const encodeFixtureTank = (tank: TankDesign) =>
  execFileSync(
    'bun',
    [
      '-e',
      "import { encryptedTankCode } from './src/game/services/tank-code'; console.log(await encryptedTankCode.encode(await Bun.stdin.json()));",
    ],
    { input: JSON.stringify(tank), encoding: 'utf8' },
  ).trim();
/**
 * The parts as the new code holds them: positions in hundredths, rotation in hundredths of a
 * degree, scale in ten-thousandths, the radius looked up from the type, keys made from the order.
 * A tank saved in the editor and read back from its code comes out like this.
 */
export const roundedToBuild = (parts: TankPart[], avatar = true): TankPart[] =>
  JSON.parse(
    execFileSync(
      'bun',
      [
        '-e',
        "import { canonicalBuild, designPartsFromBuild, marksOfDesign } from './src/game/core/tank-build'; const input = await Bun.stdin.json(); console.log(JSON.stringify(designPartsFromBuild(canonicalBuild(input.parts, marksOfDesign(input.avatar)))));",
      ],
      { input: JSON.stringify({ parts, avatar }), encoding: 'utf8' },
    ),
  );
/** The identity of a tank's parts, as a publish notes it in the profile's `published` link. */
export const partsIdentityOf = (parts: TankPart[]): string =>
  execFileSync(
    'bun',
    [
      '-e',
      "import { partsIdentity } from './src/game/core/published'; console.log(partsIdentity({ parts: await Bun.stdin.json() }));",
    ],
    { input: JSON.stringify(parts), encoding: 'utf8' },
  ).trim();
/** What a part is apart from its key: its twin is the index of the part it names. */
export const shapeOf = (parts: TankPart[]) =>
  parts.map(({ key: _key, twin, ...rest }) => ({
    ...rest,
    twin: parts.findIndex((other) => other.key === twin),
  }));
/** A tank in the new code with both role marks: usable as an enemy and by the player. */
export const encodeFixtureBothRoles = (tank: TankDesign) =>
  execFileSync(
    'bun',
    [
      '-e',
      "import { canonicalBuild } from './src/game/core/tank-build'; import { encodeBuildCode } from './src/game/core/tank-code-v2'; const tank = await Bun.stdin.json(); console.log(encodeBuildCode(canonicalBuild(tank.parts, { enemy: true, player: true })));",
    ],
    { input: JSON.stringify(tank), encoding: 'utf8' },
  ).trim();
/** A tank in the new code, as the game writes it. */
export const encodeFixtureBuild = (tank: TankDesign) =>
  execFileSync(
    'bun',
    [
      '-e',
      "import { encodeTankCode } from './src/game/services/tank-code'; console.log(await encodeTankCode(await Bun.stdin.json()));",
    ],
    { input: JSON.stringify(tank), encoding: 'utf8' },
  ).trim();
/** The same build as a code in the new format that marks both roles (the workshop's marks come from the code). */
export const withBothRoleMarks = (code: string) =>
  execFileSync(
    'bun',
    [
      '-e',
      "import { decodeBuildCode, encodeBuildCode } from './src/game/core/tank-code-v2'; console.log(encodeBuildCode({ ...decodeBuildCode(await Bun.stdin.text()), enemy: true, player: true }));",
    ],
    { input: code, encoding: 'utf8' },
  ).trim();
/** The two role marks of a code in the new format, read with the production codec in Bun. */
export const marksOfCode = (code: string): { enemy: boolean; player: boolean } =>
  JSON.parse(
    execFileSync(
      'bun',
      [
        '-e',
        "import { decodeBuildCode } from './src/game/core/tank-code-v2'; const b = decodeBuildCode(await Bun.stdin.text()); console.log(JSON.stringify({ enemy: b.enemy, player: b.player }));",
      ],
      { input: code, encoding: 'utf8' },
    ),
  );
