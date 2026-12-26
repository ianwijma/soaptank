// Route B of the photoreal test (decision 250): the live soap film. All bubbles of all tanks are
// drawn by ONE instanced draw call: a quad per bubble, its data in a float texture (`film-data.ts`),
// its look in `film-shader-source.ts`. The tank views hand their bubbles over through the hook
// (`tank-film-hook.ts`); each frame the data texture is filled from them and uploaded once.
//
// Instancing is real (Pixi 8 `Geometry.instanceCount`, drawn with `drawElementsInstanced`), not one
// mesh per tank: the shader reads its bubble by `gl_InstanceID`, so the geometry is one quad.
// The reef behind the film (for the lens) is the picture the reef layer already renders at half
// resolution once per frame (`reef.ts`), so no second pass is made.

import {
  BufferImageSource,
  Container,
  Geometry,
  GlProgram,
  Mesh,
  Shader,
  Texture,
  type TextureSource,
} from 'pixi.js';
import type { FilmMatrix, FilmTank, TankFilmHook } from '../tank-film-hook';
import {
  FILM_FLOATS,
  FILM_TEXELS,
  MAX_FILM_BUBBLES,
  appendGuns,
  buildNeighbours,
  neighbourCacheFits,
  newNeighbourCache,
  packTank,
  tintOf,
  type NeighbourCache,
} from './film-data';
import { FILM_FRAGMENT, FILM_VERTEX, HALO_FRAGMENT, HALO_VERTEX } from './film-shader-source';
import { CollarLayer, GunArtFilter } from './collars';
import type { FilmAtlas } from './film-atlas';
import { FilmMotion } from './film-motion';
import { wallPress } from './press';
import { GunLive } from './gun-live';
import { ChargeLayer } from './cannon-charge-layer';
import { PopShaderLayer } from './pop-layer';
import { renderTimeMs } from '../render-clock';

// PROTOTYPE (status marking options, not decided): which marking the film draws for infected and
// sticky tanks. Set `window.__soaptankStatusLook` to 'a' or 'b'; unset draws none, as now.
const statusLook = () => {
  const look = (globalThis as { __soaptankStatusLook?: string }).__soaptankStatusLook ?? '';
  return look.length === 1 ? 'abcd'.indexOf(look) + 1 : 0;
};
/** 1 infected, 2 sticky (infected wins, as the old tint did). */
const markOf = (tank: FilmTank) =>
  (tank.status && tank.status.infect > 0 ? 1 : 0) + (tank.status && tank.status.sticky > 0 ? 2 : 0);

/** Reused for every tank. */
const chargeMotion = { boil: true, burst: true };

/** The first capacity of the data texture, in bubbles; it doubles when a frame needs more. */
const START_CAPACITY = 128;

/**
 * What the film lenses: the reef's own picture through its `filmBackdrop` getter. When there is no
 * getter, it gives nothing or the reef is hidden, the film gets `neutral` (a 1x1 picture) and the
 * lens is off, so the bubbles still draw, just without refraction.
 */
export function pickBackdrop<T>(
  reef: { filmBackdrop?: T | null; root: { visible: boolean } },
  neutral: T,
): { picture: T; lens: boolean } {
  const picture = typeof reef.filmBackdrop === 'undefined' ? null : reef.filmBackdrop;
  if (picture && reef.root.visible) return { picture, lens: true };
  return { picture: neutral, lens: false };
}

/**
 * Compiles and links the film shader once on `gl`, the way the driver will, and says whether it
 * works. Without it there is no photoreal layer.
 */
