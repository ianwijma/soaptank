/**
 * A pooled layer of Dewdrop bubbles for things that are not tanks (art plan step 6): normal shots,
 * their trails and growth bubbles. Every bubble is a body sprite and, when asked, a film sprite
 * from the shared atlas. All bodies are drawn first, then all films (plan section 3), so the
 * whole layer batches. The films are never rotated: the light is fixed in the world. Plain
 * Sprites, no filters. New look only.
 */
import { Container, Sprite, Texture } from 'pixi.js';
import type { DewdropFrames } from './dewdrop-atlas';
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
   * One bubble of `radius` in this layer's space at (x, y). The size class follows what the screen
   * shows: the radius, this layer's matrix on the stage and the stage's `resolution`. The sprites
   * are baked at the class's radius, so the scale is the ratio of the two.
   */
  bubble(
    frames: DewdropFrames<Texture>,
    x: number,
    y: number,
    radius: number,
    alpha: number,
    withFilm: boolean,
    resolution: number,
  ) {
    const above = this.container.worldTransform;
    const { sizeClass, bake } = bubbleClass(radius * Math.hypot(above.a, above.b) * resolution);
    const scale = radius / bake;
    const body = this.take(this.bodyPool, this.bodiesUsed++, this.bodies);
    body.texture = frames.body[sizeClass]!;
    body.position.set(x, y);
    body.scale.set(scale);
    body.alpha = alpha;
    if (!withFilm) return;
    const film = this.take(this.filmPool, this.filmsUsed++, this.films);
    film.texture = frames.film[sizeClass]!;
    film.position.set(x, y);
    film.scale.set(scale);
    film.alpha = alpha;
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
