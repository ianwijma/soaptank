/**
 * The new look's hit effects (art-direction step 8): the contact flash, the blow-off bubbles and
 * droplets, the pop rings and the tank pop. Fed by the FxSystem's `ingest`; every effect is a pooled
 * sprite of the FxSystem, in the field's own coordinates. The numbers and curves are in
 * `hit-sequence.ts`. Render only: random numbers come from `fx-random.ts`, never the rules'.
 */
import { Texture } from 'pixi.js';
import type { FxRecord } from '../../core/types';
import { DEWDROP_SIZE_CLASSES, sizeClassFor, type DewdropFrames } from '../dewdrop-atlas';
import { mixColor } from '../dewdrop-palette';
import { RING_TEX_R, bakeDrop, bakeGlowCore, bakeGlowSoft, bakeRing } from './beam-splash';
import type { MakeTexture } from './beam-splash';
import { fxRandom, fxSeed } from './fx-random';
import type { FxSystem, SpriteSpec } from './fx-system';
import { HeavyBurst } from './heavy-burst';
import {
  BLOW_ANGLE,
  BLOW_COUNT,
  BLOW_D3,
  BLOW_D4,
  BLOW_GROW,
  BLOW_MID,
  BLOW_MIN_R,
  BLOW_REACH,
  BLOW_R,
  BLOW_START,
  DROP_COUNT,
  DROP_D0,
  DROP_D1,
  DROP_MS,
  DROP_R_MAX,
  DROP_R_MIN,
  DROP_SPREAD,
  FLASH_END,
  HIT_MS,
  MOCK_RADIUS,
  PALE_AQUA,
  POP_DOTS,
  POP_END,
  POP_MS,
  POP_START,
  blowAlpha,
  blowDistance,
  blowSize,
  flashBase,
  flashBlend,
  flashRadius,
  hintAlpha,
  hintColor,
  hintShare,
  isPopped,
  paleAlpha,
  particleColor,
  popAlpha,
  popDotAlpha,
  popDotDistance,
  popRadius,
} from './hit-sequence';

/** What the renderer tells the hit effects about the world, without handing them its tank views. */
export interface HitFxEnv {
  /** The world light now, 0..1 (the new look's `tankLight`). */
  light: number;
  /** The Dewdrop frames in this tank's colour set, or undefined when it is not drawn. */
  frames(tankId: number): DewdropFrames<Texture> | undefined;
  /** Radius in px of a tank's part (field coordinates), 0 when unknown. */
  partRadius(tankId: number, part: string): number;
  /** Writes the tank's centre (field coordinates) into `out`; false when unknown. */
  center(tankId: number, out: { x: number; y: number }): boolean;
}

const TAU = Math.PI * 2;
const DROP_TEX = 16;
const LAST_HITS = 8;
const BLOWN_MAX = 32;

/** Spawns the hit effects of the new look into an FxSystem. */
export class HitBurst {
  private textures?: { ring: Texture; drop: Texture; glowCore: Texture; glowSoft: Texture };
  private batch = 0;
  /** The last hits of this drain (tank, part, heading): a degrade that follows one blows off along it. */
  private readonly hitTank = new Array<number>(LAST_HITS).fill(-1);
  private readonly hitPart = new Array<string>(LAST_HITS).fill('');
  private readonly hitAngle = new Array<number>(LAST_HITS).fill(0);
  private hitNext = 0;
  /** The tank + part pairs already blown off in this drain: the sim may degrade one several times. */
  private readonly blownTank = new Array<number>(BLOWN_MAX).fill(-1);
  private readonly blownPart = new Array<string>(BLOWN_MAX).fill('');
  private blownCount = 0;
  private readonly centre = { x: 0, y: 0 };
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

  /** The end of heavy shots (step 9): shares this class's baked textures. */
  private readonly heavy: HeavyBurst;

  constructor(
    private readonly fx: FxSystem,
    private readonly makeTexture: MakeTexture = (canvas) => Texture.from(canvas),
  ) {
    this.heavy = new HeavyBurst(fx, () => this.tex());
  }

