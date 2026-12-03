import paint from '../data/main-background.json';
import type { MainBackground } from '../core/main-background';
import type { Vec } from '../core/types';
import { viewGeometry, type ViewGeometry } from '../core/view-geometry';

const STILL: Readonly<Vec> = { x: 0, y: 0 };
/**
 * The share of a camera move a particle at depth `z` makes in its step: 0.4 (`move`) over
 * 1 + z / 2 (`advance`) in `core/main-background.ts`. While the camera is drawn `lag` behind its
 * latest place, the particle is drawn this share of `lag` further along.
 */
export const particleParallax = (z: number) => 0.4 / (1 + z / 2);

/**
 * A gradient, followed by two bitmap layers at parent alpha0.5, over the whole visible area of
 * `view`. The gradient runs over the simulation box's rectangle and holds its end colours beyond it,
 * exactly like the stylesheet's gradient behind the stage (`.stage-frame`, `.stage-background`), so
 * the two are one picture with no seam at the box's edge. Without a view it is the 550x450 picture
 * the editor-less fixtures and the renderer's own fallback background show.
 */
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
  private width = 0;
  private height = 0;
  constructor(view: ViewGeometry = viewGeometry()) {
    this.context = this.canvas.getContext('2d')!;
    this.pixelContext = this.pixels.getContext('2d')!;
    this.image = this.layout(view);
    this.draw();
  }
  /** The size in stage pixels the picture covers now. */
  get size() {
    return { width: this.width, height: this.height };
  }
  /** Covers the visible area of a new view; the next `draw` paints it in full. */
  resize(view: ViewGeometry) {
    const { width, height } = view.visible;
    if (width === this.width && height === this.height) return;
    this.image = this.layout(view);
    this.revision = -1;
    this.draw();
  }
  private layout(view: ViewGeometry): ImageData {
    this.width = Math.max(1, Math.ceil(view.visible.width));
    this.height = Math.max(1, Math.ceil(view.visible.height));
    for (const canvas of [this.canvas, this.gradient, this.pixels]) {
      canvas.width = this.width;
      canvas.height = this.height;
    }
    const ctx = this.gradient.getContext('2d')!,
      m = paint.fill.matrix,
      // The authored gradient is laid over the box; the canvas is as big as the visible area.
      left = view.visible.cx - view.box.cx,
      top = view.visible.cy - view.box.cy;
    const gradient = ctx.createLinearGradient(
      left - 819.2 * m.a + m.tx / 20,
      top - 819.2 * m.b + m.ty / 20,
      left + 819.2 * m.a + m.tx / 20,
      top + 819.2 * m.b + m.ty / 20,
    );
    // The authored fill repeats its last ratio with another colour, which only showed past the
    // end of a 550x450 canvas (there is none). The picture now reaches past the box, where the
    // gradient holds its end colour, so the first stop at a ratio is the one that counts.
    const seen = new Set<number>();
    for (const stop of paint.fill.stops) {
      if (seen.has(stop.ratio)) continue;
      seen.add(stop.ratio);
      gradient.addColorStop(stop.ratio / 255, `rgb(${stop.color.join(' ')})`);
    }
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, this.width, this.height);
    return this.pixelContext.createImageData(this.width, this.height);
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
        if (x < 0 || x >= this.width || y < 0 || y >= this.height) continue;
        // setPixel32 replaces overlaps within a layer, including transparent particles.
        this.image.data.set([255, 255, 255, p.alpha], (y * this.width + x) * 4);
      }
      this.pixelContext.putImageData(this.image, 0, 0);
      this.context.globalAlpha = 0.5;
      this.context.drawImage(this.pixels, 0, 0);
    }
    this.context.globalAlpha = 1;
    this.revision = background?.revision ?? -1;
  }
}
