import { DewdropAtlas } from '../../src/game/render/dewdrop-atlas';
import type { TankLook } from '../../src/game/render/dewdrop-tank';
import { parseFixtureQuery } from './query';

/**
 * What a fixture hands its `TankView`s to draw bubbles: a Dewdrop atlas of its own and the page's
 * light (`?light=`, default 1, a screen without a field). `light` overrides the page's light;
 * `resolution` is the canvas's pixel ratio. Fixture bundle only.
 */
export function fixtureTankLook(
  resolution = 1,
  light?: () => number,
): { look: TankLook; destroy(): void } {
  const atlas = new DewdropAtlas(),
    pinned = parseFixtureQuery(location.search).light ?? 1;
  return {
    look: { look: 'new', atlas, light: light ?? (() => pinned), resolution: () => resolution },
    destroy: () => atlas.destroy(),
  };
}
