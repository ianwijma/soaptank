import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { FxRecord, Look } from '../../core/types';
import { BeamSplash, type BeamSplashSpec } from './beam-splash';

export interface FxBudget {
  particles: number;
  rings: number;
}
export const FX_BUDGET_NORMAL: FxBudget = { particles: 400, rings: 24 };

export interface ParticleSpec {
  /** `col,row` of the field the position is in; absent = the system's own (root) space. */
  field?: string;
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
  field?: string;
  x: number;
  y: number;
  r0: number;
  r1: number;
  life: number;
  width: number;
  alpha: number;
  tint: number;
}
/** A pooled textured sprite that scales, fades and drifts over its life. */
export interface SpriteSpec {
  texture: Texture;
  field?: string;
  x: number;
  y: number;
  /** Drift in px per second (optional). */
  vx?: number;
  vy?: number;
  rotation: number;
  scaleX0: number;
  scaleX1: number;
  scaleY0: number;
  scaleY1: number;
  alpha0: number;
  alpha1: number;
  life: number;
  blend: 'add' | 'normal';
  tint: number;
  /** Which budget it counts against: rings (default) or particles. */
  pool?: 'rings' | 'particles';
  /** A live sprite with the same key is updated and restarted instead of spawning another. */
  key?: number;
}

/** The drawn radius of a ring's one circle: the scale is radius / this. */
const RING_BASE = 32;

interface Live<N, S> {
  node: N;
  spec: S;
  born: number;
}

interface FieldLayer {
  container: Container;
  /** Placed since the last `update`; a layer that was not is pruned. */
  placed: boolean;
}

/**
 * Pooled, budgeted render effects. Items are made lazily up to the budget, then the oldest live
 * one is recycled. Nothing here touches the sim; records come in through `ingest`.
 *
 * Effects with a `field` live in that field's own layer (a child of `container`), which the
 * renderer places with the field's transform every frame (`placeField`), so records in field
 * coordinates draw in the right place. Effects without a field live in `container` itself.
 */
export class FxSystem {
  readonly container = new Container();
  private budget: FxBudget;
  private readonly texture: Texture;
  /** Oldest first. */
  private particles: Live<Sprite, ParticleSpec>[] = [];
  private rings: Live<Graphics, RingSpec>[] = [];
  private sprites: Live<Sprite, SpriteSpec>[] = [];
  private freeParticles: Sprite[] = [];
  private freeRings: Graphics[] = [];
  private freeSprites: Sprite[] = [];
  private readonly layers = new Map<string, FieldLayer>();
  private reduced = false;
  private splash?: BeamSplash;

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
  /** Live sprite effects (`spawnSprite`), all pools. */
  get liveSprites(): number {
    return this.sprites.length;
  }
  /** Field layers currently kept. */
  get fieldCount(): number {
    return this.layers.size;
  }

  /** Reduced motion: no particles, rings and sprites only fade (plan section 5). */
  setReducedMotion(on: boolean): void {
    this.reduced = on;
    if (on) {
      for (const item of this.particles) this.release(item.node, this.freeParticles);
      this.particles = [];
      this.dropSprites((item) => item.spec.pool === 'particles');
    }
  }

  /** The place of a field's layer this frame: the same transform as the field's shot layer. */
  placeField(key: string, x: number, y: number, scale: number): void {
    const layer = this.layer(key);
    layer.container.position.set(x, y);
    layer.container.scale.set(scale);
    layer.container.visible = true;
    layer.placed = true;
  }

  spawnParticle(spec: ParticleSpec, now: number): void {
    if (this.budget.particles <= 0 || this.reduced) return;
    // The budget holds on every spawn: the oldest live items give way first.
    while (this.particles.length >= this.budget.particles)
      this.release(this.particles.shift()!.node, this.freeParticles);
    let node = this.freeParticles.pop();
    if (!node) {
      node = new Sprite(this.texture);
      node.anchor.set(0.5);
    }
    this.attach(node, spec.field);
    node.visible = true;
    this.particles.push({ node, spec: { ...spec }, born: now });
    this.placeParticle(this.particles[this.particles.length - 1], now);
  }

