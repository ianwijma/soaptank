import { canonicalBuild, marksOfDesign } from '../core/tank-build';
import { encodeBuildCode, isBuildCode } from '../core/tank-code-v2';
import type { TankDesign } from '../core/types';
import { normalizeDesign } from '../simulation/design-stats';
import { buildTankCode } from './tank-code-build';
import { encryptedTankCode } from './tank-code-encrypted';
import type { TankCodeFormat } from './tank-code-format';

export type { TankCodeFormat } from './tank-code-format';
export { buildTankCode } from './tank-code-build';
export { encryptedTankCode } from './tank-code-encrypted';

/** Every format the game can read. Formats are told apart by the shape of the text. */
export const TANK_CODE_FORMATS: readonly TankCodeFormat[] = [buildTankCode, encryptedTankCode];
/** The format new codes are written in. The old one is import only (decision 2). */
export const DEFAULT_TANK_CODE_FORMAT: TankCodeFormat = buildTankCode;

/** The first format that recognises the (trimmed) code, if any. */
export function tankCodeFormatFor(
  code: string,
  formats: readonly TankCodeFormat[] = TANK_CODE_FORMATS,
): TankCodeFormat | undefined {
  code = code.trim();
  return formats.find((format) => format.recognises(code));
}

/**
 * A design read from an old code, converted to the new code: its code is the new code of its
 * build. Everything else stays as the old code had it (name, author, id, role and the parts as
 * they were, so the tank is the one that was copied and a library that holds it already still
 * knows it). A tank that is no valid build is refused with the build's own message.
 */
function converted(design: TankDesign): TankDesign {
  try {
    const build = canonicalBuild(design.parts, marksOfDesign(design.avatar));
    return normalizeDesign({ ...design, sourceCode: encodeBuildCode(build) });
  } catch (error) {
    const why = error instanceof Error ? error.message.replace(/\.$/, '') : 'it is not valid';
    throw new Error(`This old tank code cannot be converted to the new code (${why}).`);
  }
}

/**
 * A design from outside (an imported file) with its code in the new format: a new code stays, an
 * old one is replaced by the new code of the parts, and a tank whose parts are no valid build keeps
 * no code (it still plays; it has nothing to share until it is saved again).
 */
export function withNewSourceCode(design: TankDesign): TankDesign {
  if (design.sourceCode === undefined || isBuildCode(design.sourceCode)) return design;
  const rest: TankDesign = { ...design };
  delete rest.sourceCode;
  try {
    const build = canonicalBuild(design.parts, marksOfDesign(design.avatar));
    return { ...rest, sourceCode: encodeBuildCode(build) };
  } catch {
    return rest;
  }
}

export async function decodeTankCode(code: string): Promise<TankDesign> {
  const format = tankCodeFormatFor(code);
  if (!format) {
    // Hex text over the old format's length limit is an old code: say it is too long.
    if (code.trim().length > 200000 && /^[a-f0-9]+$/i.test(code.trim().slice(0, 64)))
      throw new Error('This tank code is too long.');
    throw new Error('Paste a complete tank code.');
  }
  const design = await format.decode(code);
  // Old codes are import only: the tank comes out as the new code holds it.
  return format.version < DEFAULT_TANK_CODE_FORMAT.version ? converted(design) : design;
}
export async function encodeTankCode(tank: TankDesign): Promise<string> {
  return DEFAULT_TANK_CODE_FORMAT.encode(tank);
}
