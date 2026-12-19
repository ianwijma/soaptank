// Route A of the photoreal test (decision 250): the baked film. Per bubble two sprites from the
// bubble atlas, `film-{blue|pink}-<class>` (the faint body tint) and `rim-{blue|pink}-<class>` (rim
// and highlights), scaled from the smallest class that is at least the bubble's radius in device
// pixels. It is the fallback: no WebGL2, a shader that does not compile, or `film=sprite`. It
// takes the same hook as route B and the same film layer; there is no lens and no shared wall.
//
// All films are drawn first and all rims after them, so no body covers a neighbour's rim. The
// light stays fixed in the world: the layer is never turned. The world light dims the rim and
// the body towards the abyss, as route B does.

import { Container, Matrix, Sprite } from 'pixi.js';
import { renderTimeMs } from '../render-clock';
import { spriteLinear } from './dent';
import { FilmMotion, SHAPE_FLOATS } from './film-motion';
import { wallPress } from './press';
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
import { CollarLayer, GunAnchors, GunArtFilter, GunRingLayer } from './collars';
import { GunLive } from './gun-live';
import { PopSpriteLayer } from './pop-layer';
import { filmClass, type FilmAtlas } from './film-atlas';
import { TINT_ENEMY, TINT_PINATA, TINT_PLAYER, tintOf } from './film-data';

/** The film body's alpha in light water and in the abyss. */
const BODY_ALPHA = { light: 1, deep: 0.55 };
/** The rim's alpha in light water and in the abyss. */
const RIM_ALPHA = { light: 1, deep: 0.7 };
/** The enemies' body: it does not dim with depth. */
const WARM_ALPHA = { light: 1, deep: 1 };
/** The own bubble's and the enemies' rim: it does not dim with depth. */
const OWN_RIM_ALPHA = { light: 1, deep: 1 };

