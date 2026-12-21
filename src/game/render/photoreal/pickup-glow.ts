// The XP glow layer of the photoreal look (decision 231): the growth bubbles flying to the player
// are hard to follow, so each pickup that moves gets a soft additive glow and a short streak behind
// it. Two pooled sprites per moving pickup, two shared generated textures, one additive batch; no
// allocation per frame. The pickups are read, never changed. The renderer adds `layer` to its
// pickup art once (only with the photoreal look attached) and, while the new look draws pickups,
// calls `begin`, `add` per drawn pickup, `end`.

import { Container, Sprite, Texture } from 'pixi.js';
import { GLOW_MIN, PickupHistory, trailOf } from './pickup-trail';

/** The glow's radius: this many times the pickup's drawn radius, but at least this many screen px. */
const GLOW_REACH = 3.5;
const GLOW_MIN_RADIUS = 9;
/** The green body under the glow (normal blend), the bright core of the orb and the trail's body. */
const HALO_TINT = 0x12b45a;
const CORE_TINT = 0xc8ff7a;
const HALO_REACH = 4.5;
const HALO_MIN_RADIUS = 16;
const HALO_ALPHA = 0.9;
const CORE_REACH = 2.2;
const CORE_MIN_RADIUS = 8;
const UNDER_ALPHA = 0.8;
/** The trail is as wide as the drop (at least this many screen px) and tapers to the tail. */
const TRAIL_MIN_WIDTH = 3;
/** With reduced motion the trail is this much shorter (the glow stays). */
const REDUCED_TRAIL = 0.4;

export function gradientTexture(
  width: number,
  height: number,
  paint: (g: CanvasRenderingContext2D) => void,
) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d');
  if (!g) return Texture.WHITE;
  paint(g);
  return Texture.from(canvas);
}

export class PickupGlow {
  /** Goes into the renderer's pickup art, below the drop sprites. */
  readonly layer = new Container();
  private glowTexture: Texture | null = null;
  private streakTexture: Texture | null = null;
  private readonly glows: Sprite[] = [];
  private readonly streaks: Sprite[] = [];
  private readonly halos: Sprite[] = [];
  private readonly unders: Sprite[] = [];
  private readonly cores: Sprite[] = [];
  private used = 0;
  private reduced = false;
  private readonly histories = new WeakMap<object, PickupHistory>();

  constructor() {
    this.layer.eventMode = 'none';
  }

  setReduced(reduced: boolean) {
    this.reduced = reduced;
  }

  /** One soft round glow (radial gradient, white to clear) and one streak (head bright, tail clear). */
  private textures() {
    this.glowTexture ??= gradientTexture(32, 32, (g) => {
      const fill = g.createRadialGradient(16, 16, 0, 16, 16, 16);
      fill.addColorStop(0, 'rgba(255,255,255,1)');
      fill.addColorStop(0.3, 'rgba(255,255,255,0.6)');
      fill.addColorStop(0.65, 'rgba(255,255,255,0.18)');
      fill.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = fill;
      g.fillRect(0, 0, 32, 32);
    });
    this.streakTexture ??= gradientTexture(64, 16, (g) => {
      // A taper: a point at the tail (left), the full height at the head (right); clear at the
      // tail, bright at the head.
      const along = g.createLinearGradient(0, 0, 64, 0);
      along.addColorStop(0, 'rgba(255,255,255,0)');
      along.addColorStop(0.6, 'rgba(255,255,255,0.55)');
      along.addColorStop(1, 'rgba(255,255,255,1)');
      g.fillStyle = along;
      g.beginPath();
      g.moveTo(0, 8);
      g.lineTo(64, 0);
      g.lineTo(64, 16);
      g.closePath();
      g.fill();
    });
    return { glow: this.glowTexture, streak: this.streakTexture };
  }

  begin() {
    this.used = 0;
  }

  /**
   * One drawn pickup. (fx, fy) is where it is in field units (for the motion), (x, y) where it is
   * drawn, `scale` the field's draw scale, `radius` its drawn radius in px.
   */
  add(
    pickup: object,
    fx: number,
    fy: number,
    x: number,
    y: number,
    scale: number,
    radius: number,
    alpha: number,
  ) {
    let history = this.histories.get(pickup);
    if (!history) this.histories.set(pickup, (history = new PickupHistory()));
    history.push(fx, fy);
    if (history.step <= GLOW_MIN) return;
    const { glow, streak } = this.textures();
    const index = this.used++;
    let g = this.glows[index];
    let s = this.streaks[index];
    let h = this.halos[index];
    let u = this.unders[index];
    let c = this.cores[index];
    if (!g || !s || !h || !u || !c) {
      // Polish 2: the additive white glow vanishes on light sand and the orb is tiny, so a green
      // body (normal blend: reads on light and dark water) lies under the white light, and a small
      // bright core sits on top, so the orb can be followed everywhere.
      h = new Sprite(glow);
      h.anchor.set(0.5);
      h.tint = HALO_TINT;
      u = new Sprite(streak);
      u.anchor.set(1, 0.5);
      u.tint = HALO_TINT;
      g = new Sprite(glow);
      g.anchor.set(0.5);
      g.blendMode = 'add';
      g.tint = 0xeafcff;
      s = new Sprite(streak);
      s.anchor.set(1, 0.5);
      s.blendMode = 'add';
      s.tint = 0xfff1c9;
      c = new Sprite(glow);
      c.anchor.set(0.5);
      c.tint = CORE_TINT;
      this.glows[index] = g;
      this.streaks[index] = s;
      this.halos[index] = h;
      this.unders[index] = u;
      this.cores[index] = c;
      this.layer.addChild(h, u, s, g, c);
    }
    g.visible = h.visible = c.visible = true;
    g.position.set(x, y);
    g.width = g.height = Math.max(radius * GLOW_REACH, GLOW_MIN_RADIUS) * 2;
    g.alpha = 0.9 * alpha;
    h.position.set(x, y);
    h.width = h.height = Math.max(radius * HALO_REACH, HALO_MIN_RADIUS) * 2;
    h.alpha = HALO_ALPHA * alpha;
    c.position.set(x, y);
    c.width = c.height = Math.max(radius * CORE_REACH, CORE_MIN_RADIUS) * 2;
    c.alpha = alpha;
    const trail = trailOf(history, this.reduced ? REDUCED_TRAIL : 1);
    s.visible = u.visible = !!trail;
    if (trail) {
      s.position.set(x, y);
      s.rotation = trail.angle;
      s.width = trail.length * scale;
      s.height = Math.max(radius * 2, TRAIL_MIN_WIDTH);
      s.alpha = 0.9 * alpha;
      u.position.set(x, y);
      u.rotation = trail.angle;
      u.width = trail.length * scale;
      u.height = Math.max(radius * 4, TRAIL_MIN_WIDTH * 3.2);
      u.alpha = UNDER_ALPHA * alpha;
    }
  }

  end() {
    for (let i = this.used; i < this.glows.length; i++) {
      this.glows[i]!.visible = false;
      this.streaks[i]!.visible = false;
      this.halos[i]!.visible = false;
      this.unders[i]!.visible = false;
      this.cores[i]!.visible = false;
    }
  }

  destroy() {
    this.layer.destroy({ children: true });
    this.glowTexture?.destroy(true);
    this.streakTexture?.destroy(true);
    this.glowTexture = this.streakTexture = null;
  }
}
