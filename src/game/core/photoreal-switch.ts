// The photoreal switch (docs/photoreal-test-spec.md, sections 2 and 12): `auto` is the player's
// case (photoreal exactly when the look is New, unless it failed in this tab), `?photoreal=0` is
// the developer's `off` (drop-style New look) and `?photoreal=1` the developer's `test` mode
// (photoreal whatever the look, with readout, depth buttons and the test run). Pure parsing, no
// browser; the tab's storage is `services/photoreal-store.ts`. It is not a setting and never part
// of a profile, save or tank code.
import type { Look } from './types';

/** The tab's `sessionStorage` key. */
export const PHOTOREAL_STORAGE_KEY = 'soaptank.photoreal';
/** The tab's mark that photoreal could not start (decision 268): drop-style New until the tab closes. */
export const PHOTOREAL_FAILED_KEY = 'soaptank.photoreal.failed';

/** The start depths the readout offers (fields from the centre). */
export const PHOTOREAL_DEPTHS = [0, 20, 40, 60] as const;
export type PhotorealDepth = (typeof PHOTOREAL_DEPTHS)[number];

/**
 * `shader`: the live film shader (route B, the default, decision 250); `sprite`: baked sprites
 * (route A), which is also the fallback when WebGL2 or the shader is not there.
 */
export type PhotorealFilm = 'sprite' | 'shader';

/** The window event the readout sends to ask for a run at a depth (`detail`: the depth). */
export const PHOTOREAL_DEPTH_EVENT = 'soaptank:photoreal-depth';

export type PhotorealMode = 'auto' | 'off' | 'test';

export interface PhotorealSwitch {
  mode: PhotorealMode;
  /** The start depth the address names, in test mode. */
  depth: PhotorealDepth | null;
  film: PhotorealFilm;
  /** What the tab's storage holds afterwards: `'1'`, `'0'` or null (nothing). */
  store: string | null;
}

export const PHOTOREAL_AUTO: PhotorealSwitch = {
  mode: 'auto',
  depth: null,
  film: 'shader',
  store: null,
};

/** Kept for the server and tests: the switch with nothing asked is `auto`. */
export const PHOTOREAL_OFF: PhotorealSwitch = PHOTOREAL_AUTO;

/**
 * Reads the switch: `photoreal=1` is `test`, `photoreal=0` is `off`, anything else lets `stored`
 * (`'1'` or `'0'`) decide, and nothing stored is `auto`. `depth` and `film` count only in `test`;
 * an invalid value of either is ignored.
 */
export function parsePhotoreal(search: string, stored: string | null): PhotorealSwitch {
  const params = new URLSearchParams(search);
  const asked = params.get('photoreal');
  const value =
    asked === '1' || asked === '0' ? asked : stored === '1' || stored === '0' ? stored : null;
  if (value === null) return PHOTOREAL_AUTO;
  if (value === '0') return { mode: 'off', depth: null, film: 'shader', store: '0' };
  const depthText = params.get('depth');
  const depth = PHOTOREAL_DEPTHS.find((d) => String(d) === depthText) ?? null;
  const film: PhotorealFilm = params.get('film') === 'sprite' ? 'sprite' : 'shader';
  return { mode: 'test', depth, film, store: '1' };
}

/**
 * Whether photoreal is the picture now. Never in the Classic look, whatever the mode or address
 * (Classic players never get photoreal). In the New look: test mode always, `auto` when photoreal
 * has not failed in this tab, `off` never.
 */
export function photorealWanted(mode: PhotorealMode, look: Look, failed: boolean): boolean {
  if (look !== 'new') return false;
  return mode === 'test' || (mode === 'auto' && !failed);
}

/**
 * Whether the tank pictures (cards, portrait, editor) are photoreal: with the New look always, also
 * when the game's own photoreal failed in this tab (a picture that cannot be made waits and tries
 * again, it never falls back to the drawn tank). Only an explicitly chosen old look keeps today's
 * drawn pictures: the Classic look, or the developer's drop switch (`off`).
 */
export function photorealPicturesWanted(mode: PhotorealMode, look: Look): boolean {
  return look === 'new' && mode !== 'off';
}

/** Whether a value is one of the depths the readout offers. */
export function isPhotorealDepth(value: unknown): value is PhotorealDepth {
  return PHOTOREAL_DEPTHS.some((d) => d === value);
}
