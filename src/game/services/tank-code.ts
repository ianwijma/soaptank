import type { TankDesign } from '../core/types';
import { encryptedTankCode } from './tank-code-encrypted';
import type { TankCodeFormat } from './tank-code-format';

export type { TankCodeFormat } from './tank-code-format';
export { encryptedTankCode } from './tank-code-encrypted';

/** Every format the game can read. Formats are told apart by the shape of the text. */
export const TANK_CODE_FORMATS: readonly TankCodeFormat[] = [encryptedTankCode];
/** The format new codes are written in. */
export const DEFAULT_TANK_CODE_FORMAT: TankCodeFormat = encryptedTankCode;

/** The first format that recognises the (trimmed) code, if any. */
export function tankCodeFormatFor(
  code: string,
  formats: readonly TankCodeFormat[] = TANK_CODE_FORMATS,
): TankCodeFormat | undefined {
  code = code.trim();
  return formats.find((format) => format.recognises(code));
}

export async function decodeTankCode(code: string): Promise<TankDesign> {
  const format = tankCodeFormatFor(code);
  if (!format) throw new Error('Paste a complete tank code.');
  return format.decode(code);
}
export async function encodeTankCode(tank: TankDesign): Promise<string> {
  return DEFAULT_TANK_CODE_FORMAT.encode(tank);
}