  spawnRing(spec: RingSpec, now: number): void {
    if (this.budget.rings <= 0) return;
    while (this.rings.length >= this.budget.rings)
      this.release(this.rings.shift()!.node, this.freeRings);
    let node = this.freeRings.pop();
    if (!node) {
      // Drawn once; the life only scales and fades it. Its line width is fixed in step 7.
      node = new Graphics().circle(0, 0, RING_BASE).stroke({ width: 4, color: 0xffffff });
    }
    this.attach(node, spec.field);
    node.visible = true;
    this.rings.push({ node, spec: { ...spec }, born: now });
    this.placeRing(this.rings[this.rings.length - 1], now);
  }

  /** A pooled sprite effect. Rings-pool sprites count against the ring budget, particles against the particle one. */
  spawnSprite(spec: SpriteSpec, now: number): void {
    const pool = spec.pool ?? 'rings',
      limit = pool === 'rings' ? this.budget.rings : this.budget.particles;
    if (limit <= 0 || (pool === 'particles' && this.reduced)) return;
    if (spec.key !== undefined) {
      const same = this.sprites.find((item) => item.spec.key === spec.key);
      if (same) {
        // Refreshed in place: its life starts again.
        this.attach(same.node, spec.field);
        same.spec = { ...spec };
        same.born = now;
        this.placeSprite(same, now);
        return;
      }
    }
    while (this.poolCount(pool) >= limit) {
      const at = this.sprites.findIndex((item) => (item.spec.pool ?? 'rings') === pool);
      if (at >= 0) {
        this.release(this.sprites[at].node, this.freeSprites);
        this.sprites.splice(at, 1);
      } else if (pool === 'rings') this.release(this.rings.shift()!.node, this.freeRings);
      else this.release(this.particles.shift()!.node, this.freeParticles);
    }
    let node = this.freeSprites.pop();
    if (!node) {
      node = new Sprite(spec.texture);
      node.anchor.set(0.5);
    }
    this.attach(node, spec.field);
    node.visible = true;
    this.sprites.push({ node, spec: { ...spec }, born: now });
    this.placeSprite(this.sprites[this.sprites.length - 1], now);
  }

  /** The splash where a beam touches: glow, rings, arc ring, spokes and droplets (call every frame while it does). */
  spawnBeamSplash(spec: BeamSplashSpec, now: number): void {
    (this.splash ??= new BeamSplash(this)).spawn(spec, now);
  }

  /** Steps 8-10 add the handlers that turn records into particles and rings; step 7 drops them. */
  ingest(records: FxRecord[], look: Look, now: number): void {
    void records;
    void look;
    void now;
  }

  update(now: number): void {
    this.pruneFields();
    this.particles = this.step(this.particles, this.freeParticles, now, (item) =>
      this.placeParticle(item, now),
    );
    this.rings = this.step(this.rings, this.freeRings, now, (item) => this.placeRing(item, now));
    this.sprites = this.step(this.sprites, this.freeSprites, now, (item) =>
      this.placeSprite(item, now),
    );
  }

  clear(): void {
    for (const item of this.particles) this.release(item.node, this.freeParticles);
    for (const item of this.rings) this.release(item.node, this.freeRings);
    for (const item of this.sprites) this.release(item.node, this.freeSprites);
    this.particles = [];
    this.rings = [];
    this.sprites = [];
  }

  setBudget(budget: FxBudget): void {
    this.budget = { ...budget };
    while (this.particles.length > budget.particles)
      this.release(this.particles.shift()!.node, this.freeParticles);
    while (this.rings.length > budget.rings) this.release(this.rings.shift()!.node, this.freeRings);
    for (const pool of ['rings', 'particles'] as const) {
      const limit = pool === 'rings' ? budget.rings : budget.particles;
      while (this.poolCount(pool) > limit) {
        const at = this.sprites.findIndex((item) => (item.spec.pool ?? 'rings') === pool);
        if (at < 0) break;
        this.release(this.sprites[at].node, this.freeSprites);
        this.sprites.splice(at, 1);
      }
    }
  }

