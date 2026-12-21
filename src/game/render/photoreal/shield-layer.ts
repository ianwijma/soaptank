// The photoreal shield (docs/photoreal-test-spec.md, decision 232): each shield circle drawn as a
// soap-film dome (a thin iridescent rim, a faint film body, a highlight) at the same centre and
// radius as today's flat circle, and where a shot hit it a ripple that spreads over the film, a
// short sheen at the point and a few droplets. The numbers are in `shield-state.ts`; this file only
// draws them, with one `Graphics` cleared and redrawn each frame (a few shields at most).
// Render only: nothing here reads or writes the rules.

import { Container, Graphics } from 'pixi.js';
import type { FilmMatrix, FilmTank, ShieldCircle, TankShieldHook } from '../tank-film-hook';
import type { FxRecord } from '../../core/types';
import {
  circleOfHit,
  droplets,
  flashAlpha,
  rimSpread,
  rippleAlpha,
  rippleHalfArc,
  rippleRadius,
  ShieldHits,
  type CentreOf,
  type Droplet,
  type ShieldHit,
} from './shield-state';

/** Segments the iridescent rim is drawn in. */
const RIM_SEGMENTS = 24;
const TAU = Math.PI * 2;
/** The light comes from the upper left, fixed in the world: the highlight does not turn with the tank. */
const LIGHT_ANGLE = -2.4;

/** A hue (0 to 1) as 0xRRGGBB, at a pale film's saturation. */
export function filmColour(hue: number, saturation = 0.38): number {
  const h = (((hue % 1) + 1) % 1) * 6,
    i = Math.floor(h),
    f = h - i,
    p = 1 - saturation,
    q = 1 - saturation * f,
    t = 1 - saturation * (1 - f),
    [r, g, b] = [
      [1, t, p],
      [q, 1, p],
      [p, 1, t],
      [p, q, 1],
      [t, p, 1],
      [1, p, q],
    ][i % 6]!;
  return (Math.round(r! * 255) << 16) | (Math.round(g! * 255) << 8) | Math.round(b! * 255);
}

/** The scale a layer matrix gives lengths (the field's zoom; the tank's turn does not change it). */
export function matrixScale(m: FilmMatrix): number {
  return Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
}

export class ShieldLayer implements TankShieldHook {
  readonly root = new Container();
  readonly hits = new ShieldHits();
  private readonly g = new Graphics();
  private readonly scratch: Droplet[] = [];
  private reduced = false;
  private destroyed = false;

  /** `ready` says whether the photoreal look is in (the film is active): only then today's circle goes. */
  constructor(private readonly ready: () => boolean = () => true) {
    this.root.addChild(this.g);
  }

  get active() {
    return !this.destroyed && this.ready();
  }

  /** Reduced motion (decision 150): no ripple spreading and no droplets; the sheen stays. */
  setReduced(reduced: boolean) {
    this.reduced = reduced;
  }

  /** The records of one drain of the sim's FX: the `shield-hit` ones start a reaction. */
  noteFx(records: readonly FxRecord[], centreOf: CentreOf) {
    this.hits.note(records, centreOf);
  }

  beginFrame() {
    this.g.clear();
  }

  endFrame() {
    // One drawn frame has passed (the hits are drawn at age 0 first).
    this.hits.tick();
  }

  draw(tank: FilmTank, circles: readonly ShieldCircle[], matrix: FilmMatrix) {
    const k = matrixScale(matrix),
      radii = circles.map((c) => c.radius),
      hits = this.hits.of(tank.uid);
    for (let c = 0; c < circles.length; c++) {
      const circle = circles[c]!,
        r = circle.radius * k;
      this.dome(matrix.tx, matrix.ty, r, circle.alpha);
      for (const hit of hits)
        if (circleOfHit(hit, radii) === c)
          this.reaction(matrix.tx, matrix.ty, r, k, hit, circle.alpha);
    }
  }

