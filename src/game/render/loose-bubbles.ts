import type { FoamSeat, homeLayout } from './menu-foam';

/**
 * The loose bubbles that drift over home (decision 293), and the droplets of all that bursts there.
 * This moves them; `photoreal/loose-bubbles-view.ts` draws them. CSS pixels of the window.
 */
export interface LooseBubble {
  x: number;
  y: number;
  r: number;
  /** The size it grows to. */
  full: number;
  vx: number;
  vy: number;
  /** Its own place in the slow drift. */
  beat: number;
}
export interface Droplet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  age: number;
}
export interface BurstRing {
  x: number;
  y: number;
  r: number;
  age: number;
}
/** Something they drift round: a box with round corners, or a disc (no half sizes). */
export interface Obstacle {
  x: number;
  y: number;
  halfWidth: number;
  halfHeight: number;
  pad: number;
}

/** Seconds a droplet and a ring last. */
export const DROPLET_SECONDS = 0.7,
  RING_SECONDS = 0.28;
/** How many drift about, in a narrow window and in a wide one. */
const FEW = 7,
  MANY = 13,
  NARROW = 760;
/** The most droplets at once: a fast player bursts a lot. */
const MOST_DROPLETS = 160;

const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));

/** The size of what stands in three of the window's corners: account, version and terms, feedback. */
const CORNERS = [
  { right: false, bottom: false, width: 130, height: 46 },
  { right: true, bottom: false, width: 133, height: 72 },
  { right: false, bottom: true, width: 120, height: 46 },
];

/** What there is to read or press on home: the name, the lump of foam and the window's corners. */
export function homeObstacles(
  width: number,
  height: number,
  place: ReturnType<typeof homeLayout>,
  seats: readonly FoamSeat[],
): Obstacle[] {
  return [
    ...CORNERS.map((corner) => ({
      x: corner.right ? width - corner.width / 2 : corner.width / 2,
      y: corner.bottom ? height - corner.height / 2 : corner.height / 2,
      halfWidth: corner.width / 2,
      halfHeight: corner.height / 2,
      pad: 4,
    })),
    {
      x: place.x,
      y: place.title.y,
      halfWidth: place.title.width / 2,
      halfHeight: place.title.width * 0.1,
      pad: 12,
    },
    ...seats.map(({ x, y, r }) => ({
      x: place.x + x * place.scale,
      y: place.y + y * place.scale,
      halfWidth: 0,
      halfHeight: 0,
      pad: r * place.scale + 8,
    })),
  ];
}

export class LooseBubbles {
  readonly loose: LooseBubble[] = [];
  readonly droplets: Droplet[] = [];
  readonly rings: BurstRing[] = [];
  obstacles: Obstacle[] = [];
  private width = 0;
  private height = 0;
  /** Seconds until the next one is blown, while there are too few. */
  private wait = 0;

  constructor(private readonly random: () => number = Math.random) {}

