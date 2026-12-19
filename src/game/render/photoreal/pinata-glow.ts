// The piñata's glow in the photoreal look (decisions 240 and 242): its bubbles are green and glow,
// so the player sees it is special. Each bubble of the piñata gets a soft additive green halo under
// the film; the halo pulses slowly. The pulse follows the simulation's frame counter, never the
// wall clock; with reduced motion or Efficiency Mode the glow is steady. Render only: the tanks
// are read, never changed. Reuses the pickup glow's radial gradient (`pickup-glow.ts`).

import { Container, Sprite, Texture } from 'pixi.js';
import {
  FILM_ALPHA,
  FILM_R,
  FILM_STRIDE,
  FILM_X,
  FILM_Y,
  type FilmMatrix,
  type FilmTank,
  type GunRings,
  type TankFilmHook,
} from '../tank-film-hook';
import { gradientTexture } from './pickup-glow';

/** The halo's colour (the growth bubble's glow green, `growth-colors.ts`). */
export const PINATA_GLOW_TINT = 0x9dff35;
/** The halo reaches this many times the bubble's drawn radius. */
export const PINATA_GLOW_REACH = 2.1;
/** One pulse lasts this many simulation frames. */
export const PINATA_PULSE_FRAMES = 96;
/** The halo's alpha at the bottom and the top of the pulse, and when steady. */
export const PINATA_GLOW_LOW = 0.32;
export const PINATA_GLOW_HIGH = 0.62;
export const PINATA_GLOW_STEADY = 0.5;

/**
 * The halo's alpha (per bubble, before the bubble's own visibility) at a simulation frame. Steady
 * (reduced motion, Efficiency Mode) is one fixed value between the pulse's ends.
 */
export function pinataGlowAlpha(frame: number, steady: boolean): number {
  if (steady) return PINATA_GLOW_STEADY;
  const phase = (Math.max(0, frame) % PINATA_PULSE_FRAMES) / PINATA_PULSE_FRAMES;
  const wave = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
  return PINATA_GLOW_LOW + (PINATA_GLOW_HIGH - PINATA_GLOW_LOW) * wave;
}

export class PinataGlow {
  /** Goes into the film layer, under the film. */
  readonly layer = new Container();
  private texture: Texture | null = null;
  private readonly pool: Sprite[] = [];
  private used = 0;
  private frame = 0;
  private steady = false;

  constructor() {
    this.layer.eventMode = 'none';
  }

  /** Once per draw: the simulation's frame counter, and whether the glow holds still. */
  setFrame(frame: number, steady: boolean) {
    this.frame = frame;
    this.steady = steady;
  }

  private glowTexture() {
    return (this.texture ??= gradientTexture(64, 64, (g) => {
      const fill = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      fill.addColorStop(0, 'rgba(255,255,255,0.9)');
      fill.addColorStop(0.35, 'rgba(255,255,255,0.5)');
      fill.addColorStop(0.7, 'rgba(255,255,255,0.14)');
      fill.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = fill;
      g.fillRect(0, 0, 64, 64);
    }));
  }

  begin() {
    this.used = 0;
  }

  /** One piñata: a halo behind each of its `count` bubbles. */
  add(matrix: FilmMatrix, circles: Float64Array, count: number) {
    const scale = Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c)),
      alpha = pinataGlowAlpha(this.frame, this.steady),
      texture = this.glowTexture();
    for (let i = 0; i < count; i++) {
      const o = i * FILM_STRIDE,
        visible = circles[o + FILM_ALPHA]!;
      if (visible <= 0) continue;
      const x = circles[o + FILM_X]!,
        y = circles[o + FILM_Y]!;
      const sprite = (this.pool[this.used] ??= this.newSprite(texture));
      this.used++;
      sprite.visible = true;
      sprite.position.set(
        matrix.a * x + matrix.c * y + matrix.tx,
        matrix.b * x + matrix.d * y + matrix.ty,
      );
      sprite.width = sprite.height = circles[o + FILM_R]! * scale * PINATA_GLOW_REACH * 2;
      sprite.alpha = alpha * visible;
    }
  }

  end() {
    for (let i = this.used; i < this.pool.length; i++) this.pool[i]!.visible = false;
  }

  private newSprite(texture: Texture) {
    const sprite = new Sprite(texture);
    sprite.anchor.set(0.5);
    sprite.blendMode = 'add';
    sprite.tint = PINATA_GLOW_TINT;
    this.layer.addChild(sprite);
    return sprite;
  }

  /** The layer goes with the film layer it sits in; this frees the texture. */
  destroy() {
    this.texture?.destroy(true);
    this.texture = null;
    this.pool.length = 0;
  }
}

/**
 * The film hook with the glow: every call goes to `inner`, and a piñata's bubbles also get their
 * halo. The tank views and the film layer see one hook.
 */
export function withPinataGlow(inner: TankFilmHook, glow: PinataGlow): TankFilmHook {
  const hook: TankFilmHook = {
    get active() {
      return inner.active;
    },
    beginFrame() {
      glow.begin();
      inner.beginFrame();
    },
    drawTank(
      tank: FilmTank,
      matrix: FilmMatrix,
      circles: Float64Array,
      count: number,
      rings?: GunRings,
    ) {
      if (tank.pinata === true) glow.add(matrix, circles, count);
      inner.drawTank(tank, matrix, circles, count, rings);
    },
    endFrame() {
      glow.end();
      inner.endFrame();
    },
  };
  if (inner.noteHit) hook.noteHit = (...args) => inner.noteHit!(...args);
  if (inner.impulse) hook.impulse = (...args) => inner.impulse!(...args);
  return hook;
}
