/**
 * A pooled layer of Dewdrop drops for things that are not tanks (art plan step 6): normal shots,
 * their trails and growth bubbles. Every drop is a baked drop sprite (`dewdrop-drops.ts`) and, when
 * asked, a film sprite from the shared atlas. All drops are drawn first, then all films (plan section 3), so the
 * whole layer batches. The films are never rotated: the light is fixed in the world. Plain
 * Sprites, no filters. New look only.
 */
import { Container, Sprite, Texture } from 'pixi.js';
import type { DewdropFrames } from './dewdrop-atlas';
import { DROP_SIZE_CLASSES, dropClassFor, type DropFrames } from './dewdrop-drops';
import { bubbleClass } from './dewdrop-tank';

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
    const above = this.container.worldTransform,
      pixels = Math.hypot(above.a, above.b) * resolution;
    const dropClass = dropClassFor(radius * pixels);
    const body = this.take(this.bodyPool, this.bodiesUsed++, this.bodies);
    body.texture = drops.drop[dropClass]!;
    body.position.set(x, y);
    body.scale.set(radius / DROP_SIZE_CLASSES[dropClass]!);
    body.alpha = alpha;
    if (!film) return;
    const { sizeClass, bake } = bubbleClass(filmRadius * pixels);
    const sprite = this.take(this.filmPool, this.filmsUsed++, this.films);
    sprite.texture = film.film[sizeClass]!;
    sprite.position.set(x, y);
    sprite.scale.set(filmRadius / bake);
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