  ingest(records: FxRecord[], now: number, env: HitFxEnv): void {
    // Headings and blown-off parts are per drain: nothing of an earlier drain is reused.
    this.hitTank.fill(-1);
    this.hitNext = 0;
    this.blownCount = 0;
    for (let i = 0; i < records.length; i++) {
      const rec = records[i]!;
      if (rec.kind === 'hit') this.noteHit(rec);
      else if (rec.kind === 'degrade' || rec.kind === 'remove') this.blowOff(rec, now, env);
      else if (rec.kind === 'pop') this.popTank(rec, now, env);
      else if (rec.kind === 'burst') this.heavy.burst(rec, now, env);
      // 'beam' belongs to step 10.
    }
    // The flashes go last: they are the newest items of this frame, so the budget's
    // oldest-first eviction takes older effects before a fresh contact flash.
    for (let i = 0; i < records.length; i++) {
      const rec = records[i]!;
      if (rec.kind === 'hit') this.flash(rec, now, env);
    }
  }

  destroy(): void {
    const t = this.textures;
    if (t) for (const texture of [t.ring, t.drop, t.glowCore, t.glowSoft]) texture.destroy(true);
    this.textures = undefined;
  }

  private tex() {
    return (this.textures ??= {
      ring: this.makeTexture(bakeRing()),
      drop: this.makeTexture(bakeDrop()),
      glowCore: this.makeTexture(bakeGlowCore()),
      glowSoft: this.makeTexture(bakeGlowSoft()),
    });
  }

  private noteHit(rec: FxRecord) {
    const at = this.hitNext;
    this.hitNext = (at + 1) % LAST_HITS;
    this.hitTank[at] = rec.tankId;
    this.hitPart[at] = rec.part ?? '';
    // The record's heading is in degrees (the projectile's); everything here is in radians.
    this.hitAngle[at] = (rec.angle * Math.PI) / 180;
  }

  /** Item 1: soft white core, bloom and a thin ring at the contact. */
  private flash(rec: FxRecord, now: number, env: HitFxEnv) {
    const t = this.tex(),
      wL = env.light,
      R = flashBase(rec.part ? env.partRadius(rec.tankId, rec.part) : 0, rec.size);
    if (R <= 0) return;
    const r0 = flashRadius(R, 0),
      r1 = flashRadius(R, FLASH_END),
      blend = flashBlend(wL),
      life = FLASH_END * HIT_MS,
      hint = hintColor(wL);
    const bloom = mixColor(hint, 0xcdeef7, 0.62 * wL);
    this.put(t.glowSoft, rec, rec.x, rec.y, 0, 0, 0);
    this.size((r0 * 2) / 64, (r1 * 2) / 64);
    this.look(0.55, 0, life, 0, blend, bloom, 'rings');
    this.fx.spawnSprite(this.scratch, now);
    this.put(t.glowCore, rec, rec.x, rec.y, 0, 0, 0);
    this.size((r0 * 2) / 64, (r1 * 2) / 64);
    this.look(1, 0, life, 0, blend, 0xffffff, 'rings');
    this.fx.spawnSprite(this.scratch, now);
    if (hintShare(wL) < 1) {
      this.put(t.ring, rec, rec.x, rec.y, 0, 0, 0);
      this.size(r0 / RING_TEX_R, r1 / RING_TEX_R);
      this.look(paleAlpha(1, wL), 0, life, 0, blend, PALE_AQUA, 'rings');
      this.fx.spawnSprite(this.scratch, now);
    }
    this.put(t.ring, rec, rec.x, rec.y, 0, 0, 0);
    this.size(r0 / RING_TEX_R, r1 / RING_TEX_R);
    this.look(hintAlpha(1, wL), 0, life, 0, blend, hint, 'rings');
    this.fx.spawnSprite(this.scratch, now);
  }

  /** The heading of a blow-off (the way the hit travelled): the record's, the last hit's, else away from the tank. */
  private heading(rec: FxRecord, env: HitFxEnv): number {
    if (rec.angle !== 0) return (rec.angle * Math.PI) / 180;
    const part = rec.part ?? '';
    // Newest first: a hit on the same part, else the last hit on any part of the same tank.
    let tankHit = -1;
    for (let n = 0; n < LAST_HITS; n++) {
      const at = (this.hitNext - 1 - n + 2 * LAST_HITS) % LAST_HITS;
      if (this.hitTank[at] !== rec.tankId) continue;
      if (this.hitPart[at] === part) return this.hitAngle[at]!;
      if (tankHit < 0) tankHit = at;
    }
    if (tankHit >= 0) return this.hitAngle[tankHit]!;
    if (env.center(rec.tankId, this.centre)) {
      const dx = rec.x - this.centre.x,
        dy = rec.y - this.centre.y;
      if (dx !== 0 || dy !== 0) return Math.atan2(dy, dx) + Math.PI;
    }
    return 0;
  }

