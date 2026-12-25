// The photoreal switch (docs/photoreal-test-spec.md, sections 2 and 12): `auto` is the player's
// case, and `?photoreal=1` the developer's `test` mode (readout, depth buttons and the test run).
// Pure parsing, no browser; the tab's storage is `services/photoreal-store.ts`. It is not a setting
// and never part of a profile, save or tank code.

/** The tab's `sessionStorage` key. */
export const PHOTOREAL_STORAGE_KEY = 'soaptank.photoreal';

/** A key a tab may still hold, removed once (decision 276). */
export const PHOTOREAL_FAILED_KEY = 'soaptank.photoreal.failed';

/** The start depths the readout offers (fields from the centre). */
export const PHOTOREAL_DEPTHS = [0, 20, 40, 60] as const;
export type PhotorealDepth = (typeof PHOTOREAL_DEPTHS)[number];

/** The window event the readout sends to ask for a run at a depth (`detail`: the depth). */
export const PHOTOREAL_DEPTH_EVENT = 'soaptank:photoreal-depth';

export type PhotorealMode = 'auto' | 'test';

export interface PhotorealSwitch {
  mode: PhotorealMode;
  /** The start depth the address names, in test mode. */
  depth: PhotorealDepth | null;
  /** What the tab's storage holds afterwards: `'1'` or null (nothing). */
  store: string | null;
}

export const PHOTOREAL_AUTO: PhotorealSwitch = {
  mode: 'auto',
  depth: null,
  store: null,
};

/**
 * Reads the switch: `photoreal=1` in the address, or `'1'` stored, is `test`; anything else counts
 * as not there and is `auto`. `depth` counts only in `test`; an invalid value is ignored.
 */
export function parsePhotoreal(search: string, stored: string | null): PhotorealSwitch {
  const params = new URLSearchParams(search);
  if (params.get('photoreal') !== '1' && stored !== '1') return PHOTOREAL_AUTO;
  const depthText = params.get('depth');
  const depth = PHOTOREAL_DEPTHS.find((d) => String(d) === depthText) ?? null;
  return { mode: 'test', depth, store: '1' };
}

/** Whether a value is one of the depths the readout offers. */
export function isPhotorealDepth(value: unknown): value is PhotorealDepth {
  return PHOTOREAL_DEPTHS.some((d) => d === value);
}
