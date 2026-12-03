import paint from '../data/main-background.json';
import type { MainBackground } from '../core/main-background';
import { VISIBLE_AREA } from '../core/constants';
import type { Vec } from '../core/types';

const STILL: Readonly<Vec> = { x: 0, y: 0 };
/**
 * The share of a camera move a particle at depth `z` makes in its step: 0.4 (`move`) over
 * 1 + z / 2 (`advance`) in `core/main-background.ts`. While the camera is drawn `lag` behind its
 * latest place, the particle is drawn this share of `lag` further along.
 */
export const particleParallax = (z: number) => 0.4 / (1 + z / 2);

/** A gradient, followed by two bitmap layers at parent alpha0.5. */
export class MainBackgroundView {
  readonly canvas = document.createElement('canvas');
  private context: CanvasRenderingContext2D;
  private gradient = document.createElement('canvas');
  private pixels = document.createElement('canvas');
  private pixelContext: CanvasRenderingContext2D;
  private image: ImageData;
  private revision = -1;
  private lagX = 0;
  private lagY = 0;
  constructor() {
    for (const canvas of [this.canvas, this.gradient, this.pixels]) {
      canvas.width = VISIBLE_AREA.width;
      canvas.height = VISIBLE_AREA.height;
    }
    this.context = this.canvas.getContext('2d')!;
    this.pixelContext = this.pixels.getContext('2d')!;
    this.image = this.pixelContext.createImageData(VISIBLE_AREA.width, VISIBLE_AREA.height);
    const ctx = this.gradient.getContext('2d')!,
      m = paint.fill.matrix;
    const gradient = ctx.createLinearGradient(
      -819.2 * m.a + m.tx / 20,
      -819.2 * m.b + m.ty / 20,
      819.2 * m.a + m.tx / 20,
      819.2 * m.b + m.ty / 20,
    );
    for (const stop of paint.fill.stops)
      gradient.addColorStop(stop.ratio / 255, `rgb(${stop.color.join(' ')})`);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, VISIBLE_AREA.width, VISIBLE_AREA.height);
    this.draw();
  }
  /** `lag` is the camera's smooth-motion lag; stopped particles ignore it and stay still. */
  draw(background?: MainBackground, lag: Readonly<Vec> = STILL) {
    const { x: lagX, y: lagY } = background?.running ? lag : STILL;
    if (
      background &&
      background.revision === this.revision &&
      lagX === this.lagX &&
      lagY === this.lagY
    )
      return;
    this.lagX = lagX;
    this.lagY = lagY;
    this.context.globalAlpha = 1;
    this.context.drawImage(this.gradient, 0, 0);
    for (const layer of background?.layers ?? []) {
      this.image.data.fill(0);
      for (const p of layer.painted) {
        const share = particleParallax(p.z),
          x = Math.trunc(p.x + lagX * share),
          y = Math.trunc(p.y + lagY * share);
        if (x < 0 || x >= VISIBLE_AREA.width || y < 0 || y >= VISIBLE_AREA.height) continue;
        // setPixel32 replaces overlaps within a layer, including transparent particles.
        this.image.data.set([255, 255, 255, p.alpha], (y * VISIBLE_AREA.width + x) * 4);
      }
      this.pixelContext.putImageData(this.image, 0, 0);
      this.context.globalAlpha = 0.5;
      this.context.drawImage(this.pixels, 0, 0);
    }
    this.context.globalAlpha = 1;
    this.revision = background?.revision ?? -1;
  }
}
