// The live tank of "My tank" as the photoreal film takes it: a `TankView` with bubbles, never put on a
// Pixi stage, whose film and shield hooks only keep the circles. So the pose, damage, hidden and dying
// parts and the shields are turned into circles by the game's own code.

import type { AssetPack } from '../assets/asset-pack';
import type { PoseReader } from '../core/art/pose-store';
import type { Tank } from '../core/types';
import { ArtTextures } from './art-textures';
import {
  liveRequest,
  pictureFrame,
  viewCircles,
  type FilmCircles,
  type PictureRequest,
} from './photoreal/picture-request';
import { FILM_ALPHA, FILM_R, FILM_STRIDE, type ShieldCircle } from './tank-film-hook';
import { TankView } from './tank-view';

/** The most CSS pixels to a pixel of the tank: a small one does not fill the window. */
const MOST = 3;

export interface PortraitView {
  /**
   * The tank as it is now, whole, in the middle of a picture of this size (CSS pixels). It points to
   * the right, as on its card, whatever way it was going.
   */
  read(
    tank: Tank,
    size: { width: number; height: number },
    pixelRatio: number,
    light: number,
  ): PictureRequest;
  destroy(): void;
}

/** What has to fit: the bubbles, and the shields round them as bubbles of their own. */
export function framing(circles: FilmCircles, shields: readonly ShieldCircle[]): FilmCircles {
  const rows = new Float64Array((circles.count + shields.length) * FILM_STRIDE);
  rows.set(circles.circles.subarray(0, circles.count * FILM_STRIDE));
  for (const [i, { radius, alpha }] of shields.entries()) {
    const at = (circles.count + i) * FILM_STRIDE;
    rows[at + FILM_R] = radius;
    rows[at + FILM_ALPHA] = alpha;
  }
  return viewCircles(rows, circles.count + shields.length);
}

export function createPortraitView(tank: Tank, pack: AssetPack, poses: PoseReader): PortraitView {
  const textures = new ArtTextures(),
    { cx, cy } = pictureFrame(tank.design, 1);
  let circles = viewCircles(new Float64Array(0), 0),
    shields: readonly ShieldCircle[] = [],
    // As it was first seen: its limbs move, and the picture must not grow and shrink with them.
    still: FilmCircles | undefined;
  const view = new TankView(tank.design, pack, textures, poses);
  view.film = {
    active: true,
    beginFrame() {},
    endFrame() {},
    drawTank(_tank, _placed, buffer, count) {
      circles = viewCircles(buffer, count);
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
  return {
    read(now, { width, height }, pixelRatio, light) {
      view.update(now);
      view.drawFilm(now);
      // The view calls the hook only when there is a circle to draw.
      shields = [];
      view.drawShield(now);
      if (!still && circles.count) still = framing(circles, shields);
      return {
        ...liveRequest({
          tank: now,
          circles,
          matrix: { a: MOST, b: 0, tx: width / 2 - cx * MOST, ty: height / 2 - cy * MOST },
          shields,
          width,
          height,
          pixelRatio,
          light,
        }),
        fit: 'portrait',
        still,
      };
    },
    destroy() {
      view.destroy();
      textures.destroy();
    },
  };
}
