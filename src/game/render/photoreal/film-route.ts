// Which way the photoreal test draws the tanks' film (decision 250): the live film shader (route B)
// when it can, else baked sprites (route A). Pure, so a test can run the table.

import type { PhotorealFilm } from '../../core/photoreal-switch';

export type FilmRoute = 'A' | 'B';

export interface RouteChoice {
  route: FilmRoute;
  /** Why this route: for A the reason it was chosen, shown in the readout. */
  reason: string;
}

/**
 * B when the switch asks for the shader (the default), the context is WebGL2 and the shader
 * compiled and linked on it; A in every other case, with the reason.
 */
export function pickRoute(input: {
  film: PhotorealFilm;
  webgl2: boolean;
  /** Whether the shader compiled and linked; only asked once the context is known to be WebGL2. */
  shaderOk: boolean;
}): RouteChoice {
  if (input.film === 'sprite') return { route: 'A', reason: 'film=sprite' };
  if (!input.webgl2) return { route: 'A', reason: 'no webgl2' };
  if (!input.shaderOk) return { route: 'A', reason: 'shader failed' };
  return { route: 'B', reason: 'film shader' };
}

/**
 * What the film lenses: the reef's own picture through its `filmBackdrop` getter. When there is no
 * getter, it gives nothing or the reef is hidden, the film gets `neutral` (a 1x1 picture) and the
 * lens is off, so the bubbles still draw, just without refraction.
 */
export function pickBackdrop<T>(
  reef: { filmBackdrop?: T | null; root: { visible: boolean } },
  neutral: T,
): { picture: T; lens: boolean } {
  const picture = typeof reef.filmBackdrop === 'undefined' ? null : reef.filmBackdrop;
  if (picture && reef.root.visible) return { picture, lens: true };
  return { picture: neutral, lens: false };
}