export function filmShaderWorks(gl: WebGL2RenderingContext): { ok: boolean; log: string } {
  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return shader;
  };
  const vertex = compile(gl.VERTEX_SHADER, FILM_VERTEX),
    fragment = compile(gl.FRAGMENT_SHADER, FILM_FRAGMENT);
  const program = gl.createProgram();
  let ok = false,
    log = 'no shader or program could be made';
  if (vertex && fragment && program) {
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    ok =
      !!gl.getShaderParameter(vertex, gl.COMPILE_STATUS) &&
      !!gl.getShaderParameter(fragment, gl.COMPILE_STATUS) &&
      !!gl.getProgramParameter(program, gl.LINK_STATUS);
    log = ok
      ? ''
      : [gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment), gl.getProgramInfoLog(program)]
          .filter(Boolean)
          .join(' | ');
  }
  if (program) gl.deleteProgram(program);
  if (vertex) gl.deleteShader(vertex);
  if (fragment) gl.deleteShader(fragment);
  return { ok, log };
}

/** What the film needs once per draw, from the scene. */
export interface FilmScene {
  /** The reef picture (the visible area at half resolution), or a neutral 1x1 one with no lens. */
  background: TextureSource;
  /** False when `background` is the neutral picture: the lens is then off. */
  lens: boolean;
  /** The layer's origin in the visible area's pixels, and the visible area's size. */
  rootX: number;
  rootY: number;
  width: number;
  height: number;
  /** The world light now, 1 in light water down to 0 in the abyss. */
  light: number;
  /** The film's time in seconds (its slow sheen); the clock when not given. */
  time?: number;
}

export class ShaderFilm implements TankFilmHook {
  /** The film layer's contents: the instanced bubbles, then the gun collars. */
  readonly root = new Container();
  private readonly collars: CollarLayer;
  /** The gun bubbles of this frame, kept apart until the end so they come after every body. */
  private guns = new Float32Array(0);
  private gunCount = 0;
  private readonly geometry = new Geometry({
    attributes: { aPosition: [-1, -1, 1, -1, 1, 1, -1, 1] },
    indexBuffer: [0, 1, 2, 0, 2, 3],
  });
  private readonly shader: Shader;
  private readonly mesh: Mesh<Geometry, Shader>;
  private readonly haloShader: Shader;
  private readonly halo: Mesh<Geometry, Shader>;
  private capacity = START_CAPACITY;
  private data = new Float32Array(START_CAPACITY * FILM_FLOATS);
  private source: BufferImageSource;
  private count = 0;
  private readonly caches = new WeakMap<FilmTank, NeighbourCache>();
  private atlas: FilmAtlas | null = null;
  private background: TextureSource | null = null;
  private ready = false;
  private destroyed = false;

  /** The wobble and dents (`film-motion.ts`); shared with the arena film's wall contact. */
  readonly motion: FilmMotion;

  /** The guns drawn under the film (`gun-live.ts`); the renderer module owns and frees it. */
  private readonly live: GunLive;

  constructor(resolution: () => number, motion = new FilmMotion(), live = new GunLive()) {
    this.motion = motion;
    this.live = live;
    this.collars = new CollarLayer(resolution);
    this.source = this.newSource();
    this.shader = new Shader({
      glProgram: GlProgram.from({
        vertex: FILM_VERTEX,
        fragment: FILM_FRAGMENT,
        name: 'photoreal-tank-film',
        preferredVertexPrecision: 'highp',
        preferredFragmentPrecision: 'highp',
      }),
      resources: {
        uData: this.source as TextureSource,
        uBg: Texture.EMPTY.source,
        filmUniforms: {
          uView: { value: new Float32Array([0, 0, 1, 1]), type: 'vec4<f32>' },
          uLook: { value: new Float32Array([1, 0, 0, 0]), type: 'vec4<f32>' },
        },
      },
    });
    this.mesh = new Mesh({ geometry: this.geometry, shader: this.shader });
    this.mesh.visible = false;
    // The film, then the live guns over it (the body's veil and lens must not tint the steel), the
    // collars on top.
    // PROTOTYPE: what a status marking puts in the water, under the film.
    this.haloShader = new Shader({
      glProgram: GlProgram.from({
        vertex: HALO_VERTEX,
        fragment: HALO_FRAGMENT,
        name: 'photoreal-status-halo',
        preferredVertexPrecision: 'highp',
        preferredFragmentPrecision: 'highp',
      }),
      resources: {
        uData: this.source as TextureSource,
        filmUniforms: this.shader.resources.filmUniforms,
      },
    });
    this.halo = new Mesh({ geometry: this.geometry, shader: this.haloShader });
    this.halo.visible = false;
    this.root.addChild(this.halo, this.mesh, this.live.root, this.popLayer.root, this.collars.root);
    this.root.addChild(this.charge.root);
  }