  private dome(x: number, y: number, r: number, alpha: number) {
    const g = this.g;
    // The film body: faint, a little denser toward the rim.
    g.circle(x, y, r).fill({ color: 0xaaddff, alpha: 0.07 * alpha });
    g.circle(x, y, r * 0.92).stroke({ color: 0xcceeff, alpha: 0.08 * alpha, width: r * 0.14 });
    // The rim: a thin ring whose colour runs round it, as a soap film's does. A soft blue ring
    // under it keeps it readable on bright sand.
    g.circle(x, y, r).stroke({ color: 0x6fb4d8, alpha: 0.35 * alpha, width: 3 });
    for (let i = 0; i < RIM_SEGMENTS; i++) {
      const a0 = (i / RIM_SEGMENTS) * TAU,
        a1 = ((i + 1.08) / RIM_SEGMENTS) * TAU;
      g.moveTo(x + Math.cos(a0) * r, y + Math.sin(a0) * r)
        .arc(x, y, r, a0, a1)
        .stroke({
          color: filmColour(0.5 + (i / RIM_SEGMENTS) * 1.5, 0.3),
          alpha: 0.8 * alpha,
          width: 1.8,
        });
    }
    // The highlight: a bright arc inside the rim on the lit side, a faint one opposite.
    const hr = r * 0.9;
    g.moveTo(x + Math.cos(LIGHT_ANGLE - 0.45) * hr, y + Math.sin(LIGHT_ANGLE - 0.45) * hr)
      .arc(x, y, hr, LIGHT_ANGLE - 0.45, LIGHT_ANGLE + 0.45)
      .stroke({ color: 0xffffff, alpha: 0.55 * alpha, width: 2.4, cap: 'round' });
    const back = LIGHT_ANGLE + Math.PI;
    g.moveTo(x + Math.cos(back - 0.22) * hr, y + Math.sin(back - 0.22) * hr)
      .arc(x, y, hr, back - 0.22, back + 0.22)
      .stroke({ color: 0xddf4ff, alpha: 0.22 * alpha, width: 1.6, cap: 'round' });
  }

  /** One hit's ripple, sheen and droplets on the dome with centre (x, y) and radius r (px). */
  private reaction(x: number, y: number, r: number, k: number, hit: ShieldHit, alpha: number) {
    const g = this.g,
      px = x + Math.cos(hit.angle) * r,
      py = y + Math.sin(hit.angle) * r;
    // The sheen at the point: a soft glow with a white heart.
    const flash = flashAlpha(hit.age);
    if (flash > 0) {
      g.circle(px, py, 11 * k).fill({ color: 0xbfe8ff, alpha: 0.28 * flash * alpha });
      g.circle(px, py, 6 * k).fill({ color: 0xe8f8ff, alpha: 0.5 * flash * alpha });
      g.circle(px, py, 2.6 * k).fill({ color: 0xffffff, alpha: 0.95 * flash * alpha });
    }
    if (this.reduced) return;
    // The ripple: a ring round the hit point, the part of it that is on the dome, and the rim
    // brightened where the wave has reached.
    const ring = rippleAlpha(hit.age) * alpha,
      rho = rippleRadius(r, hit.age),
      half = rippleHalfArc(r, rho);
    if (ring > 0.01 && half > 0) {
      const toward = hit.angle + Math.PI;
      g.moveTo(px + Math.cos(toward - half) * rho, py + Math.sin(toward - half) * rho)
        .arc(px, py, rho, toward - half, toward + half)
        .stroke({ color: 0xf2faff, alpha: 0.8 * ring, width: 2 });
      const spread = rimSpread(hit.age);
      for (const side of [-1, 1]) {
        const from = hit.angle + side * spread,
          to = hit.angle + side * Math.max(0, spread - 0.5);
        g.moveTo(x + Math.cos(from) * r, y + Math.sin(from) * r)
          .arc(x, y, r, from, to, side > 0)
          .stroke({ color: 0xffffff, alpha: 0.6 * ring, width: 3, cap: 'round' });
      }
    }
    // The droplets, flying outward from the point.
    for (const d of droplets(hit, this.scratch)) {
      const dx = px + Math.cos(d.dir) * d.distance * k,
        dy = py + Math.sin(d.dir) * d.distance * k;
      g.circle(dx, dy, d.radius * 1.3 * k)
        .fill({ color: 0xd9f1ff, alpha: 0.6 * d.alpha * alpha })
        .stroke({ color: 0xffffff, alpha: 0.9 * d.alpha * alpha, width: 0.8 });
    }
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.root.destroy({ children: true });
  }
}
