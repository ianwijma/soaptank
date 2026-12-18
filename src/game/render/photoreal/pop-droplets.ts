// The things a popped film bubble throws (docs/photoreal-test-spec.md, package 6, decision 199):
// droplets from the tear edge, a few tiny bubbles that drift up and out, and the loose gun of a
// seeker carrier. Pure numbers in the film layer's pixels and 60 Hz frame units (like `wobble.ts`),
// no Pixi and no DOM; `pop-layer.ts` draws them. Render only: nothing here reads or writes the rules.

import type { GunRings } from '../tank-film-hook';

/** Slots of droplets and tiny bubbles together (a ring: the oldest are overwritten). */
export const MAX_FX = 768;
/** The most loose guns at once. */
export const MAX_LOOSE = 8;
/** Efficiency cap (spec section 3): tiny bubbles of one pop. */
export const TINY_PER_POP_CAP = 12;
/** How long a loose gun lasts, in 60 Hz frames (1.25 s): gone before it can pass for a live weapon. */
export const LOOSE_FRAMES = 75;
/** The kick a loose gun gets at the pop: its speed (px per frame) and its first turn (rad per frame). */
export const LOOSE_KICK = 1.6;
export const LOOSE_SPIN = 0.1;
/** Milliseconds per frame unit. */
const FRAME_MS = 1000 / 60;
/** The droplets' drag per frame: they keep their speed a while, then slow. */
export const DROP_DRAG = 0.94;
export const TINY_DRAG = 0.975;
/** Tiny bubbles rise a little (negative y is up). */
const TINY_RISE = 0.004;

export const KIND_DROPLET = 0;
export const KIND_TINY = 1;

/** A small seeded random stream: the same seed gives the same pop. */
export function rng(seed: number): () => number {
  let s = (Math.floor(seed * 4294967296) ^ 0x9e3779b9) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth01 = (x: number) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

/** How many droplets a bubble of radius `r` px throws: 30 to 64 by size (decision 199: it must read in play). */
export function dropletCount(r: number): number {
  return Math.round(30 + 34 * smooth01((r - 8) / 42));
}

/** How many tiny bubbles a pop makes: a few, never above the cap of 12. */
export function tinyCount(r: number): number {
  return Math.min(TINY_PER_POP_CAP, 3 + Math.floor(Math.max(0, r) / 7));
}

/** What a pop gives the fx. `x`, `y`, `r` are in layer px; `vx`, `vy` the tank's px per frame. */
export interface PopSpawn {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  /** Where the tear opens, in the layer's frame (radians). */
  angle: number;
  /** 0 player, 1 enemy. */
  tint: number;
  seed: number;
  /** 'efficient': fewer droplets, no breaking up, a short fade. */
  mode: 'full' | 'efficient';
  /** Milliseconds from the pop's start to the first droplet (the film's stretch). */
  startMs: number;
  /** Milliseconds the tear takes to cross the bubble. */
  tearMs: number;
}

/** A gun that fell loose from a popped bubble (seeker carrier). */
export interface LooseGun {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** The part's heading in the layer, radians (its angle and the tank's turn); the barrel's offset is added on drawing. */
  heading: number;
  spin: number;
  /** The part's radius in layer px. */
  r: number;
  /** The part's design scale times the layer scale: the gun is drawn as on the tank (decision 228); `r` when unset. */
  gunK?: number;
  type: number;
  /** 0 player, 1 enemy. */
  side: number;
  age: number;
  rings: GunRings | undefined;
}

