import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { FxRecord, Look } from '../../core/types';

export interface FxBudget {
  particles: number;
  rings: number;
}
export const FX_BUDGET_NORMAL: FxBudget = { particles: 400, rings: 24 };

export interface ParticleSpec {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  scale0: number;
  scale1: number;
  alpha: number;
  tint: number;
}
export interface RingSpec {
  x: number;
  y: number;
  r0: number;
  r1: number;
  life: number;
  width: number;
  alpha: number;
  tint: number;
}

/** The drawn radius of a ring's one circle: the scale is radius / this. */
const RING_BASE = 32;

interface Live<N, S> {
  node: N;
  spec: S;
  born: number;
}

/**
 * Pooled, budgeted render effects. Items are made lazily up to the budget, then the oldest live
 * one is recycled. Nothing here touches the sim; records come in through `ingest`.
 */
export class FxSystem {
  readonly container = new Container();
  private budget: FxBudget;
  private readonly texture: Texture;
  /** Oldest first. */
  private particles: Live<Sprite, ParticleSpec>[] = [];
  private rings: Live<Graphics, RingSpec>[] = [];
  private freeParticles: Sprite[] = [];
  private freeRings: Graphics[] = [];
  private madeParticles = 0;
  private madeRings = 0;

  constructor(budget: FxBudget = FX_BUDGET_NORMAL, particleTexture: Texture = Texture.WHITE) {
    this.budget = { ...budget };
    this.texture = particleTexture;
  }

  get liveParticles(): number {
    return this.particles.length;
  }
  get liveRings(): number {
    return this.rings.length;
  }

  spawnParticle(spec: ParticleSpec, now: number): void {
    if (this.budget.particles <= 0) return;
    let node = this.freeParticles.pop();
    if (!node) {
      if (this.madeParticles < this.budget.particles) {
        node = new Sprite(this.texture);
        node.anchor.set(0.5);
        this.container.addChild(node);
        this.madeParticles++;
      } else node = this.recycle(this.particles);
    }
    if (!node) return;
    node.visible = true;
    this.particles.push({ node, spec: { ...spec }, born: now });
    this.placeParticle(this.particles[this.particles.length - 1], now);
  }

  spawnRing(spec: RingSpec, now: number): void {
    if (this.budget.rings <= 0) return;
    let node = this.freeRings.pop();
    if (!node) {
      if (this.madeRings < this.budget.rings) {
        // Drawn once; the life only scales and fades it. Its line width is fixed in step 7.
        node = new Graphics().circle(0, 0, RING_BASE).stroke({ width: 4, color: 0xffffff });
        this.container.addChild(node);
        this.madeRings++;
      } else node = this.recycle(this.rings);
    }
    if (!node) return;
    node.visible = true;
    this.rings.push({ node, spec: { ...spec }, born: now });
    this.placeRing(this.rings[this.rings.length - 1], now);
  }

  /** Steps 8-10 add the handlers that turn records into particles and rings; step 7 drops them. */
  ingest(records: FxRecord[], look: Look, now: number): void {
    void records;
    void look;
    void now;
  }

  update(now: number): void {
    this.particles = this.step(this.particles, this.freeParticles, now, (item) =>
      this.placeParticle(item, now),
    );
    this.rings = this.step(this.rings, this.freeRings, now, (item) => this.placeRing(item, now));
  }

  clear(): void {
    for (const item of this.particles) this.release(item.node, this.freeParticles);
    for (const item of this.rings) this.release(item.node, this.freeRings);
    this.particles = [];
    this.rings = [];
  }

  setBudget(budget: FxBudget): void {
    this.budget = { ...budget };
    while (this.particles.length > budget.particles)
      this.release(this.particles.shift()!.node, this.freeParticles);
    while (this.rings.length > budget.rings) this.release(this.rings.shift()!.node, this.freeRings);
  }

  destroy(): void {
    this.container.destroy({ children: true });
    this.particles = [];
    this.rings = [];
    this.freeParticles = [];
    this.freeRings = [];
  }

  private release<N extends { visible: boolean }>(node: N, free: N[]) {
    node.visible = false;
    free.push(node);
  }
  /** The oldest live item's node, taken back for a new item. */
  private recycle<N, S>(live: Live<N, S>[]): N | undefined {
    return live.shift()?.node;
  }
  private step<N extends { visible: boolean }, S extends { life: number }>(
    live: Live<N, S>[],
    free: N[],
    now: number,
    place: (item: Live<N, S>) => void,
  ): Live<N, S>[] {
    const kept: Live<N, S>[] = [];
    for (const item of live) {
      if (now - item.born >= item.spec.life) this.release(item.node, free);
      else {
        place(item);
        kept.push(item);
      }
    }
    return kept;
  }
  private placeParticle(item: Live<Sprite, ParticleSpec>, now: number) {
    const { spec, node } = item,
      age = now - item.born,
      t = spec.life > 0 ? Math.min(1, age / spec.life) : 1;
    node.position.set(spec.x + (spec.vx * age) / 1000, spec.y + (spec.vy * age) / 1000);
    node.scale.set(spec.scale0 + (spec.scale1 - spec.scale0) * t);
    node.alpha = spec.alpha * (1 - t);
    node.tint = spec.tint;
  }
  private placeRing(item: Live<Graphics, RingSpec>, now: number) {
    const { spec, node } = item,
      t = spec.life > 0 ? Math.min(1, (now - item.born) / spec.life) : 1;
    node.position.set(spec.x, spec.y);
    node.scale.set((spec.r0 + (spec.r1 - spec.r0) * t) / RING_BASE);
    node.alpha = spec.alpha * (1 - t);
    node.tint = spec.tint;
  }
}
