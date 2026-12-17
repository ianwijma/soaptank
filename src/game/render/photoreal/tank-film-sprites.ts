// Route A of the photoreal test (decision 194): the baked film. Per bubble two sprites from the
// bubble atlas, `film-{blue|pink}-<class>` (the faint body tint) and `rim-{blue|pink}-<class>` (rim
// and highlights), scaled from the smallest class that is at least the bubble's radius in device
// pixels. It is the fallback: no WebGL2, a shader that does not compile, or `film=sprite`. It
// takes the same hook as route B and the same film layer; there is no lens and no shared wall.
//
// All films are drawn first and all rims after them, so no body covers a neighbour's rim. The
// light stays fixed in the world: the layer is never turned. The world light dims the rim and
// the body towards the abyss, as route B does.

import { Container, Sprite } from 'pixi.js';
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
import { CollarLayer, GunRingLayer } from './collars';
import { filmClass, type FilmAtlas } from './film-atlas';

/** The film body's alpha in light water and in the abyss. */
const BODY_ALPHA = { light: 1, deep: 0.55 };
/** The rim's alpha in light water and in the abyss. */
const RIM_ALPHA = { light: 1, deep: 0.7 };
/** The enemies' body: it does not dim with depth. */
const WARM_ALPHA = { light: 1, deep: 1 };
/** The own bubble's and the enemies' rim: it does not dim with depth. */
const OWN_RIM_ALPHA = { light: 1, deep: 1 };

/** `deep` at light 0, `light` at light 1. */
export function lightAlpha(range: { light: number; deep: number }, light: number): number {
  const t = Math.max(0, Math.min(1, light));
  return range.deep + (range.light - range.deep) * t;
}

export class SpriteFilm implements TankFilmHook {
  /** The film layer's contents: all bodies, then all rims, then the gun collars. */
  readonly root = new Container();
  private readonly bodies = new Container();
  private readonly rims = new Container();
  private readonly collars: CollarLayer;
  private readonly rings: GunRingLayer;
  private readonly bodyPool: Sprite[] = [];
  private readonly rimPool: Sprite[] = [];
  private used = 0;
  private atlas: FilmAtlas | null = null;
  private light = 1;

  constructor(private readonly resolution: () => number) {
    this.collars = new CollarLayer(resolution);
    this.rings = new GunRingLayer(resolution);
    this.root.addChild(this.rings.root, this.bodies, this.rims, this.collars.root);
  }

  /** The film draws once the atlas is in; until then the tanks keep today's bubbles. */
  get active() {
    return this.atlas !== null;
  }

  setAtlas(atlas: FilmAtlas | null) {
    this.atlas = atlas;
  }

  /** Once per draw, before the tanks. */
  setLight(light: number) {
    this.light = light;
  }

  beginFrame() {
    this.used = 0;
    this.collars.begin();
    this.rings.begin();
  }

  drawTank(
    tank: FilmTank,
    matrix: FilmMatrix,
    circles: Float64Array,
    count: number,
    gunRings?: GunRings,
  ) {
    const atlas = this.atlas;
    if (!atlas) return;
    const side = tank.side === 'enemy' ? 'pink' : 'blue',
      scale = Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c)),
      // Enemies keep their warm pink at depth (decision 177): body and rim do not dim.
      bodyAlpha = lightAlpha(side === 'pink' ? WARM_ALPHA : BODY_ALPHA, this.light),
      // The own bubble keeps its full rim in the abyss, so it stays easy to find there.
      rimAlpha = lightAlpha(
        tank.side === 'player' || side === 'pink' ? OWN_RIM_ALPHA : RIM_ALPHA,
        this.light,
      );
    for (let i = 0; i < count; i++) {
      const o = i * FILM_STRIDE,
        x = circles[o + FILM_X]!,
        y = circles[o + FILM_Y]!,
        r = circles[o + FILM_R]! * scale,
        sizeClass = filmClass(r * this.resolution()),
        body = atlas.frame(`film-${side}-${sizeClass}`),
        rim = atlas.frame(`rim-${side}-${sizeClass}`);
      if (!body || !rim) continue;
      const k = this.used++,
        a = circles[o + FILM_ALPHA]!,
        px = matrix.a * x + matrix.c * y + matrix.tx,
        py = matrix.b * x + matrix.d * y + matrix.ty;
      const bodySprite = (this.bodyPool[k] ??= this.newSprite(this.bodies)),
        rimSprite = (this.rimPool[k] ??= this.newSprite(this.rims));
      bodySprite.texture = body.texture;
      rimSprite.texture = rim.texture;
      bodySprite.position.set(px, py);
      rimSprite.position.set(px, py);
      bodySprite.scale.set(r / body.r);
      rimSprite.scale.set(r / rim.r);
      bodySprite.alpha = bodyAlpha * a;
      rimSprite.alpha = rimAlpha * a;
      bodySprite.visible = rimSprite.visible = true;
    }
    this.collars.addTank(atlas, matrix, circles, count);
    this.rings.addTank(gunRings, matrix, circles, count);
  }

  endFrame() {
    this.rings.end();
    for (let k = this.used; k < this.bodyPool.length; k++)
      this.bodyPool[k]!.visible = this.rimPool[k]!.visible = false;
    this.collars.end();
  }

  private newSprite(layer: Container) {
    const sprite = new Sprite();
    sprite.anchor.set(0.5);
    layer.addChild(sprite);
    return sprite;
  }

  destroy() {
    this.root.destroy({ children: true });
    this.bodyPool.length = this.rimPool.length = 0;
  }
}