  /** The Massive Cannon's charge (decisions 298 and 302), over the guns. */
  private readonly charge: ChargeLayer = new ChargeLayer();

  /** For the game's own film: compile what is otherwise first needed in play. */
  warmUp() {
    this.charge.warmUp();
  }

  private readonly gunArt = new GunArtFilter();

  /** The droplets, tiny bubbles and loose guns of the pops (package 6). */
  private readonly popLayer: PopShaderLayer = new PopShaderLayer();
  private popLight = 1;

  /** The graphics memory of the film's data texture, in bytes (rgba32float). */
  get dataBytes() {
    return this.capacity * FILM_TEXELS * 16 + this.popLayer.dataBytes + this.charge.dataBytes;
  }

  private newSource() {
    return new BufferImageSource({
      resource: this.data,
      width: FILM_TEXELS,
      height: this.capacity,
      format: 'rgba32float',
      // The numbers are data, not colours: the alpha channel (the tint) must not multiply the rest.
      alphaMode: 'no-premultiply-alpha',
      scaleMode: 'nearest',
      autoGenerateMipmaps: false,
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge',
    });
  }

  get active() {
    return this.ready;
  }

  /** The gun collars come from the bubble atlas, when it is in. */
  setAtlas(atlas: FilmAtlas | null) {
    this.atlas = atlas;
  }

  /** Once per draw, before the tanks: the scene the film is drawn over. */
  setScene(scene: FilmScene) {
    // The scene is only set once the reef is in (`drawScene`): before that the film is not active.
    this.ready = true;
    this.live.setLight(scene.light);
    this.popLight = scene.light;
    this.live.setView(scene.rootX, scene.rootY, scene.width, scene.height);
    this.charge.batch.setView(scene.rootX, scene.rootY, scene.width, scene.height);
    if (scene.background !== this.background) {
      this.background = scene.background;
      this.shader.resources.uBg = scene.background;
    }
    const uniforms = this.shader.resources.filmUniforms;
    (uniforms.uniforms.uView as Float32Array).set([
      scene.rootX,
      scene.rootY,
      scene.width,
      scene.height,
    ]);
    (uniforms.uniforms.uLook as Float32Array).set([
      scene.light,
      scene.time ?? renderTimeMs() / 1000,
      scene.lens ? 1 : 0,
      statusLook(),
    ]);
    uniforms.update();
  }

  beginFrame() {
    this.count = 0;
    this.gunCount = 0;
    this.charge.batch.begin();
    this.motion.beginFrame();
    this.collars.begin();
    this.live.begin();
  }

  noteHit(tank: FilmTank, partIndex: number, angleRad: number, now: number) {
    this.motion.noteHit(tank, partIndex, angleRad, now);
  }

  impulse(uid: number, partIndex: number, dx: number, dy: number, swell = 0) {
    this.motion.impulse(uid, partIndex, dx, dy, swell);
  }