  /** Items 3 and 4: seven bubbles blown off, fine droplets, and pop rings for three of the bubbles. */
  private blowOff(rec: FxRecord, now: number, env: HitFxEnv) {
    // A repeat degrade of the same part in one drain blows off once.
    const part = rec.part ?? '';
    for (let n = 0; n < this.blownCount; n++)
      if (this.blownTank[n] === rec.tankId && this.blownPart[n] === part) return;
    if (this.blownCount < BLOWN_MAX) {
      this.blownTank[this.blownCount] = rec.tankId;
      this.blownPart[this.blownCount++] = part;
    }
    const R = rec.size > 0 ? rec.size : 12,
      unit = R / MOCK_RADIUS,
      // The mock's tank is 62 px; a degraded part is far smaller, so the bubbles are drawn bigger and
      // travel further than a plain scale gives, or they read as specks.
      reach = unit * BLOW_REACH,
      heading = this.heading(rec, env),
      frames = env.frames(rec.tankId);
    if (frames) {
      for (let i = 0; i < BLOW_COUNT; i++) {
        const ang = heading + BLOW_ANGLE[i]!,
          r = Math.max(BLOW_MIN_R, BLOW_R[i]! * unit * BLOW_GROW),
          sizeClass = sizeClassFor(r * 1.1),
          body = frames.body[sizeClass];
        if (!body) continue;
        const bake = DEWDROP_SIZE_CLASSES[sizeClass]!,
          cos = Math.cos(ang),
          sin = Math.sin(ang),
          d3 = BLOW_D3[i]!,
          d4 = BLOW_D4[i]!,
          popped = isPopped(i);
        this.bubbleSegment(body, rec, now, cos, sin, BLOW_START, BLOW_MID, d3, d4, reach, r / bake);
        this.bubbleSegment(
          body,
          rec,
          now,
          cos,
          sin,
          BLOW_MID,
          popped ? POP_START : POP_END,
          d3,
          d4,
          reach,
          r / bake,
        );
        if (popped) {
          const d = blowDistance(POP_START, d3, d4, reach);
          this.popRing(rec, rec.x + cos * d, rec.y + sin * d, r, POP_START * HIT_MS, now, env);
        } else this.bubbleSegment(body, rec, now, cos, sin, POP_END, 1, d3, d4, reach, r / bake);
      }
    }
    this.droplets(rec, now, env, heading + Math.PI, DROP_SPREAD, unit);
  }

  /** One linear stretch of a blown-off bubble, from age `a0` to `a1`: position, size and alpha by the curves. */
  private bubbleSegment(
    body: Texture,
    rec: FxRecord,
    now: number,
    cos: number,
    sin: number,
    a0: number,
    a1: number,
    d3: number,
    d4: number,
    unit: number,
    scale: number,
  ) {
    const dist0 = blowDistance(a0, d3, d4, unit),
      dist1 = blowDistance(a1, d3, d4, unit),
      life = (a1 - a0) * HIT_MS,
      speed = ((dist1 - dist0) / life) * 1000;
    this.put(body, rec, rec.x + cos * dist0, rec.y + sin * dist0, cos * speed, sin * speed, 0);
    this.size(scale * blowSize(a0), scale * blowSize(a1));
    this.look(blowAlpha(a0), blowAlpha(a1), life, a0 * HIT_MS, 'normal', 0xffffff, 'particles');
    this.fx.spawnSprite(this.scratch, now);
  }

