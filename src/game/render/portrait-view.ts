// The live tank of the tank information portrait as the photoreal film takes it: a `TankView` in
// the new look, never put on a Pixi stage, whose film hook only keeps the circles and the matrix.
// So the pose, damage, hidden and dying parts are turned into circles by the game's own code.

import type { AssetPack } from '../assets/asset-pack';
import type { PoseReader } from '../core/art/pose-store';
import { VISIBLE_AREA } from '../core/constants';
import type { Tank } from '../core/types';
import { ArtTextures } from './art-textures';
import type { DewdropAtlas } from './dewdrop-atlas';
import { liveRequest, viewCircles, type PictureRequest } from './photoreal/picture-request';
import { TankView } from './tank-view';

/** The film draws no sprites, so the view asks the atlas for nothing it needs. */
const NO_ATLAS = { frames: () => undefined } as unknown as DewdropAtlas;

export interface PortraitView {
  /** The tank as it is now, as a picture of the whole view area with the tank in its middle. */
  read(tank: Tank, pixelRatio: number, light: number): PictureRequest;
  destroy(): void;
}

export function createPortraitView(tank: Tank, pack: AssetPack, poses: PoseReader): PortraitView {
  const textures = new ArtTextures();
  let light = 1,
    circles = viewCircles(new Float64Array(0), 0),
    matrix = { a: 1, b: 0, tx: 0, ty: 0 };
  const view = new TankView(tank.design, pack, textures, poses, {
    look: 'new',
    atlas: NO_ATLAS,
    light: () => light,
    resolution: () => 1,
  });
  view.film = {
    active: true,
    beginFrame() {},
    endFrame() {},
    drawTank(_tank, placed, buffer, count) {
      circles = viewCircles(buffer, count);
      matrix = { a: placed.a, b: placed.b, tx: placed.tx, ty: placed.ty };
    },
  };
  view.container.position.set(VISIBLE_AREA.cx, VISIBLE_AREA.cy);
  return {
    read(now, pixelRatio, lightNow) {
      light = lightNow;
      view.update(now);
      view.drawFilm(now);
      return liveRequest({
        tank: now,
        circles,
        matrix,
        width: VISIBLE_AREA.width,
        height: VISIBLE_AREA.height,
        pixelRatio,
        light,
      });
    },
    destroy() {
      view.destroy();
      textures.destroy();
    },
  };
}