  destroy(): void {
    this.splash?.destroy();
    this.splash = undefined;
    this.container.destroy({ children: true });
    this.layers.clear();
    this.particles = [];
    this.rings = [];
    this.sprites = [];
    this.freeParticles = [];
    this.freeRings = [];
    this.freeSprites = [];
  }

  private poolCount(pool: 'rings' | 'particles'): number {
    let n = pool === 'rings' ? this.rings.length : this.particles.length;
    for (const item of this.sprites) if ((item.spec.pool ?? 'rings') === pool) n++;
    return n;
  }
  private dropSprites(pick: (item: Live<Sprite, SpriteSpec>) => boolean) {
    const kept: Live<Sprite, SpriteSpec>[] = [];
    for (const item of this.sprites)
      if (pick(item)) this.release(item.node, this.freeSprites);
      else kept.push(item);
    this.sprites = kept;
  }

  private layer(key: string): FieldLayer {
    let layer = this.layers.get(key);
    if (!layer) {
      layer = { container: new Container(), placed: true };
      this.layers.set(key, layer);
      this.container.addChild(layer.container);
    }
    return layer;
  }
  /** Puts a pooled node in its field's layer, or in the root container. */
  private attach(node: Sprite | Graphics, field: string | undefined) {
    const parent = field === undefined ? this.container : this.layer(field).container;
    if (node.parent !== parent) parent.addChild(node);
  }
  /** Fields not placed since the last update are gone: their live effects return to the pool. */
  private pruneFields() {
    for (const [key, layer] of this.layers) {
      if (layer.placed) {
        layer.placed = false;
        continue;
      }
      const gone = (item: { spec: { field?: string } }) => item.spec.field === key;
      this.particles = this.particles.filter((item) => {
        if (!gone(item)) return true;
        this.release(item.node, this.freeParticles);
        return false;
      });
      this.rings = this.rings.filter((item) => {
        if (!gone(item)) return true;
        this.release(item.node, this.freeRings);
        return false;
      });
      this.dropSprites(gone);
      // Pooled nodes (live ones just released, and free ones) go back to the root before the layer dies.
      for (const child of [...layer.container.children]) this.container.addChild(child);
      layer.container.destroy();
      this.layers.delete(key);
    }
  }

  private release<N extends { visible: boolean }>(node: N, free: N[]) {
    node.visible = false;
    free.push(node);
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
      t = spec.life > 0 ? Math.min(1, (now - item.born) / spec.life) : 1,
      grow = this.reduced ? 0.5 : t;
    node.position.set(spec.x, spec.y);
    node.scale.set((spec.r0 + (spec.r1 - spec.r0) * grow) / RING_BASE);
    node.alpha = spec.alpha * (1 - t);
    node.tint = spec.tint;
  }
  private placeSprite(item: Live<Sprite, SpriteSpec>, now: number) {
    const { spec, node } = item,
      age = now - item.born,
      t = spec.life > 0 ? Math.min(1, Math.max(0, age / spec.life)) : 1,
      grow = this.reduced ? 0.5 : t;
    node.texture = spec.texture;
    node.position.set(
      spec.x + ((spec.vx ?? 0) * age) / 1000,
      spec.y + ((spec.vy ?? 0) * age) / 1000,
    );
    node.rotation = spec.rotation;
    node.scale.set(
      spec.scaleX0 + (spec.scaleX1 - spec.scaleX0) * grow,
      spec.scaleY0 + (spec.scaleY1 - spec.scaleY0) * grow,
    );
    node.alpha = spec.alpha0 + (spec.alpha1 - spec.alpha0) * t;
    node.blendMode = spec.blend;
    node.tint = spec.tint;
  }
}
