import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import type { Look } from '../../src/game/core/types';
import { DewdropAtlas } from '../../src/game/render/dewdrop-atlas';
import type { TankLook } from '../../src/game/render/dewdrop-tank';
import { parseFixtureQuery } from './look';

/**
 * What a fixture hands its `TankView`s to draw in the page's look (`?look=`, `?light=`): the new
 * look with a Dewdrop atlas of its own, or nothing for the classic look. `light` overrides the
 * page's light (default 1, a screen without a field); `resolution` is the canvas's pixel ratio.
 * Fixture bundle only.
 */
export function fixtureTankLook(
  resolution = 1,
  light?: () => number,
): { look: TankLook | undefined; destroy(): void } {
  if ((DEFAULT_SETTINGS as { look: Look }).look !== 'new') return { look: undefined, destroy() {} };
  const atlas = new DewdropAtlas(),
    pinned = parseFixtureQuery(location.search).light ?? 1;
  return {
    look: { look: 'new', atlas, light: light ?? (() => pinned), resolution: () => resolution },
    destroy: () => atlas.destroy(),
  };
}
