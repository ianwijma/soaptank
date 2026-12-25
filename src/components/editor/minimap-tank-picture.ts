// The mini-map's tank in the photoreal film: the shared picture maker paints it into a canvas of its
// own, which the map draws inside the ring.

import { tankToMinimap, type Bounds, type Viewport } from '@/game/core/editor-view';
import type { TankPart } from '@/game/core/types';
import { minimapRequest } from '@/game/render/photoreal/picture-request';
import type { LivePictures } from '../photoreal-pictures';
import { livePictures } from '../photoreal-pictures-live';
import { SLOW_DRAW_MS } from './editor-tank-picture';

export class MinimapTankPicture {
  /** The last paint took long (the maker changes size for the map and back). */
  slow = false;
  private readonly canvas = document.createElement('canvas');
  private painted = false;

  constructor(private readonly live: LivePictures = livePictures.live()) {}

  /** Calls `listener` when painting again makes sense (the maker or a gun is there). */
  subscribe(listener: () => void) {
    return this.live.subscribe(listener);
  }

  /** The last painted picture, or null while there is none. */
  get picture() {
    return this.painted ? this.canvas : null;
  }

  /**
   * Paints the tank as it is now. A map that is not `visible` (a narrow window, the phone) is not
   * painted and, like an empty tank, holds no guns.
   */
  paint(
    parts: readonly TankPart[],
    world: Bounds,
    size: Viewport,
    pixelRatio: number,
    visible: boolean,
  ) {
    if (parts.length === 0) this.painted = false;
    if (parts.length === 0 || !visible) return this.live.clear();
    if (this.live.spent()) return;
    const started = performance.now(),
      origin = tankToMinimap(world, size, { x: 0, y: 0 }),
      unit = tankToMinimap(world, size, { x: 1, y: 0 });
    const result = this.live.paint(
      this.canvas,
      minimapRequest({
        design: { parts: [...parts] },
        ...size,
        pixelRatio,
        originX: origin.x,
        originY: origin.y,
        scale: unit.x - origin.x,
      }),
    );
    if (result !== 'ready') return;
    this.painted = true;
    this.slow = performance.now() - started > SLOW_DRAW_MS;
  }

  release() {
    this.live.release();
    this.canvas.width = this.canvas.height = 0;
    this.painted = false;
  }
}
