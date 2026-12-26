// The photoreal picture maker (decision 237, docs/photoreal-only-spec.md section 5): one hidden
// Pixi WebGL2 renderer that draws a tank with the classes the game uses (the film shader, the gun
// models, the bubble atlas) and copies it into a 2D canvas the caller owns. Loaded by dynamic
// `import()` through `render/look` (the test build swaps that for a light maker). Browser side only;
// the queue and the cache live in `components/photoreal-pictures.ts`.
//
// A picture is: the film stage into a render texture (antialiased), then a full-size solid pass
// (`solid-pass.ts`) that makes the film's light valid premultiplied pixels, then one `drawImage` of
// the renderer's canvas into the target in the same task. No readPixels, no PNG, for a still and a
// playing frame alike.

import {
  autoDetectRenderer,
  Container,
  Geometry,
  GlProgram,
  Mesh,
  RenderTexture,
  Shader,
  Texture,
  type WebGLRenderer,
} from 'pixi.js';
import { NO_FIELD_LIGHT } from '../../core/world-light';
import { loseCanvasContext, requireContext } from '../context-probe';
import type { FilmTank } from '../tank-film-hook';
import { THUMBNAIL_RENDERER_RESOLUTION } from '../sharpness';
import { loadFilmAtlas, type FilmAtlas } from './film-atlas';
import { FilmMotion, motionRules } from './film-motion';
import { filmShaderWorks, ShaderFilm } from './film-shader';
import { GunLive, gunShaderWorks } from './gun-live';
import { ShieldLayer } from './shield-layer';
import {
  DeviceFailureError,
  fitRequest,
  type PaintResult,
  type PictureMaker,
  type PictureRequest,
  type PictureTarget,
  type SandRequest,
} from './picture-request';
import { ReefView, sandPictures } from './reef';
import { SOLID_FRAGMENT, SOLID_VERTEX } from './solid-pass';

export { DeviceFailureError, isDeviceFailure } from './picture-request';

/** The tanks the maker keeps something for (neighbours, gun anchors, pop state), most recent last. */
const KEPT_TANKS = 128;
/** The guns no picture holds are kept up to this many bytes, for the next one that wants them. */
const SPARE_GUN_BYTES = 24 * 1024 * 1024;

interface Kept {
  tank: FilmTank & { design: PictureRequest['design'] };
  layout: string;
}

/** What the maker takes from outside, so a test can stand in for it. */
export interface MakerParts {
  canvas(): HTMLCanvasElement;
  atlas(): Promise<FilmAtlas>;
  renderer: typeof autoDetectRenderer;
}

const parts: MakerParts = {
  canvas: () => document.createElement('canvas'),
  atlas: loadFilmAtlas,
  renderer: autoDetectRenderer,
};

/**
 * Makes the renderer, or throws when this browser cannot draw the photoreal film, or when `signal`
 * says that nobody wants it any more. On that signal its context is lost in the same step, also
 * one that is still to be made, and the rest is taken down as soon as it arrives.
 */
