import { VISIBLE_AREA } from './constants';
import type { Vec } from './types';

export interface BackgroundParticle extends Vec {
  z: number;
  vx: number;
  vy: number;
  alpha: number;
  dead: boolean;
}

/** The size the particles live in, in stage pixels. */
export interface BackgroundArea {
  readonly width: number;
  readonly height: number;
}

/** Particles a layer keeps alive over the 550x450 area (the original game's number). */
export const BASE_PARTICLE_COUNT = 15;
/** Never fewer than this, so a tiny view still shows a few. */
export const MIN_PARTICLE_COUNT = 5;

/**
 * Never more than this many particles a layer keeps, whatever the area: a layer's particles are
 * moved, linked and painted every frame. 128 is the density of the original picture over a 4K
 * screen at draw size 2 (1920x1080 stage pixels: 126), the largest view the maintainer has seen at
 * the usual draw size. A view above it (a small draw size, a huge window) gets the same count over
 * more area: sparser, and the same cost.
 */
export const MAX_PARTICLE_COUNT = 128;

/**
 * How many particles a layer tries to keep over `area`: the density of the original 550x450
 * picture, so a wider window gets proportionally more and does not look empty, up to
 * `MAX_PARTICLE_COUNT`. Exactly `BASE_PARTICLE_COUNT` at 550x450.
 */
export const particleTarget = (area: BackgroundArea): number =>
  Math.min(
    MAX_PARTICLE_COUNT,
    Math.max(
      MIN_PARTICLE_COUNT,
      Math.round(
        (BASE_PARTICLE_COUNT * (area.width * area.height)) /
          (VISIBLE_AREA.width * VISIBLE_AREA.height),
      ),
    ),
  );

/**
 * Retained linked particles, not wrapping tiled stars. They live in `area`, which is drawing-only
 * state of the view (the whole window) with the same random draws in the same order whatever its
 * size: a particle is born anywhere in it and dies when it leaves it.
 */
export class BackgroundParticles {
  readonly particles: BackgroundParticle[] = [];
  age = 0;
  private counter = 0;
  private length = 0;
  private shift = { x: 0, y: 0 };
  private area: BackgroundArea = VISIBLE_AREA;
  constructor(private random: () => number) {
    for (let i = 0; i < 5; i++) this.spawn();
  }
  /** The area the particles are born and die in; they refill to its density as steps go by. */
  setArea(area: BackgroundArea) {
    this.area = area;
  }
  private integer(min: number, max: number) {
    return Math.round(this.random() * (max - min + 0.8) + min - 0.4);
  }
  private spawn() {
    const vx = this.random() * 0.5 - 0.25,
      vy = this.random() * 0.5 - 0.25,
      color = this.integer(1, 17),
      x = this.random() * this.area.width,
      y = this.random() * this.area.height;
    const particle = {
      x,
      y,
      vx,
      vy,
      z: -(this.random() + 0.2),
      // Arms5/6 deliberately repeat BB; the final arm is transparent.
      alpha: [255, 238, 221, 204, 187, 187, 170, 153, 136, 119, 102, 85, 68, 51, 34, 17, 0][
        color - 1
      ],
      dead: false,
    };
    // Insertion happens after the retained cursor (the head after each Update), not at the tail.
    this.particles.splice(this.particles.length ? 1 : 0, 0, particle);
  }
  move(x: number, y: number) {
    this.shift.x -= x * 0.4;
    this.shift.y -= y * 0.4;
  }
  advance() {
    this.age++;
    const prune = [2, 3, 4, 5, 10].includes(this.counter);
    if (this.counter === 5 || this.counter === 10) this.spawn();
    if (this.counter === 10) this.counter = 0;
    // The length is the preceding update's visited count, including its removed head.
    const target = particleTarget(this.area);
    if (this.length < target) {
      const missing = target - this.length;
      for (let i = 0; i < missing; i++) this.spawn();
    }
    this.counter++;
    this.length = 0;
    for (let i = 0; i < this.particles.length; i++) {
      this.length++;
      const next = this.particles[i + 1];
      if (next && (next.dead || (prune && Math.ceil(this.random() * 50) === 5)))
        this.particles.splice(i + 1, 1);
      const p = this.particles[i];
      p.x += this.shift.x / (1 + p.z / 2);
      p.y += this.shift.y / (1 + p.z / 2);
      p.x += p.vx;
      p.y += p.vy;
      if (p.x < 0 || p.x > this.area.width || p.y < 0 || p.y > this.area.height) p.dead = true;
      if (p.alpha < 136) p.dead = true;
    }
    // Keep this frame's painted pixels even when the first particle is unlinked below.
    this.painted = this.particles.map((p) => ({ ...p }));
    if (this.particles[0]?.dead) this.particles.shift();
    this.shift.x = this.shift.y = 0;
  }
  painted: readonly BackgroundParticle[] = [];
}

/** Two identical layers are created: the layer constructor overwrites its third argument to false. */
export class MainBackground {
  readonly layers: BackgroundParticles[];
  running = true;
  private blocked = false;
  get efficient() {
    return this.blocked;
  }
  set efficient(value: boolean) {
    // A forced enable restarts even a pause-stopped layer.
    this.blocked = value;
    this.running = !value;
  }
  stop() {
    this.running = false;
  }
  resume() {
    if (!this.blocked) this.running = true;
  }
  revision = 0;
  constructor(random: () => number = Math.random) {
    this.layers = [new BackgroundParticles(random), new BackgroundParticles(random)];
  }
  /** Both layers live in `area` (the visible area of the view) from now on. */
  setArea(area: BackgroundArea) {
    for (const layer of this.layers) layer.setArea(area);
  }
  move(x: number, y: number) {
    for (const layer of this.layers) layer.move(x, y);
  }
  advance() {
    if (!this.running || this.efficient) return;
    for (const layer of this.layers) layer.advance();
    this.revision++;
  }
}