  drawTank(tank: FilmTank, matrix: FilmMatrix, circles: Float64Array, count: number) {
    // Where a gun model is drawn, the old gun art's small bubbles of its part are left out (drawing
    // only); the bubble that holds the gun and every other part's bubbles stay.
    const art = this.gunArt.apply(circles, count, (type) => this.live.hasModel(type));
    circles = art.circles;
    count = art.count;
    // Popping (package 6): the list with the popping and regrowing bubbles in it. `all` counts them
    // and the ghosts of gun bubbles; the gun layers get the first `count` (the guns that are there).
    const popped = this.motion.popTank(tank, matrix, circles, count, renderTimeMs());
    circles = popped.circles;
    const all = popped.count;
    count = popped.shown;
    if (all === 0 || this.count + this.gunCount >= MAX_FILM_BUBBLES) return;
    let cache = this.caches.get(tank);
    if (!cache) {
      cache = newNeighbourCache();
      this.caches.set(tank, cache);
    }
    // The neighbours come from the tank's own circles; the wobble moves them a few pixels.
    if (!neighbourCacheFits(cache, circles, all)) buildNeighbours(cache, circles, all);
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
    const tint = tintOf(tank);
    const mark = markOf(tank);
    this.live.addTank(tank, matrix, circles, count, unshaped);
    // The charge sits where the gun is: the same circles, so it turns, fades and goes with it.
    const { rules } = this.motion;
    chargeMotion.boil = rules.wobble;
    chargeMotion.burst = rules.dent;
    this.charge.batch.addTank(tank, matrix, circles, count, unshaped, chargeMotion);
    // Body bubbles go straight into the texture; gun bubbles wait in `guns` and are appended after
    // the last body at the end of the frame, so a gun is drawn above every body (instance order).
    this.reserve(this.count + cache.bodies);
    this.count += packTank(
      this.data,
      this.count,
      cache,
      tank.uid,
      tint,
      matrix,
      circles,
      all,
      false,
      MAX_FILM_BUBBLES - this.gunCount,
      shapes,
      popped.pop,
      mark,
    );
    if (cache.guns > 0) {
      const need = (this.gunCount + cache.guns) * FILM_FLOATS;
      if (need > this.guns.length) {
        const grown = new Float32Array(Math.max(need, this.guns.length * 2, 16 * FILM_FLOATS));
        grown.set(this.guns);
        this.guns = grown;
      }
      this.gunCount += packTank(
        this.guns,
        this.gunCount,
        cache,
        tank.uid,
        tint,
        matrix,
        circles,
        all,
        true,
        MAX_FILM_BUBBLES - this.count,
        shapes,
        popped.pop,
      );
    }
    this.collars.addTank(this.atlas, matrix, circles, count);
  }

  endFrame() {
    this.collars.end();
    // The pops' droplets and loose guns (a loose gun is a live gun drawn before the live layer ends).
    this.popLayer.end(this.motion.pops.fx, this.popLight, this.live);
    this.live.end();
    this.charge.end();
    this.appendGuns();
    this.mesh.visible = this.count > 0;
    this.halo.visible = this.count > 0 && (statusLook() === 2 || statusLook() === 4);
    if (this.count === 0) return;
    this.geometry.instanceCount = this.count;
    this.source.update(0, this.count * FILM_TEXELS);
  }

  /** Moves the staged gun bubbles behind the bodies, their neighbour indices made global. */
  private appendGuns() {
    if (this.gunCount === 0) return;
    this.reserve(Math.min(this.count + this.gunCount, MAX_FILM_BUBBLES));
    this.count = appendGuns(this.data, this.count, this.guns, this.gunCount);
    this.gunCount = 0;
  }

  /** Makes the data texture hold `bubbles`, keeping what is in it. */
  private reserve(bubbles: number) {
    if (bubbles <= this.capacity) return;
    let capacity = this.capacity;
    while (capacity < bubbles) capacity *= 2;
    capacity = Math.min(capacity, MAX_FILM_BUBBLES);
    const grown = new Float32Array(capacity * FILM_FLOATS);
    grown.set(this.data);
    this.data = grown;
    this.capacity = capacity;
    const old = this.source;
    this.source = this.newSource();
    this.shader.resources.uData = this.source as TextureSource;
    this.haloShader.resources.uData = this.source as TextureSource;
    old.destroy();
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.charge.destroy();
    this.root.destroy({ children: true });
    this.shader.destroy();
    this.haloShader.destroy();
    this.geometry.destroy(true);
    this.source.destroy();
  }
}
