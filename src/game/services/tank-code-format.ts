import type { TankDesign } from '../core/types';

/** One way of writing a tank design as text. */
export interface TankCodeFormat {
  /** Format version. Today's codes carry no version in their text; they are version 1 by definition. */
  readonly version: number;
  /** Pure shape test on trimmed text, no decryption. Formats must never recognise each other's codes. */
  recognises(code: string): boolean;
  decode(code: string): Promise<TankDesign>;
  encode(tank: TankDesign): Promise<string>;
}