  /** Fine glow dots spraying along `dir` +- spread / 2 (a full circle for the tank pop). */
  private droplets(
    rec: FxRecord,
    now: number,
    env: HitFxEnv,
    dir: number,
    spread: number,
    unit: number,
  ) {
    const t = this.tex(),
      wL = env.light,
      rnd = fxRandom(fxSeed(rec.tankId, rec.part, this.batch++)),
      dark = wL < 0.5;
    for (let i = 0; i < DROP_COUNT; i++) {
      const a = dir + (rnd() - 0.5) * spread,
        dist = (DROP_D0 + rnd() * (DROP_D1 - DROP_D0)) * Math.max(unit, 0.25),
        speed = (dist / DROP_MS) * 1000,
        r = DROP_R_MIN + rnd() * (DROP_R_MAX - DROP_R_MIN),
        s = (r * 2.4) / DROP_TEX,
        glow = 0.55 + 0.45 * rnd();
      this.put(t.drop, rec, rec.x, rec.y, Math.cos(a) * speed, Math.sin(a) * speed, 0);
      this.size(s, s * 0.7);
      this.look(
        dark ? 0.55 * glow : 0.35,
        0,
        DROP_MS,
        0.3 * HIT_MS,
        dark ? 'add' : 'normal',
        dark ? particleColor(i, wL) : 0xffffff,
        'particles',
      );
      this.fx.spawnSprite(this.scratch, now);
    }
  }

  /** Item 4: a ring (pale over hint, round-8 rule) growing from `max(r, 11) * 1.1` and 14 dots around it. */
  private popRing(
    rec: FxRecord,
    x: number,
    y: number,
    r: number,
    delayMs: number,
    now: number,
    env: HitFxEnv,
  ) {
    const t = this.tex(),
      wL = env.light,
      R0 = popRadius(r, 0),
      R1 = popRadius(r, 1);
    if (hintShare(wL) < 1) {
      this.put(t.ring, rec, x, y, 0, 0, 0);
      this.size(R0 / RING_TEX_R, R1 / RING_TEX_R);
      this.look(paleAlpha(popAlpha(0), wL), 0, POP_MS, delayMs, 'add', PALE_AQUA, 'rings');
      this.fx.spawnSprite(this.scratch, now);
    }
    this.put(t.ring, rec, x, y, 0, 0, 0);
    this.size(R0 / RING_TEX_R, R1 / RING_TEX_R);
    this.look(hintAlpha(popAlpha(0), wL), 0, POP_MS, delayMs, 'add', hintColor(wL), 'rings');
    this.fx.spawnSprite(this.scratch, now);
    for (let n = 0; n < POP_DOTS; n++) {
      const a = (n / POP_DOTS) * TAU + 0.3,
        d0 = popDotDistance(R0, 0, n),
        d1 = popDotDistance(R1, 1, n),
        speed = ((d1 - d0) / POP_MS) * 1000,
        s = ((1.4 + (n % 3) * 0.7) * 2.4) / DROP_TEX,
        cos = Math.cos(a),
        sin = Math.sin(a),
        pale = hintShare(wL) < 1 && n % 2 === 1;
      this.put(t.drop, rec, x + cos * d0, y + sin * d0, cos * speed, sin * speed, 0);
      this.size(s, s);
      this.look(
        popDotAlpha(0, n, wL),
        0,
        POP_MS,
        delayMs,
        'add',
        pale ? PALE_AQUA : particleColor(n, wL),
        'particles',
      );
      this.fx.spawnSprite(this.scratch, now);
    }
  }

  /** The whole tank pops: one pop ring at the tank, sized by the record, and droplets all round. */
  private popTank(rec: FxRecord, now: number, env: HitFxEnv) {
    const base = rec.size > 0 ? rec.size : 12;
    this.popRing(rec, rec.x, rec.y, base, 0, now, env);
    this.droplets(rec, now, env, 0, TAU, base / MOCK_RADIUS);
  }

  private put(
    texture: Texture,
    rec: FxRecord,
    x: number,
    y: number,
    vx: number,
    vy: number,
    rotation: number,
  ) {
    const s = this.scratch;
    s.texture = texture;
    s.field = rec.field;
    s.x = x;
    s.y = y;
    s.vx = vx;
    s.vy = vy;
    s.rotation = rotation;
    s.key = undefined;
    s.easeAlpha = false;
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
    delayMs: number,
    blend: 'add' | 'normal',
    tint: number,
    pool: 'rings' | 'particles',
  ) {
    const s = this.scratch;
    s.alpha0 = alpha0;
    s.alpha1 = alpha1;
    s.life = life;
    s.delayMs = delayMs;
    s.blend = blend;
    s.tint = tint;
    s.pool = pool;
  }
}
