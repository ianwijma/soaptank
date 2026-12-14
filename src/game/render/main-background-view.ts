import paint from '../data/main-background.json';
import type { BackgroundParticles, MainBackground } from '../core/main-background';
import type { Look, Vec } from '../core/types';
import { boxOrigin, viewGeometry, type ViewGeometry } from '../core/view-geometry';
import { NO_FIELD_LIGHT } from '../core/world-light';
import { paintWater } from './water-background';

const STILL: Readonly<Vec> = { x: 0, y: 0 };
/**
 * The share of a camera move a particle at depth `z` makes in its step: 0.4 (`move`) over
 * 1 + z / 2 (`advance`) in `core/main-background.ts`. While the camera is drawn `lag` behind its
 * latest place, the particle is drawn this share of `lag` further along.
 */
export const particleParallax = (z: number) => 0.4 / (1 + z / 2);

/**
 * Canvas pixels per stage pixel the background is drawn at: one, as the picture always was, unless
 * that would be more than one canvas pixel per CSS pixel. A stage pixel is `drawSize` CSS pixels,
 * so at draw size 0.5 the canvas has half a pixel per stage pixel and is as big as the window in
 * CSS pixels, not four times that. Draw size 1 and above are one, whatever the device pixel ratio:
 * the background is a soft picture the browser scales, so it never needs more canvas pixels than
 * CSS pixels (a canvas of the window's CSS size is at most its device pixels on any screen at 1x
 * or more). A view without a draw size (the fixtures' 550x450) is one.
 */
export function backgroundScale(view: ViewGeometry): number {
  const drawSize = (view as { drawSize?: number }).drawSize;
  return drawSize !== undefined && drawSize > 0 ? Math.min(1, drawSize) : 1;
}

/** A particle's pixel: its place in the canvas, and the alpha it is drawn with. */
type Pixels = Map<number, number>;

/**
 * A gradient, followed by two particle layers at parent alpha 0.5, over the whole visible area of
 * `view`. The gradient runs over the simulation box's rectangle and holds its end colours beyond it,
 * exactly like the stylesheet's gradient behind the stage (`.stage-frame`, `.stage-background`), so
 * the two are one picture with no seam at the box's edge. Without a view it is the 550x450 picture
 * the editor-less fixtures and the renderer's own fallback background show.
 *
 * One canvas holds all of it (`backgroundScale` pixels per stage pixel; the stylesheet stretches it
 * to the window). A particle is one canvas pixel, painted straight onto the picture.
 */
