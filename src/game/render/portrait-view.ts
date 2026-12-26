// The live tank of the tank information portrait as the photoreal film takes it: a `TankView` with
// bubbles, never put on a Pixi stage, whose film and shield hooks only keep the circles and the
// matrix. So the pose, damage, hidden and dying parts and the shields are turned into circles
// by the game's own code.

import type { AssetPack } from '../assets/asset-pack';
import type { PoseReader } from '../core/art/pose-store';
import { VISIBLE_AREA } from '../core/constants';
import type { Tank } from '../core/types';
import { ArtTextures } from './art-textures';
import { liveRequest, viewCircles, type PictureRequest } from './photoreal/picture-request';
import type { ShieldCircle } from './tank-film-hook';
import { TankView } from './tank-view';

export interface PortraitView {
  /** The tank as it is now, as a picture of the whole view area with the tank in its middle. */
  read(tank: Tank, pixelRatio: number, light: number): PictureRequest;
  destroy(): void;
}

export function createPortraitView(tank: Tank, pack: AssetPack, poses: PoseReader): PortraitView {
  const textures = new ArtTextures();
  let circles = viewCircles(new Float64Array(0), 0),
    matrix = { a: 1, b: 0, tx: 0, ty: 0 },
    shields: readonly ShieldCircle[] = [];
  const view = new TankView(tank.design, pack, textures, poses);
  view.film = {
    active: true,
    beginFrame() {},
    endFrame() {},
    drawTank(_tank, placed, buffer, count) {
      circles = viewCircles(buffer, count);
      matrix = { a: placed.a, b: placed.b, tx: placed.tx, ty: placed.ty };
    },
  };
  view.shieldHook = {
    active: true,
    beginFrame() {},
    endFrame() {},
    draw(_tank, circles) {
      shields = circles;
    },
  };
  view.container.position.set(VISIBLE_AREA.cx, VISIBLE_AREA.cy);
  return {
    read(now, pixelRatio, light) {
      view.update(now);
      view.drawFilm(now);
      // The view calls the hook only when there is a circle to draw.
      shields = [];
      view.drawShield(now);
      return liveRequest({
        tank: now,
        circles,
        matrix,
        shields,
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