export class PopFx {
  readonly x = new Float32Array(MAX_FX);
  readonly y = new Float32Array(MAX_FX);
  readonly vx = new Float32Array(MAX_FX);
  readonly vy = new Float32Array(MAX_FX);
  /** The velocity a waiting particle moves with (the tank's). */
  readonly cx = new Float32Array(MAX_FX);
  readonly cy = new Float32Array(MAX_FX);
  readonly r = new Float32Array(MAX_FX);
  readonly age = new Float32Array(MAX_FX);
  /** Frames to live; 0 or less: the slot is free. */
  readonly life = new Float32Array(MAX_FX);
  /** Frames still to wait before the particle appears. */
  readonly wait = new Float32Array(MAX_FX);
  readonly seed = new Float32Array(MAX_FX);
  readonly tint = new Uint8Array(MAX_FX);
  readonly kind = new Uint8Array(MAX_FX);
  readonly splits = new Uint8Array(MAX_FX);
  readonly loose: LooseGun[] = [];
  private head = 0;
  /** Droplets and tiny bubbles spawned so far (for tests). */
  spawned = 0;

  private slot(): number {
    const i = this.head;
    this.head = (this.head + 1) % MAX_FX;
    return i;
  }

  /** How many particles are alive (waiting ones too). */
  get alive(): number {
    let n = 0;
    for (let i = 0; i < MAX_FX; i++) if (this.life[i]! > 0) n++;
    return n;
  }

  /** Alpha of particle `i` now (0..1): in at once, out over the last share of its life. */
  alphaOf(i: number): number {
    const left = this.life[i]! - this.age[i]!;
    return Math.max(
      0,
      Math.min(1, left / (this.life[i]! * (this.kind[i] === KIND_TINY ? 0.4 : 0.45))),
    );
  }

  spawnPop(s: PopSpawn): { droplets: number; tiny: number } {
    const rand = rng(s.seed),
      efficient = s.mode === 'efficient',
      sizeK = 0.7 + (0.6 * Math.min(s.r, 50)) / 50;
    let droplets = dropletCount(s.r);
    if (efficient) droplets = Math.ceil(droplets / 2);
    for (let k = 0; k < droplets; k++) {
      const a = rand() * Math.PI * 2,
        away = Math.abs(((a - s.angle + Math.PI * 3) % (Math.PI * 2)) - Math.PI) / Math.PI,
        // The tear crosses the bubble from its origin: the far side sheds last.
        wait = (s.startMs + s.tearMs * away * 0.9) / FRAME_MS,
        // Mixed sizes: many small beads, a few big drops. The small ones leave faster.
        size = (0.9 + 3.6 * Math.pow(rand(), 2.2)) * sizeK,
        speed = (2.4 + 4.2 * rand()) * sizeK * (1.25 - 0.1 * Math.min(size, 3)),
        dir = a + 0.25 * (rand() - 0.5),
        i = this.slot();
      this.x[i] = s.x + Math.cos(a) * s.r * 0.95;
      this.y[i] = s.y + Math.sin(a) * s.r * 0.95;
      this.cx[i] = s.vx;
      this.cy[i] = s.vy;
      this.vx[i] = s.vx * 0.9 + Math.cos(dir) * speed;
      this.vy[i] = s.vy * 0.9 + Math.sin(dir) * speed;
      this.r[i] = size;
      this.age[i] = 0;
      this.life[i] = efficient ? 14 : 34 + 24 * rand();
      this.wait[i] = wait;
      this.seed[i] = rand();
      this.tint[i] = s.tint;
      this.kind[i] = KIND_DROPLET;
      this.splits[i] = !efficient && size > 1.5 ? 1 : 0;
    }
    const tiny = tinyCount(s.r);
    for (let k = 0; k < tiny; k++) {
      const a = rand() * Math.PI * 2,
        d = Math.sqrt(rand()) * s.r * 0.7,
        speed = 0.3 + 0.6 * rand(),
        i = this.slot();
      this.x[i] = s.x + Math.cos(a) * d;
      this.y[i] = s.y + Math.sin(a) * d;
      this.cx[i] = s.vx;
      this.cy[i] = s.vy;
      this.vx[i] = s.vx * 0.8 + Math.cos(a) * speed;
      this.vy[i] = s.vy * 0.8 + Math.sin(a) * speed - 0.25;
      this.r[i] = (1.4 + 2.4 * rand()) * (0.8 + (0.4 * Math.min(s.r, 50)) / 50);
      this.age[i] = 0;
      this.life[i] = efficient ? 24 : 55 + 35 * rand();
      this.wait[i] = (s.startMs + s.tearMs * 0.5) / FRAME_MS;
      this.seed[i] = rand();
      this.tint[i] = s.tint;
      this.kind[i] = KIND_TINY;
      this.splits[i] = 0;
    }
    this.spawned += droplets + tiny;
    return { droplets, tiny };
  }

