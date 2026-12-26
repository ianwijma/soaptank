/*
 * Pure: the command line of `tank:render`. Throws an Error that names the problem.
 */

export const DEFAULT_BACKGROUND = '#101a2b';

const BOOLEAN = new Set([
  'ring',
  'facts',
  'same-scale',
  'code',
  'strip',
  'style-ref',
  'style-labels',
  'rings',
  'square',
  'flat',
  'no-label',
]);
const VALUE = new Set([
  'out',
  'size',
  'facts-out',
  'code-out',
  'frames',
  'step',
  'sheet',
  'ids',
  'files',
  'items',
  'row-breaks',
  'columns',
  'cell',
  'title',
  'out-json',
  'side',
  'background',
]);
/** Options of `tank:fit` that are easily tried here. */
const FIT_ONLY = new Set(['palette', 'outline', 'no-outline']);

export interface RenderOptions {
  positional: string[];
  /** The value of a flag as given ("true" for a boolean one). */
  flag(name: string): string | undefined;
  flat: boolean;
  side: 'player' | 'enemy';
  /** "none", "game" or a #colour. */
  background: string;
  size: number;
  cell?: number;
  columns?: number;
  /** 0 without --frames. */
  frames: number;
  step: number;
  /** What to tell the user on stderr. */
  notes: string[];
}

export function parseRenderOptions(args: readonly string[]): RenderOptions {
  const flags = new Map<string, string>();
  const positional: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const key = arg.slice(2);
    if (FIT_ONLY.has(key))
      throw new Error(
        `${arg} belongs to tank:fit and only shapes or colours the flat drawing's bubble types.`,
      );
    if (BOOLEAN.has(key)) flags.set(key, 'true');
    else if (VALUE.has(key)) {
      const value = args[++i];
      if (value === undefined || value === '' || value.startsWith('--'))
        throw new Error(`${arg} needs a value.`);
      flags.set(key, value);
    } else throw new Error(`Unknown option ${arg}.`);
  }

  const whole = (name: string, min: number, max = Number.MAX_SAFE_INTEGER) => {
    const text = flags.get(name);
    if (text === undefined) return undefined;
    const n = Number(text);
    if (!Number.isInteger(n) || n < min || n > max)
      throw new Error(
        max === Number.MAX_SAFE_INTEGER
          ? `--${name} must be a whole number of at least ${min}.`
          : `--${name} must be a whole number from ${min} to ${max}.`,
      );
    return n;
  };

  const side = flags.get('side') ?? 'player';
  if (side !== 'player' && side !== 'enemy') throw new Error('--side is player or enemy.');
  const background = flags.get('background') ?? DEFAULT_BACKGROUND;
  if (!/^(none|game|#[0-9a-f]{3}|#[0-9a-f]{6})$/i.test(background))
    throw new Error('--background is none, game, #rgb or #rrggbb.');

  const notes: string[] = [];
  let flat = flags.has('flat');
  const svg = flags.get('out')?.endsWith('.svg') === true;
  if (!flat && svg) {
    flat = true;
    notes.push('note: an .svg is always the flat drawing');
  }
  if (flat && flags.has('side'))
    throw new Error('--side is for the photoreal picture; the flat drawing has no side colour.');
  if (flat && background === 'game')
    throw new Error('--background game is for the photoreal picture, not the flat drawing.');

  return {
    positional,
    flag: (name) => flags.get(name),
    flat,
    side,
    background,
    size: whole('size', 16, 4096) ?? 512,
    cell: whole('cell', 64, 2048),
    columns: whole('columns', 1),
    frames: whole('frames', 1) ?? 0,
    step: whole('step', 1) ?? 5,
    notes,
  };
}