  /** None before there is a `layout`: it then only has the droplets and rings of what bursts. */
  private get wanted() {
    if (!this.width) return 0;
    return this.width < NARROW ? FEW : MANY;
  }
  /** A new window or new obstacles: a new window is filled at once. */
  layout(width: number, height: number, obstacles: Obstacle[]) {
    this.obstacles = obstacles;
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.loose.length = 0;
    for (let i = 0; i < this.wanted; i++) this.blow(1);
  }
  /** How far a disc sits in an obstacle, and which way is out; null when it is free. */
  private inTheWay(x: number, y: number, r: number) {
    for (const one of this.obstacles) {
      const nx = clamp(x, one.x - one.halfWidth, one.x + one.halfWidth),
        ny = clamp(y, one.y - one.halfHeight, one.y + one.halfHeight),
        deep = r + one.pad - Math.hypot(x - nx, y - ny);
      if (deep <= 0) continue;
      const inside = x === nx && y === ny,
        dx = inside ? x - one.x : x - nx,
        dy = inside ? y - one.y : y - ny,
        d = Math.hypot(dx, dy) || 1;
      return { deep, x: dx / d, y: dy / d };
    }
    return null;
  }
  /** One more, where nothing is in its way; `grown` 0 to 1. */
  private blow(grown: number) {
    const { random } = this;
    for (let tries = 0; tries < 14; tries++) {
      const full = 13 + random() ** 2 * 34,
        x = random() * this.width,
        y = random() * this.height;
      if (this.inTheWay(x, y, full)) continue;
      this.loose.push({
        x,
        y,
        r: Math.max(1, full * grown),
        full,
        vx: (random() - 0.5) * 9,
        vy: (random() - 0.5) * 9 - 3,
        beat: random() * 9,
      });
      return;
    }
  }
  /**
   * `pointer` pushes what is near it a little away (null: none). `calm`: they lie still, and one that
   * burst is simply there again after a while. Answers whether anything moved.
   */
  step(
    seconds: number,
    now: number,
    pointer: { x: number; y: number } | null,
    calm: boolean,
  ): boolean {
    const s = clamp(seconds, 0, 0.05);
    let moved = this.droplets.length > 0 || this.rings.length > 0;
    if (this.loose.length < this.wanted) {
      this.wait -= s;
      if (this.wait <= 0) {
        this.wait = 0.5 + this.random();
        this.blow(calm ? 1 : 0);
        moved = true;
      }
    }
    if (calm) {
      // Nothing drifts out of the way or grows here: it is full-grown, or makes room at once.
      for (let i = this.loose.length - 1; i >= 0; i--) {
        const one = this.loose[i]!;
        if (this.inTheWay(one.x, one.y, one.full)) this.loose.splice(i, 1);
        else if (one.r < one.full) one.r = one.full;
        else continue;
        moved = true;
      }
    } else
      for (let i = this.loose.length - 1; i >= 0; i--) {
        const one = this.loose[i]!;
        moved = true;
        // Seen from above, a rising bubble grows.
        one.r = Math.min(one.full, one.r + s * (3 + one.full * 0.25));
        one.x += (one.vx + Math.sin(now * 0.8 + one.beat) * 7) * s;
        one.y += (one.vy + Math.cos(now * 0.9 + one.beat) * 7) * s;
        if (pointer) {
          const dx = one.x - pointer.x,
            dy = one.y - pointer.y,
            d = Math.hypot(dx, dy) || 1;
          if (d < one.r + 60) {
            one.vx += (dx / d) * 26 * s;
            one.vy += (dy / d) * 26 * s;
          }
        }
        const stuck = this.inTheWay(one.x, one.y, one.r);
        if (stuck) {
          const push = Math.min(stuck.deep, 60) * 3.2 * s;
          one.x += stuck.x * push;
          one.y += stuck.y * push;
          one.vx = one.vx * 0.96 + stuck.x * 0.5;
          one.vy = one.vy * 0.96 + stuck.y * 0.5;
        }
        const out = one.full + 20;
        if (one.x < -out || one.x > this.width + out || one.y < -out || one.y > this.height + out)
          this.loose.splice(i, 1);
      }
    for (let i = this.rings.length - 1; i >= 0; i--)
      if ((this.rings[i]!.age += s) >= RING_SECONDS) this.rings.splice(i, 1);
    for (let i = this.droplets.length - 1; i >= 0; i--) {
      const one = this.droplets[i]!;
      one.age += s;
      if (one.age >= DROPLET_SECONDS) {
        this.droplets.splice(i, 1);
        continue;
      }
      one.x += one.vx * s;
      one.y += one.vy * s;
      one.vx *= Math.exp(-4 * s);
      one.vy *= Math.exp(-4 * s);
    }
    return moved;
  }
  /** The droplets and the ring of something that burst. */
  burst({ x, y, r }: { x: number; y: number; r: number }) {
    this.rings.push({ x, y, r, age: 0 });
    const count = Math.round(clamp(r / 3, 5, 26)),
      { random } = this;
    for (let i = 0; i < count && this.droplets.length < MOST_DROPLETS; i++) {
      const turn = (i / count) * Math.PI * 2 + random() * 0.4,
        speed = 60 + random() * 150 + r;
      this.droplets.push({
        x: x + Math.cos(turn) * r,
        y: y + Math.sin(turn) * r,
        vx: Math.cos(turn) * speed,
        vy: Math.sin(turn) * speed,
        r: 1.5 + random() * clamp(r / 14, 1.5, 5),
        age: 0,
      });
    }
  }
  /** The loose bubble at a place, a little easier to hit than it is large. */
  at(x: number, y: number) {
    return this.loose.find((one) => Math.hypot(one.x - x, one.y - y) < one.r + 6);
  }
  take(bubble: LooseBubble) {
    const i = this.loose.indexOf(bubble);
    if (i >= 0) this.loose.splice(i, 1);
    this.wait = 1.5 + this.random();
  }
}
