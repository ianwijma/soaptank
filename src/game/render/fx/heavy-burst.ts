/**
 * The end of a heavy shot in the new look (art-direction step 9, decision 167): what is drawn
 * depends on the record's `cause`. A hit is a full burst (a pop ring and droplets blown outward),
 * a shot stopped by a shield or a bullet-killer is a small fizzle, a shot that leaves the field
 * draws nothing. A record without a cause counts as neutralised. Every effect is a pooled sprite
 * of the FxSystem, in the field's own coordinates, aged by the render clock the caller passes.
 * Render only: random numbers come from `fx-random.ts`.
 */
import { Texture } from 'pixi.js';
import type { FxEndCause, FxRecord } from '../../core/types';
import { DEWDROP_SIZE_CLASSES, sizeClassFor } from '../dewdrop-atlas';
import { RING_TEX_R } from './beam-splash';
import { fxRandom, fxSeed } from './fx-random';
import type { FxSystem, SpriteSpec } from './fx-system';
import type { HitFxEnv } from './hit-burst';
import {
  HIT_MS,
  PALE_AQUA,
  flashBlend,
  hintAlpha,
  hintColor,
  hintShare,
  paleAlpha,
  particleColor,
} from './hit-sequence';

/** How one ending looks. Tune here. Lengths are in shot radii. */
export interface BurstLook {
  /** Life of every effect of the ending, ms. */
  ms: number;
  /** Pop ring: radius at the start and the end, in shot radii; 0 start = no ring. */
  ringFrom: number;
  ringTo: number;
  ringAlpha: number;
  /** Soft flash at the shot's place: starts at this many radii (0 = none), alpha. */
  flash: number;
  flashAlpha: number;
  /** Droplets blown outward: how many, radius range and travel range (shot radii), alpha. */
  drops: number;
  dropR: readonly [number, number];
  dropReach: readonly [number, number];
  dropAlpha: number;
}

/** A hit: the full burst. */
export const HIT_BURST: BurstLook = {
  ms: 0.9 * HIT_MS,
  ringFrom: 1,
  ringTo: 2.2,
  ringAlpha: 0.95,
  flash: 1.3,
  flashAlpha: 0.8,
  drops: 16,
  dropR: [0.18, 0.42],
  dropReach: [2, 4.5],
  dropAlpha: 0.85,
};
/** Neutralised by a shield or a bullet-killer: a short, faint fizzle, 60% of the burst's life. */
export const FIZZLE: BurstLook = {
  ms: 0.6 * HIT_BURST.ms,
  ringFrom: 1,
  ringTo: 1.35,
  ringAlpha: 0.4,
  flash: 0,
  flashAlpha: 0,
  drops: 5,
  dropR: [0.1, 0.2],
  dropReach: [1, 2],
  dropAlpha: 0.5,
};

/** The look of an ending, or null when nothing is drawn (it left the field). */
export function burstLook(cause: FxEndCause | undefined): BurstLook | null {
  if (cause === 'hit') return HIT_BURST;
  if (cause === 'leave') return null;
  return FIZZLE;
}

/** Smallest shot radius a burst is sized from (px): a record without a size still draws. */
const MIN_SIZE = 5;
const DROP_TEX = 16;

export interface HeavyBurstTextures {
  ring: Texture;
  drop: Texture;
  glowCore: Texture;
  glowSoft: Texture;
}

/** Spawns the ending of heavy shots into an FxSystem. */
export class HeavyBurst {
  private batch = 0;
  private readonly scratch: SpriteSpec = {
    texture: Texture.EMPTY,
    x: 0,
    y: 0,
    rotation: 0,
    scaleX0: 1,
    scaleX1: 1,
    scaleY0: 1,
    scaleY1: 1,
    alpha0: 1,
    alpha1: 0,
    life: 1,
    blend: 'add',
    tint: 0xffffff,
  };

  constructor(
    private readonly fx: FxSystem,
    private readonly textures: () => HeavyBurstTextures,
  ) {}

  /** Draws the ending of one heavy shot, born at render time `now`. */
  burst(rec: FxRecord, now: number, env: HitFxEnv): void {
    const look = burstLook(rec.cause);
    if (!look) return;
    const R = Math.max(MIN_SIZE, rec.size),
      wL = env.light;
    if (look.flash > 0) this.flash(rec, R, look, now, wL);
    this.ring(rec, R, look, now, wL);
    this.droplets(rec, R, look, now, env);
  }