  spawnLoose(gun: Omit<LooseGun, 'age'>) {
    if (this.loose.length >= MAX_LOOSE) this.loose.shift();
    this.loose.push({ ...gun, age: 0 });
  }

  /** Moves everything on by `u` frames (60 Hz units). */
  step(u: number) {
    if (!(u > 0)) return;
    for (let i = 0; i < MAX_FX; i++) {
      if (this.life[i]! <= 0) continue;
      if (this.wait[i]! > 0) {
        this.wait[i] = this.wait[i]! - u;
        this.x[i] = this.x[i]! + this.cx[i]! * u;
        this.y[i] = this.y[i]! + this.cy[i]! * u;
        continue;
      }
      this.age[i] = this.age[i]! + u;
      if (this.age[i]! >= this.life[i]!) {
        this.life[i] = 0;
        continue;
      }
      const tiny = this.kind[i] === KIND_TINY,
        drag = Math.pow(tiny ? TINY_DRAG : DROP_DRAG, u);
      this.x[i] = this.x[i]! + this.vx[i]! * u;
      this.y[i] = this.y[i]! + this.vy[i]! * u;
      this.vx[i] = this.vx[i]! * drag;
      this.vy[i] = this.vy[i]! * drag - (tiny ? TINY_RISE * u : 0);
      // A big droplet breaks in two part way: the child leaves at an angle.
      if (this.splits[i] && this.age[i]! >= this.life[i]! * 0.38) {
        this.splits[i] = 0;
        const j = this.slot(),
          vx = this.vx[i]!,
          vy = this.vy[i]!;
        this.r[i] = this.r[i]! * 0.62;
        for (const arr of [this.x, this.y, this.cx, this.cy, this.age, this.seed] as const)
          arr[j] = arr[i]!;
        this.tint[j] = this.tint[i]!;
        this.kind[j] = KIND_DROPLET;
        this.splits[j] = 0;
        this.wait[j] = 0;
        this.r[j] = this.r[i]!;
        this.life[j] = this.life[i]!;
        this.vx[j] = vx - vy * 0.35;
        this.vy[j] = vy + vx * 0.35;
        this.vx[i] = vx + vy * 0.35;
        this.vy[i] = vy - vx * 0.35;
      }
    }
    for (let k = this.loose.length - 1; k >= 0; k--) {
      const g = this.loose[k]!;
      g.age += u;
      if (g.age >= LOOSE_FRAMES) {
        this.loose.splice(k, 1);
        continue;
      }
      g.x += g.vx * u;
      g.y += g.vy * u;
      // The kick brakes in the water; the turn slows to a lazy spin.
      g.vx *= Math.pow(0.95, u);
      g.vy *= Math.pow(0.95, u);
      g.heading += g.spin * u;
      g.spin = Math.sign(g.spin) * Math.max(0.008, Math.abs(g.spin) * Math.pow(0.96, u));
    }
  }

  clear() {
    this.life.fill(0);
    this.loose.length = 0;
  }
}

/** A loose gun's sink (0..1) now: it goes down fast at first (smaller, darker), then eases. */
export function looseSink(age: number): number {
  const t = Math.max(0, Math.min(1, age / LOOSE_FRAMES));
  return 1 - (1 - t) * (1 - t);
}

/** A loose gun's alpha now: full for a moment, then out well before the end. */
export function looseAlpha(age: number): number {
  return 1 - smooth01((age / LOOSE_FRAMES - 0.3) / 0.6);
}

/** A loose gun's blur stand-in: a small jitter of its place (px) that grows with the sink. */
export function looseJitter(age: number): number {
  return 2.2 * looseSink(age) * Math.sin(age * 1.7);
}
