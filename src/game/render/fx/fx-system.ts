import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { FxRecord } from '../../core/types';
import type { Look } from '../dewdrop-tank';
import { BeamSplash, type BeamSplashSpec } from './beam-splash';
import { HitBurst, type HitFxEnv } from './hit-burst';

export type { HitFxEnv } from './hit-burst';

export interface FxBudget {
  particles: number;
  rings: number;
}
export const FX_BUDGET_NORMAL: FxBudget = { particles: 400, rings: 24 };
/** Efficiency mode (art plan section 5): fewer particles and rings. */
export const FX_BUDGET_EFFICIENT: FxBudget = { particles: 120, rings: 8 };
/** Reduced motion: no particles (the system only fades), 8 rings without growth. */
export const FX_BUDGET_REDUCED: FxBudget = { particles: 0, rings: 8 };

/** The budget of the two modes: reduced motion wins over efficiency. */
export function fxBudgetFor(mode: { efficient: boolean; reduced: boolean }): FxBudget {
  if (mode.reduced) return FX_BUDGET_REDUCED;
  return mode.efficient ? FX_BUDGET_EFFICIENT : FX_BUDGET_NORMAL;
}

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
  /** Alpha follows a smooth ease-out (fast first, soft tail) instead of a straight line. */
  easeAlpha?: boolean;
  /** Invisible until this many ms after the spawn; its life starts then. */
  delayMs?: number;
  /**
   * Part of a beam splash, which may hold at most half of the ring budget: 'glow' sprites are never
   * dropped for the cap, 'ring' sprites are (oldest first).
   */
  splash?: 'glow' | 'ring';
}

/** The drawn radius of a ring's one circle: the scale is radius / this. */
const RING_BASE = 32;

interface Live<N, S> {
  node: N;
  spec: S;
  born: number;
}
type Pool = 'rings' | 'particles';

interface FieldLayer {
  container: Container;
  /** Placed since the last `update`; a layer that was not is pruned. */
  placed: boolean;
}

const poolOf = (spec: SpriteSpec): Pool => spec.pool ?? 'rings';

/** Removes the item at `at`, keeping the order, without allocating. */
function removeAt<T>(list: T[], at: number): void {
  for (let i = at; i < list.length - 1; i++) list[i] = list[i + 1];
  list.length--;
}

/**
 * Pooled, budgeted render effects. Items are made lazily up to the budget, then the oldest live
 * one is recycled. Nothing here touches the sim; records come in through `ingest`.
 *
 * Effects with a `field` live in that field's own layer (a child of `container`), which the
 * renderer places with the field's transform every frame (`placeField`), so records in field
 * coordinates draw in the right place. Effects without a field live in `container` itself.
 * Live entries (node plus its spec object) are pooled together: spawning writes into them and
 * allocates only while the pools are still filling.
 */
export class FxSystem {
  readonly container = new Container();
  private budget: FxBudget;
  private readonly texture: Texture;
  /** Oldest first. */
  private particles: Live<Sprite, ParticleSpec>[] = [];
  private rings: Live<Graphics, RingSpec>[] = [];
  private sprites: Live<Sprite, SpriteSpec>[] = [];
  private freeParticles: Live<Sprite, ParticleSpec>[] = [];
  private freeRings: Live<Graphics, RingSpec>[] = [];
  private freeSprites: Live<Sprite, SpriteSpec>[] = [];
  private readonly layers = new Map<string, FieldLayer>();
  private reduced = false;
  private splash?: BeamSplash;
  private hits?: HitBurst;
  private readonly stepParticle = (item: Live<Sprite, ParticleSpec>, now: number) =>
    this.placeParticle(item, now);
  private readonly stepRing = (item: Live<Graphics, RingSpec>, now: number) =>
    this.placeRing(item, now);
  private readonly stepSprite = (item: Live<Sprite, SpriteSpec>, now: number) =>
    this.placeSprite(item, now);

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
  /** Live ring-budget effects: rings and ring-pool sprites together. */
  get liveRingEffects(): number {
    return this.poolCount('rings');
  }
  /** Field layers currently kept. */
  get fieldCount(): number {
    return this.layers.size;
  }