  /** A soft white core and bloom at the shot's place, as the hit flash (round 8). */
  private flash(rec: FxRecord, R: number, look: BurstLook, now: number, wL: number) {
    const t = this.textures(),
      r0 = R * look.flash,
      r1 = r0 * 1.5,
      life = look.ms * 0.6,
      blend = flashBlend(wL);
    this.put(t.glowSoft, rec, rec.x, rec.y, 0, 0);
    this.size((r0 * 2) / 64, (r1 * 2) / 64);
    this.look(look.flashAlpha * 0.55, 0, life, blend, hintColor(wL), 'rings');
    this.fx.spawnSprite(this.scratch, now);
    this.put(t.glowCore, rec, rec.x, rec.y, 0, 0);
    this.size((r0 * 2) / 64, (r1 * 2) / 64);
    this.look(look.flashAlpha, 0, life, blend, 0xffffff, 'rings');
    this.fx.spawnSprite(this.scratch, now);
  }

  /** The pop ring: pale over the hint hue in light water, as the hit sequence's. */
  private ring(rec: FxRecord, R: number, look: BurstLook, now: number, wL: number) {
    if (look.ringFrom <= 0) return;
    const t = this.textures(),
      r0 = R * look.ringFrom,
      r1 = R * look.ringTo;
    if (hintShare(wL) < 1) {
      this.put(t.ring, rec, rec.x, rec.y, 0, 0);
      this.size(r0 / RING_TEX_R, r1 / RING_TEX_R);
      this.look(paleAlpha(look.ringAlpha, wL), 0, look.ms, 'add', PALE_AQUA, 'rings');
      this.fx.spawnSprite(this.scratch, now);
    }
    this.put(t.ring, rec, rec.x, rec.y, 0, 0);
    this.size(r0 / RING_TEX_R, r1 / RING_TEX_R);
    this.look(hintAlpha(look.ringAlpha, wL), 0, look.ms, 'add', hintColor(wL), 'rings');
    this.fx.spawnSprite(this.scratch, now);
  }

  /** Droplets blown outward all round, in the owner's colour set when its frames are known. */
  private droplets(rec: FxRecord, R: number, look: BurstLook, now: number, env: HitFxEnv) {
    const t = this.textures(),
      frames = env.frames(rec.tankId),
      rnd = fxRandom(fxSeed(rec.tankId, 'heavy', this.batch++));
    for (let i = 0; i < look.drops; i++) {
      // Evenly spread round the circle with a little jitter, so a few never bunch up.
      const a = ((i + (rnd() - 0.5) * 0.7) / look.drops) * Math.PI * 2,
        r = R * (look.dropR[0] + rnd() * (look.dropR[1] - look.dropR[0])),
        dist = R * (look.dropReach[0] + rnd() * (look.dropReach[1] - look.dropReach[0])),
        speed = (dist / look.ms) * 1000,
        vx = Math.cos(a) * speed,
        vy = Math.sin(a) * speed;
      const sizeClass = frames ? sizeClassFor(r * 1.1) : -1,
        body = frames?.body[sizeClass];
      if (body) {
        const s = r / DEWDROP_SIZE_CLASSES[sizeClass]!;
        this.put(body, rec, rec.x, rec.y, vx, vy);
        this.size(s, s * 0.6);
        this.look(look.dropAlpha, 0, look.ms, 'normal', 0xffffff, 'particles');
      } else {
        const s = (r * 2.4) / DROP_TEX;
        this.put(t.drop, rec, rec.x, rec.y, vx, vy);
        this.size(s, s * 0.7);
        this.look(
          look.dropAlpha * 0.6,
          0,
          look.ms,
          'add',
          particleColor(i, env.light),
          'particles',
        );
      }
      this.fx.spawnSprite(this.scratch, now);
    }
  }

  private put(texture: Texture, rec: FxRecord, x: number, y: number, vx: number, vy: number) {
    const s = this.scratch;
    s.texture = texture;
    s.field = rec.field;
    s.x = x;
    s.y = y;
    s.vx = vx;
    s.vy = vy;
    s.rotation = 0;
    s.key = undefined;
    s.easeAlpha = false;
    s.delayMs = 0;
  }
  private size(from: number, to: number) {
    const s = this.scratch;
    s.scaleX0 = s.scaleY0 = from;
    s.scaleX1 = s.scaleY1 = to;
  }
  private look(
    alpha0: number,
    alpha1: number,
    life: number,
    blend: 'add' | 'normal',
    tint: number,
    pool: 'rings' | 'particles',
  ) {
    const s = this.scratch;
    s.alpha0 = alpha0;
    s.alpha1 = alpha1;
    s.life = life;
    s.blend = blend;
    s.tint = tint;
    s.pool = pool;
  }
}
