// The hidden photoreal test switch (docs/photoreal-test-spec.md, section 2): `?photoreal=1` turns
// it on for the tab, `?photoreal=0` turns it off. Pure parsing, no browser; the tab's storage is
// `services/photoreal-store.ts`. It is not a setting and never part of a profile, save or tank code.

/** The tab's `sessionStorage` key. */
export const PHOTOREAL_STORAGE_KEY = 'soaptank.photoreal';

/** The start depths the readout offers (fields from the centre). */
export const PHOTOREAL_DEPTHS = [0, 20, 40, 60] as const;
export type PhotorealDepth = (typeof PHOTOREAL_DEPTHS)[number];

/**
 * `shader`: the live film shader (route B, the default, decision 194); `sprite`: baked sprites
 * (route A), which is also the fallback when WebGL2 or the shader is not there.
 */
export type PhotorealFilm = 'sprite' | 'shader';

/** The window event the readout sends to ask for a run at a depth (`detail`: the depth). */
export const PHOTOREAL_DEPTH_EVENT = 'soaptank:photoreal-depth';

export interface PhotorealSwitch {
  on: boolean;
  /** The start depth the address names, when the switch is on. */
  depth: PhotorealDepth | null;
  film: PhotorealFilm;
  /** What the tab's storage holds afterwards: `'1'` or null (nothing). */
  store: string | null;
}

export const PHOTOREAL_OFF: PhotorealSwitch = {
  on: false,
  depth: null,
  film: 'shader',
  store: null,
};

/**
 * Reads the switch: `photoreal=1` turns it on, `photoreal=0` turns it off and clears the storage,
 * anything else lets `stored` decide. `depth` and `film` count only while it is on; an invalid
 * value of either is ignored.
 */
export function parsePhotoreal(search: string, stored: string | null): PhotorealSwitch {
  const params = new URLSearchParams(search);
  const asked = params.get('photoreal');
  const on = asked === '1' ? true : asked === '0' ? false : stored === '1';
  if (!on) return PHOTOREAL_OFF;
  const depthText = params.get('depth');
  const depth = PHOTOREAL_DEPTHS.find((d) => String(d) === depthText) ?? null;
  const film: PhotorealFilm = params.get('film') === 'sprite' ? 'sprite' : 'shader';
  return { on: true, depth, film, store: '1' };
}

/** Whether a value is one of the depths the readout offers. */
export function isPhotorealDepth(value: unknown): value is PhotorealDepth {
  return PHOTOREAL_DEPTHS.some((d) => d === value);
}