  /** Reduced motion: no particles, rings and sprites only fade (plan section 5). */
  setReducedMotion(on: boolean): void {
    this.reduced = on;
    if (on) {
      for (const item of this.particles) this.release(item, this.freeParticles);
      this.particles.length = 0;
      this.dropSprites(undefined, true);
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
    while (this.poolCount('particles') >= this.budget.particles) this.evictOldest('particles');
    let item = this.freeParticles.pop();
    if (!item) {
      const node = new Sprite(this.texture);
      node.anchor.set(0.5);
      item = { node, spec: { ...spec }, born: now };
    }
    const to = item.spec;
    to.field = spec.field;
    to.x = spec.x;
    to.y = spec.y;
    to.vx = spec.vx;
    to.vy = spec.vy;
    to.life = spec.life;
    to.scale0 = spec.scale0;
    to.scale1 = spec.scale1;
    to.alpha = spec.alpha;
    to.tint = spec.tint;
    item.born = now;
    this.attach(item.node, spec.field);
    item.node.visible = true;
    this.particles.push(item);
    this.placeParticle(item, now);
  }

  spawnRing(spec: RingSpec, now: number): void {
    if (this.budget.rings <= 0) return;
    // Ring-pool sprites share this budget: the total never goes over it.
    while (this.poolCount('rings') >= this.budget.rings) this.evictOldest('rings');
    let item = this.freeRings.pop();
    if (!item) {
      // Drawn once; the life only scales and fades it. Its line width is fixed in step 7.
      const node = new Graphics().circle(0, 0, RING_BASE).stroke({ width: 4, color: 0xffffff });
      item = { node, spec: { ...spec }, born: now };
    }
    const to = item.spec;
    to.field = spec.field;
    to.x = spec.x;
    to.y = spec.y;
    to.r0 = spec.r0;
    to.r1 = spec.r1;
    to.life = spec.life;
    to.width = spec.width;
    to.alpha = spec.alpha;
    to.tint = spec.tint;
    item.born = now;
    this.attach(item.node, spec.field);
    item.node.visible = true;
    this.rings.push(item);
    this.placeRing(item, now);
  }

  /** A pooled sprite effect. Rings-pool sprites count against the ring budget, particles against the particle one. */
  spawnSprite(spec: SpriteSpec, now: number): void {
    const pool = poolOf(spec),
      limit = pool === 'rings' ? this.budget.rings : this.budget.particles;
    if (limit <= 0 || (pool === 'particles' && this.reduced)) return;
    if (spec.key !== undefined) {
      for (let i = 0; i < this.sprites.length; i++) {
        const same = this.sprites[i];
        if (same.spec.key !== spec.key) continue;
        // Refreshed in place: its life starts again, and it moves to the fresh end of the list,
        // so eviction takes the oldest effect that nobody refreshes first.
        this.copySprite(same.spec, spec);
        same.born = now + (spec.delayMs ?? 0);
        this.attach(same.node, spec.field);
        for (let j = i; j < this.sprites.length - 1; j++) this.sprites[j] = this.sprites[j + 1];
        this.sprites[this.sprites.length - 1] = same;
        this.placeSprite(same, now);
        return;
      }
    }
    // A beam splash holds at most half of the ring budget: older splash rings give way, glows
    // stay, and a splash that still does not fit is skipped rather than pushing other effects out.
    if (spec.splash && pool === 'rings') {
      const cap = Math.max(1, Math.floor(limit / 2));
      while (this.splashCount() >= cap) if (!this.evictOldestSplashRing()) return;
    }
    while (this.poolCount(pool) >= limit) this.evictOldest(pool);
    let item = this.freeSprites.pop();
    if (!item) {
      const node = new Sprite(spec.texture);
      node.anchor.set(0.5);
      item = { node, spec: { ...spec }, born: now };
    }
    this.copySprite(item.spec, spec);
    item.born = now + (spec.delayMs ?? 0);
    this.attach(item.node, spec.field);
    item.node.visible = true;
    this.sprites.push(item);
    this.placeSprite(item, now);
  }

  /** The splash where a beam touches: glow, rings, arc ring, spokes and droplets (call every frame while it does). */
  spawnBeamSplash(spec: BeamSplashSpec, now: number): void {
    (this.splash ??= new BeamSplash(this)).spawn(spec, now);
  }

  /**
   * Turns the sim's records into effects. Classic (and a call without `env`) returns at once. The new
   * look draws hits, degrades, removals and pops (step 8) and the end of heavy shots (step 9); beam records are ignored here.
   */
  ingest(records: FxRecord[], look: Look, now: number, env?: HitFxEnv): void {
    if (look !== 'new' || !env || records.length === 0) return;
    (this.hits ??= new HitBurst(this)).ingest(records, now, env);
  }

  update(now: number): void {
    this.pruneFields();
    this.step(this.particles, this.freeParticles, now, this.stepParticle);
    this.step(this.rings, this.freeRings, now, this.stepRing);
    this.step(this.sprites, this.freeSprites, now, this.stepSprite);
  }

  clear(): void {
    for (const item of this.particles) this.release(item, this.freeParticles);
    for (const item of this.rings) this.release(item, this.freeRings);
    for (const item of this.sprites) this.release(item, this.freeSprites);
    this.particles.length = 0;
    this.rings.length = 0;
    this.sprites.length = 0;
  }

  setBudget(budget: FxBudget): void {
    this.budget = { ...budget };
    while (this.poolCount('particles') > budget.particles && this.evictOldest('particles'));
    while (this.poolCount('rings') > budget.rings && this.evictOldest('rings'));
  }

  destroy(): void {
    this.splash?.destroy();
    this.splash = undefined;
    this.hits?.destroy();
    this.hits = undefined;
    this.container.destroy({ children: true });
    this.layers.clear();
    this.particles = [];
    this.rings = [];
    this.sprites = [];
    this.freeParticles = [];
    this.freeRings = [];
    this.freeSprites = [];
  }

  /** Live effects against one budget: its own list plus the sprites that count against it. */
  private poolCount(pool: Pool): number {
    let n = pool === 'rings' ? this.rings.length : this.particles.length;
    for (const item of this.sprites) if (poolOf(item.spec) === pool) n++;
    return n;
  }
  /** Releases the oldest live effect of one budget (its list's head or its oldest sprite). */
  private evictOldest(pool: Pool): boolean {
    const own = pool === 'rings' ? this.rings : this.particles;
    let at = -1;
    for (let i = 0; i < this.sprites.length; i++)
      if (poolOf(this.sprites[i].spec) === pool) {
        at = i;
        break;
      }
    if (own.length > 0 && (at < 0 || own[0].born <= this.sprites[at].born)) {
      if (pool === 'rings') this.release(this.rings.shift()!, this.freeRings);
      else this.release(this.particles.shift()!, this.freeParticles);
      return true;
    }
    if (at < 0) return false;
    this.release(this.sprites[at], this.freeSprites);
    removeAt(this.sprites, at);
    return true;
  }
  /** Drops sprites in place: those of one field, and/or all of the particle pool. */
  private dropSprites(field: string | undefined, particles: boolean) {
    let w = 0;
    for (let i = 0; i < this.sprites.length; i++) {
      const item = this.sprites[i];
      if (
        (particles && poolOf(item.spec) === 'particles') ||
        (field !== undefined && item.spec.field === field)
      )
        this.release(item, this.freeSprites);
      else this.sprites[w++] = item;
    }
    this.sprites.length = w;
  }
  private dropField<N extends { visible: boolean }, S extends { field?: string }>(
    live: Live<N, S>[],
    free: Live<N, S>[],
    field: string,
  ) {
    let w = 0;
    for (let i = 0; i < live.length; i++) {
      const item = live[i];
      if (item.spec.field === field) this.release(item, free);
      else live[w++] = item;
    }
    live.length = w;
  }
  private copySprite(to: SpriteSpec, from: SpriteSpec) {
    to.texture = from.texture;
    to.field = from.field;
    to.x = from.x;
    to.y = from.y;
    to.vx = from.vx;
    to.vy = from.vy;
    to.rotation = from.rotation;
    to.scaleX0 = from.scaleX0;
    to.scaleX1 = from.scaleX1;
    to.scaleY0 = from.scaleY0;
    to.scaleY1 = from.scaleY1;
    to.alpha0 = from.alpha0;
    to.alpha1 = from.alpha1;
    to.life = from.life;
    to.blend = from.blend;
    to.tint = from.tint;
    to.pool = from.pool;
    to.key = from.key;
    to.easeAlpha = from.easeAlpha;
    to.delayMs = from.delayMs;
    to.splash = from.splash;
  }

  /** Ring-budget sprites that belong to beam splashes. */
  private splashCount(): number {
    let n = 0;
    for (const item of this.sprites) if (item.spec.splash && poolOf(item.spec) === 'rings') n++;
    return n;
  }
  /** Drops the oldest splash ring (never a glow); false if there is none. */
  private evictOldestSplashRing(): boolean {
    for (let i = 0; i < this.sprites.length; i++) {
      const item = this.sprites[i];
      if (item.spec.splash !== 'ring' || poolOf(item.spec) !== 'rings') continue;
      this.release(item, this.freeSprites);
      removeAt(this.sprites, i);
      return true;
    }
    return false;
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
      this.dropField(this.particles, this.freeParticles, key);
      this.dropField(this.rings, this.freeRings, key);
      this.dropSprites(key, false);
      // Pooled nodes (live ones just released, and free ones) go back to the root before the layer dies.
      for (const child of [...layer.container.children]) this.container.addChild(child);
      layer.container.destroy();
      this.layers.delete(key);
    }
  }

  private release<N extends { visible: boolean }, S>(item: Live<N, S>, free: Live<N, S>[]) {
    item.node.visible = false;
    free.push(item);
  }
  /** Ages one list in place: expired items return to the pool, the rest are placed. */
  private step<N extends { visible: boolean }, S extends { life: number }>(
    live: Live<N, S>[],
    free: Live<N, S>[],
    now: number,
    place: (item: Live<N, S>, now: number) => void,
  ) {
    let w = 0;
    for (let i = 0; i < live.length; i++) {
      const item = live[i];
      // A clock that went backwards (age < 0) expires the item too, so it cannot hang forever.
      const age = now - item.born;
      if (age >= item.spec.life || age < 0) this.release(item, free);
      else {
        place(item, now);
        live[w++] = item;
      }
    }
    live.length = w;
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
      grow = this.reduced ? 0.5 : t,
      fade = spec.easeAlpha ? 1 - (1 - t) * (1 - t) : t;
    // A delayed sprite (born in the future) waits hidden until its time.
    node.visible = age >= 0;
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
    node.alpha = spec.alpha0 + (spec.alpha1 - spec.alpha0) * fade;
    node.blendMode = spec.blend;
    node.tint = spec.tint;
  }
}