export async function createPictureMaker(
  signal?: AbortSignal,
  make: MakerParts = parts,
): Promise<PictureMaker> {
  signal?.throwIfAborted();
  // The files first: they need no context, so none is held while they are on their way.
  const atlas = await make.atlas();
  if (signal?.aborted) {
    atlas.destroy();
    signal.throwIfAborted();
  }
  // Our own canvas, so that its context can be taken away at any moment.
  const canvas = make.canvas();
  const lose = () => loseCanvasContext(canvas);
  signal?.addEventListener('abort', lose, { once: true });
  let renderer: WebGLRenderer;
  try {
    requireContext();
    renderer = (await make.renderer({
      canvas,
      width: 64,
      height: 64,
      backgroundAlpha: 0,
      resolution: THUMBNAIL_RENDERER_RESOLUTION,
      // The film is antialiased in its render texture; the last pass is a plain copy.
      antialias: false,
      preference: 'webgl',
      powerPreference: 'low-power',
      // The canvas is copied in the task that drew it.
      preserveDrawingBuffer: false,
    })) as WebGLRenderer;
  } catch (error) {
    // A start that fails half way gives its context back.
    lose();
    atlas.destroy();
    signal?.throwIfAborted();
    throw new DeviceFailureError(`no GL context: ${String(error)}`);
  }
  let film: ShaderFilm | null = null,
    guns: GunLive | null = null,
    target: RenderTexture | null = null,
    solid: Mesh<Geometry, Shader> | null = null,
    solidShader: Shader | null = null,
    // Made at the first request that has a shield (a live tank's): cards never do.
    shields: ShieldLayer | null = null,
    // Made at the first request with the sand behind (the editor's).
    reef: ReefView | null = null,
    lost = false,
    released = false;
  const stage = new Container(),
    solidRoot = new Container();
  const release = () => {
    if (released) return;
    released = true;
    try {
      film?.destroy();
      guns?.destroy();
      atlas.destroy();
      shields?.destroy();
      reef?.destroy();
      stage.destroy({ children: true });
      solid?.destroy();
      solidRoot.destroy();
      target?.destroy(true);
    } catch {
      // Whatever is left goes with the context.
    }
    // Also when something above could not be destroyed.
    lose();
    try {
      // Not `destroy(true)`: that also empties Pixi's global pools (batch textures and the like),
      // which the game's own renderer on the same page shares; its next draw would then throw.
      renderer.destroy({ removeView: true });
    } catch {
      // Its context is gone already.
    }
  };
  try {
    signal?.throwIfAborted();
    if (renderer.context.webGLVersion !== 2) throw new DeviceFailureError('no WebGL2');
    const gl = renderer.gl as WebGL2RenderingContext,
      shader = filmShaderWorks(gl);
    if (!shader.ok) throw new Error(`film shader failed: ${shader.log}`);
    const gunShader = gunShaderWorks(gl);
    if (!gunShader.ok) throw new Error(`gun shader failed: ${gunShader.log}`);
    renderer.canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      lost = true;
    });
    // Steady: no wobble, no dent, no ripple, as with reduced motion.
    const motion = new FilmMotion();
    motion.setRules(motionRules(true, true));
    guns = new GunLive(renderer, SPARE_GUN_BYTES);
    film = new ShaderFilm(() => renderer.resolution, motion, guns);
    film.setAtlas(atlas);
    stage.addChild(film.root);
    // (Each paint sizes it, at its own pixel scale.)
    target = RenderTexture.create({
      width: 64,
      height: 64,
      resolution: THUMBNAIL_RENDERER_RESOLUTION,
      antialias: true,
    });
    const quad = new Geometry({
      attributes: { aPosition: [0, 0, 1, 0, 1, 1, 0, 1] },
      indexBuffer: [0, 1, 2, 0, 2, 3],
    });
    solidShader = new Shader({
      glProgram: GlProgram.from({
        vertex: SOLID_VERTEX,
        fragment: SOLID_FRAGMENT,
        name: 'photoreal-solid-pass',
      }),
      resources: {
        uTex: target.source,
        solidUniforms: { uSolid: { value: new Float32Array(4), type: 'vec4<f32>' } },
      },
    });
    solid = new Mesh({ geometry: quad, shader: solidShader });
    // The pass replaces what is on the canvas.
    solid.blendMode = 'none';
    solidRoot.addChild(solid);
  } catch (error) {
    release();
    throw error;
  }
  const filmNow = film!,
    gunsNow = guns!,
    targetNow = target!,
    solidNow = solid!,
    solidUniforms = solidShader!.resources.solidUniforms;
  const kept = new Map<number, Kept>();
  /** The tank of this uid: the same object while its layout stays, a fresh one (new caches) when not. */
  const keptFor = (request: PictureRequest) => {
    let entry = kept.get(request.uid);
    if (entry && entry.layout !== request.layout) {
      filmNow.motion.forget(request.uid);
      entry = undefined;
    }
    if (!entry) {
      entry = {
        tank: { uid: request.uid, side: 'player', design: request.design },
        layout: request.layout,
      };
    }
    entry.tank.design = request.design;
    // Most recent last; the oldest go.
    kept.delete(request.uid);
    kept.set(request.uid, entry);
    while (kept.size > KEPT_TANKS) {
      const oldest = kept.keys().next().value!;
      kept.delete(oldest);
      filmNow.motion.forget(oldest);
    }
    return entry.tank;
  };

  let sized = '',
    sandSized = '';
  const check = () => {
    if (released) throw new Error('released');
    if (lost || renderer.gl.isContextLost()) throw new DeviceFailureError('GL context lost');
  };
  /** Sizes the renderer's canvas; answers with the canvas pixels per CSS pixel. */
  const size = ({ width, height, pixelRatio }: SandRequest) => {
    const resolution = Math.ceil(width * pixelRatio) / width;
    renderer.resize(width, height, resolution);
    return resolution;
  };
  /** The still sand of this size (no reef pieces, the light standing still), drawn once. */
  const sandOf = (request: SandRequest) => {
    const key = `${request.width}x${request.height}x${request.pixelRatio}`;
    if (!reef) {
      reef = new ReefView(renderer);
      reef.setKeys(sandPictures());
    }
    if (key !== sandSized) {
      size(request);
      const view = { rootX: 0, rootY: 0, width: request.width, height: request.height };
      // In the light of a run's start (`NO_FIELD_LIGHT`).
      reef.update(
        view,
        { x: request.width / 2, y: request.height / 2 },
        NO_FIELD_LIGHT,
        false,
        [],
        true,
      );
      sandSized = key;
    }
    return reef;
  };
  /** Copies the renderer's canvas into the target, in the task that drew it. */
  const copy = (into: PictureTarget): PaintResult => {
    const canvas = renderer.canvas as HTMLCanvasElement;
    if (into.width !== canvas.width) into.width = canvas.width;
    if (into.height !== canvas.height) into.height = canvas.height;
    const ctx = into.getContext('2d') as CanvasRenderingContext2D | null;
    if (!ctx) throw new Error('no 2D context to paint into');
    // Straight into the target (the buffer is not kept).
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(canvas, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    return 'ready';
  };
  return {
    paintSand(into: PictureTarget, request: SandRequest): PaintResult {
      check();
      const sand = sandOf(request);
      size(request);
      renderer.render({ container: sand.root });
      return copy(into);
    },
    paint(into: PictureTarget, asked: PictureRequest): PaintResult {
      check();
      const { circles } = asked;
      // Held before they are asked for, so none is freed as it arrives.
      if (asked.holder !== undefined) gunsNow.hold(asked.holder, circles.weapons);
      const without = new Set(asked.without),
        weapons = circles.weapons.filter((type) => !without.has(type));
      gunsNow.skip(without);
      gunsNow.prefetch(weapons);
      gunsNow.warmSome(asked.uploads ?? 1);
      const status = gunsNow.status(weapons);
      // Nothing is drawn until every gun asked for is in: no ring, no old gun art, ever.
      if (status !== 'ready') return status;
      // (The guns are in: their real size is known.)
      const request = asked.fit ? fitRequest(asked, (...gun) => gunsNow.boxOf(...gun)) : asked,
        { width, height, background } = request;
      // Before the canvas takes the picture's size: the sand is drawn at its own.
      const sand = background === 'none' ? null : sandOf(background);
      const resolution = size(request);
      const key = `${width}x${height}x${resolution}`;
      if (key !== sized) {
        sized = key;
        targetNow.resize(width, height, resolution);
        solidNow.scale.set(width, height);
      }
      // The layer's origin is the tank's centre place in the picture.
      stage.position.set(request.originX, request.originY);
      // With the sand behind, the film refracts it: its whole screen, the picture's offset in it.
      const behind = background === 'none' ? null : background;
      filmNow.setScene({
        background: sand?.filmBackdrop?.source ?? Texture.WHITE.source,
        lens: sand !== null,
        rootX: request.originX + (behind?.offsetX ?? 0),
        rootY: request.originY + (behind?.offsetY ?? 0),
        width: behind?.width ?? width,
        height: behind?.height ?? height,
        light: request.light,
        time: request.time,
      });
      gunsNow.setLight(request.light);
      const turn = request.rotation ?? 0,
        cos = Math.cos(turn) * request.scale,
        sin = Math.sin(turn) * request.scale;
      const tank = keptFor(request),
        placed = { a: cos, b: sin, c: -sin, d: cos, tx: 0, ty: 0 };
      filmNow.beginFrame();
      filmNow.drawTank(tank, placed, circles.circles.slice(), circles.count);
      filmNow.endFrame();
      if (request.shields && !shields) {
        shields = new ShieldLayer();
        // Steady, as the film here is: no hit reaction moves.
        shields.setReduced(true);
        // Over the film, as in the game.
        stage.addChild(shields.root);
      }
      // Cleared at every paint, so no shield is left in the next picture.
      shields?.beginFrame();
      if (request.shields) shields!.draw(tank, request.shields, placed);
      shields?.endFrame();
      renderer.render({ container: stage, target: targetNow, clear: true });
      (solidUniforms.uniforms.uSolid as Float32Array)[0] = request.thicken ? 1 : 0;
      (solidUniforms.uniforms.uSolid as Float32Array)[1] = request.strength ?? 1;
      solidUniforms.update();
      renderer.render({ container: solidRoot });
      return copy(into);
    },
    lostGuns: () => gunsNow.lostGuns,
    failedGuns: () => gunsNow.failedGuns,
    onGunLoad: (listener) => void (gunsNow.onLoad = listener),
    drop(holder) {
      if (!released) gunsNow.releaseHold(holder);
    },
    release,
  };
}