export class MainBackgroundView {
  readonly canvas = document.createElement('canvas');
  private context: CanvasRenderingContext2D;
  /** The bare gradient picture, of the canvas's size: what a pixel looks like with no particle. */
  private bare = document.createElement('canvas');
  /** Each particle layer's pixels as they were last drawn. */
  private layers: Pixels[] = [];
  /** The next `draw` paints the whole picture (a new layout), the others only what moved. */
  private whole = true;
  private revision = -1;
  private lagX = 0;
  private lagY = 0;
  private width = 0;
  private height = 0;
  private scale = 1;
  private originX = Number.NaN;
  private originY = Number.NaN;
  private stageWidth = 0;
  private stageHeight = 0;
  /** `white at alpha a`, by alpha: a layer has a handful of distinct values. */
  private styles = new Map<number, string>();
  /** The look and the (quantised) light of the bare picture; classic ignores the light. */
  private look: Look = 'classic';
  private light = NO_FIELD_LIGHT;
  /** The view the picture was last laid out for. */
  private laidOut: ViewGeometry;
  constructor(view: ViewGeometry = viewGeometry()) {
    this.laidOut = view;
    // The gradient fills the whole canvas, so the picture is opaque: the browser need not blend it
    // with what is behind it, which matters for a layer that covers the window and changes often.
    // `willReadFrequently` keeps the canvas on the CPU: a particle is a one-pixel fill, hundreds a
    // frame, and a GPU canvas flushed every frame for them costs more in software GL (about 30%
    // of the GPU process's time on the menu, measured 2026-12-04) than the browser's upload of the
    // picture does.
    this.context = this.canvas.getContext('2d', { alpha: false, willReadFrequently: true })!;
    this.layout(view);
    this.draw();
  }
  /** The size in stage pixels the picture covers now. */
  get size() {
    return { width: this.stageWidth, height: this.stageHeight };
  }
  /** Canvas pixels per stage pixel now (`backgroundScale`). */
  get canvasScale() {
    return this.scale;
  }
  /** Covers the visible area of a new view; the next `draw` paints it in full. */
  resize(view: ViewGeometry) {
    const { width, height } = view.visible,
      origin = boxOrigin(view);
    if (
      Math.max(1, Math.ceil(width)) === this.stageWidth &&
      Math.max(1, Math.ceil(height)) === this.stageHeight &&
      origin.x === this.originX &&
      origin.y === this.originY &&
      backgroundScale(view) === this.scale
    )
      return;
    this.layout(view);
    this.revision = -1;
    this.draw();
  }
  private layout(view: ViewGeometry) {
    this.laidOut = view;
    this.stageWidth = Math.max(1, Math.ceil(view.visible.width));
    this.stageHeight = Math.max(1, Math.ceil(view.visible.height));
    this.scale = backgroundScale(view);
    this.width = Math.max(1, Math.ceil(this.stageWidth * this.scale));
    this.height = Math.max(1, Math.ceil(this.stageHeight * this.scale));
    this.whole = true;
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    this.layers = [];
    const ctx = this.context,
      m = paint.fill.matrix,
      k = this.scale,
      // The authored gradient is laid over the box; the canvas is as big as the visible area.
      origin = boxOrigin(view),
      left = origin.x,
      top = origin.y;
    this.originX = origin.x;
    this.originY = origin.y;
    const gradient = ctx.createLinearGradient(
      (left - 819.2 * m.a + m.tx / 20) * k,
      (top - 819.2 * m.b + m.ty / 20) * k,
      (left + 819.2 * m.a + m.tx / 20) * k,
      (top + 819.2 * m.b + m.ty / 20) * k,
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
    this.bare.width = this.width;
    this.bare.height = this.height;
    // `willReadFrequently` here too: it is read by a 1x1 copy per changed pixel, which must not
    // read back from the GPU.
    const bare = this.bare.getContext('2d', { alpha: false, willReadFrequently: true })!;
    if (this.look === 'new') {
      // The new look's water is even per screen, not tied to the box: drawn from the canvas's
      // top-left in stage pixels.
      bare.save();
      bare.scale(k, k);
      paintWater(bare, this.stageWidth, this.stageHeight, this.light);
      bare.restore();
      return;
    }
    bare.fillStyle = gradient;
    bare.fillRect(0, 0, this.width, this.height);
  }
  /**
   * The look and the world light the picture is drawn at (`backgroundLightOf`). A new look or a new
   * light (to 0.01) lays the bare picture out again; the next `draw` paints it whole. Returns
   * whether anything changed.
   */
  setLook(look: Look, light: number): boolean {
    const quantised = Math.round(light * 100) / 100;
    // The classic picture has no light: a change of light alone leaves it as it is.
    const same = look === this.look && (look === 'classic' || quantised === this.light);
    this.look = look;
    this.light = quantised;
    if (same) return false;
    this.layout(this.laidOut);
    this.revision = -1;
    return true;
  }
  /** A layer's pixels as `Map(pixel index, alpha)`: a later particle replaces an earlier one. */
  private pixelsOf(layer: BackgroundParticles, lagX: number, lagY: number): Pixels {
    const pixels: Pixels = new Map(),
      k = this.scale;
    for (const p of layer.painted) {
      const share = particleParallax(p.z),
        x = Math.trunc((p.x + lagX * share) * k),
        y = Math.trunc((p.y + lagY * share) * k);
      if (x < 0 || x >= this.width || y < 0 || y >= this.height) continue;
      // A later particle replaces overlaps within a layer, including transparent particles.
      pixels.set(y * this.width + x, p.alpha);
    }
    return pixels;
  }
  private style(alpha: number) {
    let style = this.styles.get(alpha);
    if (style === undefined) {
      style = `rgb(255 255 255 / ${alpha / 255})`;
      this.styles.set(alpha, style);
    }
    return style;
  }
  /** Paints a layer's pixels (all of them, or only those in `only`) at its parent alpha 0.5. */
  private paintLayer(pixels: Pixels, only?: ReadonlySet<number>) {
    const ctx = this.context;
    ctx.globalAlpha = 0.5;
    for (const [index, alpha] of pixels) {
      if (alpha === 0 || (only && !only.has(index))) continue;
      ctx.fillStyle = this.style(alpha);
      ctx.fillRect(index % this.width, Math.floor(index / this.width), 1, 1);
    }
    ctx.globalAlpha = 1;
  }
  /**
   * `lag` is the camera's smooth-motion lag; stopped particles ignore it and stay still.
   *
   * The first draw of a layout paints the whole picture. After that only the pixels that changed
   * are painted (a particle is one pixel, and a layer has about a hundred): they are the clip, the
   * gradient is filled through it, and the layers' pixels in it are painted over, in order, as in
   * the whole picture. Nothing moved, nothing drawn.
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
      ctx.drawImage(this.bare, 0, 0);
      for (const pixels of next) this.paintLayer(pixels);
      this.layers = next;
    } else {
      const changed = new Set<number>();
      next.forEach((pixels, i) => {
        const before = this.layers[i];
        for (const index of before.keys()) if (!pixels.has(index)) changed.add(index);
        for (const [index, alpha] of pixels) if (before.get(index) !== alpha) changed.add(index);
      });
      this.layers = next;
      if (changed.size > 0) {
        // Each changed pixel gets the bare gradient back, copied from the picture of it kept
        // (`bare`), and the particles in the changed pixels are painted over, whatever else
        // moved. A copy restores the very channels the whole picture has; a gradient filled
        // through a clip or into a small rectangle rounds them another way, and a clip would fill
        // the whole canvas.
        ctx.globalAlpha = 1;
        for (const index of changed) {
          const x = index % this.width,
            y = Math.floor(index / this.width);
          ctx.drawImage(this.bare, x, y, 1, 1, x, y, 1, 1);
        }
        for (const pixels of next) this.paintLayer(pixels, changed);
      }
    }
    this.revision = background?.revision ?? -1;
  }
}
