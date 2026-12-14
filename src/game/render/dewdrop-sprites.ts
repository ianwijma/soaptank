/**
 * A pooled layer of Dewdrop drops for things that are not tanks (art plan step 6): normal shots,
 * their trails and growth bubbles. Every drop is a baked drop sprite (`dewdrop-drops.ts`) and, when
 * asked, a film sprite from the shared atlas. All drops are drawn first, then all films (plan section 3), so the
 * whole layer batches. The films are never rotated: the light is fixed in the world. Plain
 * Sprites, no filters. New look only.
 */
import { Container, Matrix, Sprite, Texture } from 'pixi.js';
import type { DewdropFrames } from './dewdrop-atlas';
import { DROP_SIZE_CLASSES, dropClassFor, type DropFrames } from './dewdrop-drops';
import { bubbleClass } from './dewdrop-tank';

/** The least size in device pixels (radius) a drop is drawn at. */
export const MIN_DROP_PX = 1.5;

export class DewdropSpriteLayer {
  /** The bodies of this layer, under its films. */
  readonly bodies = new Container();
  /** The films of this layer, above all its bodies. */
  readonly films = new Container();
  /** The layer's two containers, for the owner to add to its parent. */
  readonly container = new Container();
  private readonly bodyPool: Sprite[] = [];
  private readonly filmPool: Sprite[] = [];
  private bodiesUsed = 0;
  private filmsUsed = 0;

  constructor() {
    this.container.addChild(this.bodies, this.films);
    this.container.eventMode = 'none';
  }

  private take(pool: Sprite[], used: number, layer: Container) {
    let sprite = pool[used];
    if (!sprite) {
      sprite = new Sprite(Texture.EMPTY);
      sprite.anchor.set(0.5);
      pool.push(sprite);
      layer.addChild(sprite);
    }
    sprite.visible = true;
    return sprite;
  }

  /** Starts a frame: every sprite is free again. */
  begin() {
    this.bodiesUsed = 0;
    this.filmsUsed = 0;
  }

  /**
   * One drop of `radius` in this layer's space at (x, y): a baked drop sprite and, with `film`, the
   * atlas film sprite on top at `filmRadius`. Each size class follows what the screen shows: the
   * radius, this layer's matrix on the stage and the stage's `resolution`. A sprite is baked at its
   * class's radius, so its scale is the ratio of the two.
   */
  drop(
    drops: DropFrames<Texture>,
    film: DewdropFrames<Texture> | null,
    x: number,
    y: number,
    radius: number,
    filmRadius: number,
    alpha: number,
    resolution: number,
  ) {
    this.ellipse(drops, film, x, y, radius, 0, 0, radius, filmRadius, alpha, resolution);
  }

  private readonly matrix = new Matrix();

  /**
   * One drop stretched to an ellipse (#164): the baked drop's two axes go to the half axes
   * (ux, uy) and (vx, vy) in this layer's space, so the turn and skew of the classic ellipse show.
   * The film stays round and unrotated, `filmRadius` big (0: the geometric mean of the two axes),
   * as the films of tank bubbles do. A drop under `MIN_DROP_PX` device pixels is drawn that big.
   */
  ellipse(
    drops: DropFrames<Texture>,
    film: DewdropFrames<Texture> | null,
    x: number,
    y: number,
    ux: number,
    uy: number,
    vx: number,
    vy: number,
    filmRadius: number,
    alpha: number,
    resolution: number,
  ) {
    const above = this.container.worldTransform,
      pixels = Math.hypot(above.a, above.b) * resolution;
    let mean = Math.sqrt(Math.abs(ux * vy - uy * vx));
    // The smallest drops stay visible: nothing is drawn under a pixel and a half across.
    const grow = mean * pixels < MIN_DROP_PX && mean > 0 ? MIN_DROP_PX / (mean * pixels) : 1;
    if (grow !== 1) {
      ux *= grow;
      uy *= grow;
      vx *= grow;
      vy *= grow;
      mean *= grow;
      filmRadius *= grow;
    }
    const dropClass = dropClassFor(mean * pixels),
      bake = DROP_SIZE_CLASSES[dropClass]!;
    const body = this.take(this.bodyPool, this.bodiesUsed++, this.bodies);
    body.texture = drops.drop[dropClass]!;
    body.setFromMatrix(this.matrix.set(ux / bake, uy / bake, vx / bake, vy / bake, x, y));
    body.alpha = alpha;
    if (!film) return;
    const round = filmRadius > 0 ? filmRadius : mean,
      { sizeClass, bake: filmBake } = bubbleClass(round * pixels);
    const sprite = this.take(this.filmPool, this.filmsUsed++, this.films);
    sprite.texture = film.film[sizeClass]!;
    sprite.rotation = 0;
    sprite.skew.set(0);
    sprite.position.set(x, y);
    sprite.scale.set(round / filmBake);
    sprite.alpha = alpha;
  }

  /** Ends a frame: sprites this frame did not use are hidden. */
  end() {
    for (let i = this.bodiesUsed; i < this.bodyPool.length; i++) this.bodyPool[i].visible = false;
    for (let i = this.filmsUsed; i < this.filmPool.length; i++) this.filmPool[i].visible = false;
  }

  /** Hides everything, as when the look changes away from the new one. */
  clear() {
    this.begin();
    this.end();
  }

  destroy() {
    // The textures belong to the atlas: only the sprites go.
    this.container.destroy({ children: true });
  }
}