/** What the blue film sprites are multiplied with for the piñata (decisions 240 and 242): green. */
export const PINATA_SPRITE_TINT = 0x55ff40;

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
  /** The bubble of each weapon part that carries its gun stays the same (decision 235). */
  private readonly artAnchors = new GunAnchors();
  private readonly anchors = new GunAnchors();
  private readonly gunArt = new GunArtFilter(this.artAnchors);
  private readonly bodyPool: Sprite[] = [];
  private readonly rimPool: Sprite[] = [];
  private used = 0;
  private atlas: FilmAtlas | null = null;
  private light = 1;

  /** The wobble and dents (`film-motion.ts`): here only as an offset and a squash of the sprite. */
  readonly motion: FilmMotion;
  /** Which sprite pair was last placed with a squash (so it is put straight again after it). */
  private readonly bent: boolean[] = [];
  private readonly squash = { a: 1, b: 0, c: 0, d: 1 };
  private readonly matrix = new Matrix();

  /** The guns drawn under the film (`gun-live.ts`); the renderer module owns and frees it. */
  private readonly live: GunLive;

  constructor(
    private readonly resolution: () => number,
    motion = new FilmMotion(),
    live = new GunLive('ring'),
  ) {
    this.motion = motion;
    this.live = live;
    this.collars = new CollarLayer(resolution);
    this.rings = new GunRingLayer(resolution);
    this.root.addChild(
      this.rings.root,
      this.bodies,
      this.rims,
      this.live.root,
      this.popLayer.root,
      this.collars.root,
    );
  }

  /** The droplets, tiny bubbles and loose guns of the pops (package 6), as sprites. */
  private readonly popLayer: PopSpriteLayer = new PopSpriteLayer(() => this.resolution());

  noteHit(tank: FilmTank, partIndex: number, angleRad: number, now: number) {
    this.motion.noteHit(tank, partIndex, angleRad, now);
  }

  impulse(uid: number, partIndex: number, dx: number, dy: number, swell = 0) {
    this.motion.impulse(uid, partIndex, dx, dy, swell);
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
    this.live.setLight(light);
  }

  beginFrame() {
    this.used = 0;
    this.motion.beginFrame();
    this.collars.begin();
    this.rings.begin();
    this.live.begin();
    this.popLayer.begin();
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
    // Where a gun model is drawn, the old gun art's small bubbles of its part are left out.
    this.artAnchors.use(tank);
    this.anchors.use(tank);
    const art = this.gunArt.apply(circles, count, (type) => this.live.modelDrawn(type));
    circles = art.circles;
    count = art.count;
    // Popping (package 6): a simpler pop here, the bubble swells and fades; the droplets and tiny
    // bubbles are sprites. `all` counts the ghosts too; the gun layers get the first `count`.
    const popped = this.motion.popTank(tank, matrix, circles, count, renderTimeMs(), gunRings);
    circles = popped.circles;
    const all = popped.count,
      popState = popped.pop;
    count = popped.shown;
    const unshaped = circles;
    const shaped = this.motion.shape(tank, matrix, circles, all, renderTimeMs());
    wallPress.noteBody(
      matrix,
      shaped.circles,
      count,
      tank.side === 'player',
      this.motion.rules.dent,
    );
    circles = shaped.circles;
    const shapes = shaped.shapes;
    const tint = tintOf(tank),
      // The piñata has no baked green frames: it takes the blue ones, multiplied to green.
      side = tint === TINT_ENEMY ? 'pink' : 'blue',
      warm = tint !== TINT_PLAYER,
      spriteTint = tint === TINT_PINATA ? PINATA_SPRITE_TINT : 0xffffff,
      scale = Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c)),
      // Enemies keep their warm pink at depth (decision 211), the piñata its green: body and rim
      // do not dim.
      bodyAlpha = lightAlpha(warm ? WARM_ALPHA : BODY_ALPHA, this.light),
      // The own bubble keeps its full rim in the abyss, so it stays easy to find there.
      rimAlpha = lightAlpha(tank.side === 'player' || warm ? OWN_RIM_ALPHA : RIM_ALPHA, this.light);
    for (let i = 0; i < all; i++) {
      const o = i * FILM_STRIDE,
        x = circles[o + FILM_X]!,
        y = circles[o + FILM_Y]!,
        r = circles[o + FILM_R]! * scale,
        sizeClass = filmClass(r * this.resolution()),
        body = atlas.frame(`film-${side}-${sizeClass}`),
        rim = atlas.frame(`rim-${side}-${sizeClass}`);
      if (!body || !rim) continue;
      const k = this.used++,
        a = circles[o + FILM_ALPHA]! * (popState ? 1 - popState[i * 4 + 1]! : 1),
        px = matrix.a * x + matrix.c * y + matrix.tx,
        py = matrix.b * x + matrix.d * y + matrix.ty;
      const bodySprite = (this.bodyPool[k] ??= this.newSprite(this.bodies)),
        rimSprite = (this.rimPool[k] ??= this.newSprite(this.rims));
      bodySprite.texture = body.texture;
      rimSprite.texture = rim.texture;
      const o4 = i * SHAPE_FLOATS,
        bend =
          shapes !== null && (shapes[o4] !== 0 || shapes[o4 + 1] !== 0 || shapes[o4 + 3] !== 0);
      if (bend) {
        // The wobble's oval and a dent: the sprite is stretched like the shader stretches the edge.
        const lin = spriteLinear(
          shapes[o4]!,
          shapes[o4 + 1]!,
          shapes[o4 + 2]!,
          shapes[o4 + 3]!,
          this.squash,
        );
        for (const [sprite, frame] of [
          [bodySprite, body],
          [rimSprite, rim],
        ] as const) {
          const s = r / frame.r;
          this.matrix.set(lin.a * s, lin.b * s, lin.c * s, lin.d * s, px, py);
          sprite.setFromMatrix(this.matrix);
        }
        this.bent[k] = true;
      } else {
        if (this.bent[k]) {
          this.bent[k] = false;
          for (const sprite of [bodySprite, rimSprite]) {
            sprite.rotation = 0;
            sprite.skew.set(0, 0);
          }
        }
        bodySprite.position.set(px, py);
        rimSprite.position.set(px, py);
        bodySprite.scale.set(r / body.r);
        rimSprite.scale.set(r / rim.r);
      }
      bodySprite.tint = rimSprite.tint = spriteTint;
      bodySprite.alpha = bodyAlpha * a;
      rimSprite.alpha = rimAlpha * a;
      bodySprite.visible = rimSprite.visible = true;
    }
    this.collars.addTank(atlas, matrix, circles, count, this.anchors);
    // A gun with a model (live or its sprite) stands in for its ring.
    const covered = this.live.addTank(tank, matrix, circles, count, unshaped, this.anchors);
    this.rings.addTank(gunRings, matrix, circles, count, covered);
  }

  endFrame() {
    this.rings.end();
    this.popLayer.end(this.motion.pops.fx, this.atlas, this.live);
    this.live.end();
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
