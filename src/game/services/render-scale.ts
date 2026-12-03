import type { RenderScale } from '../render/sharpness';

type Listener = (scale: RenderScale) => void;

/**
 * Publishes how big the stage is shown: the CSS scale of the stage (reported by whoever lays it
 * out) and the device pixel ratio (watched here, so a window moved to another screen or a browser
 * zoom change is noticed). It decides nothing about sharpness; `render/sharpness.ts` does.
 */
export class RenderScaleSource {
  private scale: RenderScale = { cssScale: 1, devicePixelRatio: 1 };
  private listeners = new Set<Listener>();
  private query: MediaQueryList | null = null;
  private started = false;
  private readonly onResize = () => this.readRatio();
  private readonly onQueryChange = () => {
    this.readRatio();
    this.arm();
  };

  get current(): RenderScale {
    return this.scale;
  }

  /** Starts watching the device pixel ratio. Browser only. */
  start() {
    if (this.started) return;
    this.started = true;
    window.addEventListener('resize', this.onResize);
    this.readRatio();
    this.arm();
  }

  /** The stage's CSS pixels per stage pixel, as laid out by the page. */
  setCssScale(cssScale: number) {
    if (!(cssScale > 0) || cssScale === this.scale.cssScale) return;
    this.publish({ ...this.scale, cssScale });
  }

  subscribe(listener: Listener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose() {
    this.started = false;
    window.removeEventListener('resize', this.onResize);
    this.query?.removeEventListener('change', this.onQueryChange);
    this.query = null;
  }

  private readRatio() {
    const devicePixelRatio = window.devicePixelRatio || 1;
    if (devicePixelRatio !== this.scale.devicePixelRatio)
      this.publish({ ...this.scale, devicePixelRatio });
  }

  /** The query matches only the current ratio, so it fires once when the ratio changes. */
  private arm() {
    this.query?.removeEventListener('change', this.onQueryChange);
    this.query = window.matchMedia(`(resolution: ${this.scale.devicePixelRatio}dppx)`);
    this.query.addEventListener('change', this.onQueryChange, { once: true });
  }

  private publish(scale: RenderScale) {
    this.scale = scale;
    for (const listener of [...this.listeners]) listener(scale);
  }
}
