import paint from '../data/main-background.json';
import type { BackgroundParticles, MainBackground } from '../core/main-background';
import type { Vec } from '../core/types';
import { boxOrigin, viewGeometry, type ViewGeometry } from '../core/view-geometry';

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
  /** The gradient, painted once per layout and copied from. */
  private gradient = document.createElement('canvas');
  /** One bitmap per particle layer: its pixels as they were last drawn. */
  private layers: BackgroundLayer[] = [];
  /** The next `draw` paints the whole picture (a new layout), the others only what moved. */
  private whole = true;
  private revision = -1;
  private lagX = 0;
  private lagY = 0;
  private width = 0;
  private height = 0;
  private originX = Number.NaN;
  private originY = Number.NaN;
  constructor(view: ViewGeometry = viewGeometry()) {
    this.context = this.canvas.getContext('2d')!;
    this.layout(view);
    this.draw();
  }
  /** The size in stage pixels the picture covers now. */
  get size() {
    return { width: this.width, height: this.height };
  }
  /** Covers the visible area of a new view; the next `draw` paints it in full. */
  resize(view: ViewGeometry) {
    const { width, height } = view.visible,
      origin = boxOrigin(view);
    if (
      width === this.width &&
      height === this.height &&
      origin.x === this.originX &&
      origin.y === this.originY
    )
      return;
    this.layout(view);
    this.revision = -1;
    this.draw();
  }
  private layout(view: ViewGeometry) {
    this.width = Math.max(1, Math.ceil(view.visible.width));
    this.height = Math.max(1, Math.ceil(view.visible.height));
    this.whole = true;
    for (const canvas of [this.canvas, this.gradient]) {
      canvas.width = this.width;
      canvas.height = this.height;
    }
    this.layers = [];
    const ctx = this.gradient.getContext('2d')!,
      m = paint.fill.matrix,
      // The authored gradient is laid over the box; the canvas is as big as the visible area.
      origin = boxOrigin(view),
      left = origin.x,
      top = origin.y;
    this.originX = origin.x;
    this.originY = origin.y;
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
  }
  /** A layer's pixels as `Map(pixel index, alpha)`: a later particle replaces an earlier one. */
  private pixelsOf(layer: BackgroundParticles, lagX: number, lagY: number) {
    const pixels = new Map<number, number>();
    for (const p of layer.painted) {
      const share = particleParallax(p.z),
        x = Math.trunc(p.x + lagX * share),
        y = Math.trunc(p.y + lagY * share);
      if (x < 0 || x >= this.width || y < 0 || y >= this.height) continue;
      // setPixel32 replaces overlaps within a layer, including transparent particles.
      pixels.set(y * this.width + x, p.alpha);
    }
    return pixels;
  }
  /**
   * `lag` is the camera's smooth-motion lag; stopped particles ignore it and stay still.
   *
   * The first draw of a layout paints the whole picture. After that only the pixels that changed
   * are painted (a particle is one pixel, and a layer has about a hundred): each is set back to the
   * gradient, then the layers are drawn over it in order, as in the whole picture. The browser
   * blends a clipped draw by another path than a whole one, so a particle's pixel may come out one
   * level apart in one colour channel (measured: at most 1 of 255, on about a third of the particle
   * pixels); nothing else differs. Nothing moved, nothing drawn.
   */
  draw(background?: MainBackground, lag: Readonly<Vec> = STILL) {
    const { x: lagX, y: lagY } = background?.running ? lag : STILL;
    // A background that was not there at the last whole paint has no layers to update.
    if (this.layers.length !== (background?.layers.length ?? 0)) this.whole = true;
    if (
      !this.whole &&
      (!background ||
        (background.revision === this.revision && lagX === this.lagX && lagY === this.lagY))
    )
      return;
    this.lagX = lagX;
    this.lagY = lagY;
    const sources = background?.layers ?? [],
      next = sources.map((layer) => this.pixelsOf(layer, lagX, lagY)),
      ctx = this.context;
    if (this.whole) {
      this.whole = false;
      ctx.globalAlpha = 1;
      ctx.drawImage(this.gradient, 0, 0);
      this.layers = next.map((pixels) => {
        const canvas = document.createElement('canvas');
        canvas.width = this.width;
        canvas.height = this.height;
        const context = canvas.getContext('2d')!,
          image = context.createImageData(this.width, this.height);
        for (const [index, alpha] of pixels) image.data.set([255, 255, 255, alpha], index * 4);
        context.putImageData(image, 0, 0);
        ctx.globalAlpha = 0.5;
        ctx.drawImage(canvas, 0, 0);
        return { canvas, context, image, pixels };
      });
      ctx.globalAlpha = 1;
    } else {
      const changed = new Set<number>();
      next.forEach((pixels, i) => {
        const layer = this.layers[i];
        if (!layer) return;
        const place = (index: number, alpha: number) => {
          const x = index % this.width,
            y = Math.floor(index / this.width);
          layer.image.data.set([255, 255, 255, alpha], index * 4);
          layer.context.putImageData(layer.image, 0, 0, x, y, 1, 1);
          changed.add(index);
        };
        for (const index of layer.pixels.keys()) if (!pixels.has(index)) place(index, 0);
        for (const [index, alpha] of pixels)
          if (layer.pixels.get(index) !== alpha) place(index, alpha);
        layer.pixels = pixels;
      });
      if (changed.size > 0) {
        // The changed pixels are the clip, and the pictures are drawn whole through it: three
        // draws, however many particles moved.
        ctx.save();
        ctx.beginPath();
        for (const index of changed)
          ctx.rect(index % this.width, Math.floor(index / this.width), 1, 1);
        ctx.clip();
        ctx.globalAlpha = 1;
        ctx.drawImage(this.gradient, 0, 0);
        ctx.globalAlpha = 0.5;
        for (const layer of this.layers) ctx.drawImage(layer.canvas, 0, 0);
        ctx.restore();
      }
    }
    this.revision = background?.revision ?? -1;
  }
}

/** One particle layer's bitmap, and the pixels (index to alpha) it holds. */
interface BackgroundLayer {
  readonly canvas: HTMLCanvasElement;
  readonly context: CanvasRenderingContext2D;
  readonly image: ImageData;
  pixels: Map<number, number>;
}
