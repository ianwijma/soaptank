// A still photoreal picture of one tank (decision 237), for the tank choosers. One hidden Pixi
// WebGL2 renderer draws the design with the classes the game uses: the film shader (route B), the
// gun models and the bubble atlas. Loaded by dynamic `import()` from `components/`, only with the
// photoreal switch on. Browser side only; the queue and the cache live in
// `components/photoreal-pictures.ts`.

import { autoDetectRenderer, Container, Texture, type WebGLRenderer } from 'pixi.js';
import type { TankDesign } from '../../core/types';
import {
  FILM_ALPHA,
  FILM_ANGLE,
  FILM_PART,
  FILM_R,
  FILM_STRIDE,
  FILM_TYPE,
  FILM_X,
  FILM_Y,
  type FilmTank,
} from '../tank-film-hook';
import { THUMBNAIL_RENDERER_RESOLUTION } from '../sharpness';
import { tankBubbles, type TankBubble } from '../tank-shapes';
import { loadFilmAtlas, type FilmAtlas } from './film-atlas';
import { FilmMotion, motionRules } from './film-motion';
import { filmShaderWorks, ShaderFilm } from './film-shader';
import { GunLive, gunModeFromSearch } from './gun-live';

/**
 * A slightly deeper light than shallow water: the film's rim gets its stronger, colder tone, which
 * reads better at chooser size than the faint shallow one (polish 1).
 */
const LIGHT = 0.55;
/** The alpha curve of `thickenPixels`: below 1 lifts the faint film. */
const THICKEN_CURVE = 0.6;
const THICKEN_GAIN = 1.25;
const THICKEN_DEEPEN = 0.9;
/** How often the gun models are looked for while they load. */
const POLL_MS = 16;
/** The pixels left free round the tank's real bounds: room for the rim light. */
const PICTURE_MARGIN = 5;

/**
 * Where a tank sits in a square of `size` pixels (decision 270): the scale and the centre of its
 * real bounds (its bubbles, not its parts' reach from the origin), so it fills the box and is
 * centred in it, whatever its shape.
 */
export function pictureFrame(
  design: Pick<TankDesign, 'parts'>,
  size: number,
): { fit: number; cx: number; cy: number } {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const b of tankBubbles(design)) {
    minX = Math.min(minX, b.x - b.r);
    maxX = Math.max(maxX, b.x + b.r);
    minY = Math.min(minY, b.y - b.r);
    maxY = Math.max(maxY, b.y + b.r);
  }
  if (!(maxX > minX && maxY > minY)) return { fit: 1, cx: 0, cy: 0 };
  const span = Math.max(maxX - minX, maxY - minY);
  return {
    fit: Math.min(1.5, (size - 2 * PICTURE_MARGIN) / span),
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

/** What the components' queue needs of a maker (see `PictureMaker` there). */
export interface ThumbnailMaker {
  /** `signal` aborts when the caller gave up: the draw loop then stops (the renderer stays). */
  render(design: TankDesign, size: number, scale: number, signal?: AbortSignal): Promise<string>;
  /**
   * One frame of the tank's animation (decision 272), drawn at once: `bubbles` are the pose's
   * bubbles at that frame. Framed like the still. Null while the gun models are still loading, or
   * when the context is lost or released.
   */
  frame(design: TankDesign, size: number, scale: number, bubbles: TankBubble[]): ImageData | null;
  release(): void;
}

/** The circles of a design as the film takes them: `FILM_STRIDE` numbers each. */
export function filmCircles(
  design: Pick<TankDesign, 'parts'>,
  bubbles = tankBubbles(design),
): {
  circles: Float64Array;
  count: number;
  weapons: number[];
} {
  const circles = new Float64Array(bubbles.length * FILM_STRIDE),
    weapons = new Set<number>();
  bubbles.forEach((b, i) => {
    const o = i * FILM_STRIDE;
    circles[o + FILM_X] = b.x;
    circles[o + FILM_Y] = b.y;
    circles[o + FILM_R] = b.r;
    circles[o + FILM_PART] = b.part;
    circles[o + FILM_TYPE] = b.type;
    circles[o + FILM_ANGLE] = b.angle;
    circles[o + FILM_ALPHA] = b.alpha;
    if (b.type >= 2000) weapons.add(b.type);
  });
  return { circles, count: bubbles.length, weapons: [...weapons] };
}

/**
 * Premultiplied pixels (colour already times alpha) to straight ones. The film adds light on top of
 * what is behind it, so its colour can be larger than its alpha: read as it is by `toDataURL`, that
 * light clips to white at a low alpha and the rim turns into a pale ghost. The alpha is raised to
 * the brightest channel instead, so the light and its colour stay.
 */
export function straightPixels(premultiplied: Uint8Array): Uint8ClampedArray {
  const out = new Uint8ClampedArray(premultiplied.length);
  for (let i = 0; i < premultiplied.length; i += 4) {
    const r = premultiplied[i]!,
      g = premultiplied[i + 1]!,
      b = premultiplied[i + 2]!,
      a = Math.max(premultiplied[i + 3]!, r, g, b);
    if (a === 0) continue;
    out[i] = Math.round((r * 255) / a);
    out[i + 1] = Math.round((g * 255) / a);
    out[i + 2] = Math.round((b * 255) / a);
    out[i + 3] = a;
  }
  return out;
}

/**
 * Makes the film solid at chooser size (polish 1): the alpha follows a curve that lifts the faint
 * body and rim, and the colour is deepened a little where the film is thin, so a 24 to 72 px tank
 * reads as a rich soap-film tank on a light card and not as a pale ghost. Works in place.
 */
export function thickenPixels(pixels: Uint8ClampedArray): Uint8ClampedArray {
  for (let i = 0; i < pixels.length; i += 4) {
    const a = pixels[i + 3]!;
    if (a === 0) continue;
    const k = a / 255,
      lifted = Math.min(1, Math.pow(k, THICKEN_CURVE) * THICKEN_GAIN),
      // Thin film: the colour darkens towards the team's deep tone as the alpha is lifted.
      deepen = 1 - THICKEN_DEEPEN * (lifted - k);
    pixels[i] = Math.round(pixels[i]! * deepen);
    pixels[i + 1] = Math.round(pixels[i + 1]! * deepen);
    pixels[i + 2] = Math.round(pixels[i + 2]! * deepen);
    pixels[i + 3] = Math.round(lifted * 255);
  }
  return pixels;
}

/** The picture the renderer just drew, as straight-alpha pixels (thickened). */
function straightImage(gl: WebGL2RenderingContext, width: number, height: number): ImageData {
  const raw = new Uint8Array(width * height * 4);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, raw);
  // GL reads from the bottom row up: turn it over.
  const rows = new Uint8Array(raw.length);
  for (let y = 0; y < height; y++)
    rows.set(raw.subarray((height - 1 - y) * width * 4, (height - y) * width * 4), y * width * 4);
  return new ImageData(
    thickenPixels(straightPixels(rows)) as Uint8ClampedArray<ArrayBuffer>,
    width,
    height,
  );
}

/** Pixels as a PNG data URL. */
function pictureUrl(image: ImageData): string {
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext('2d')!.putImageData(image, 0, 0);
  return canvas.toDataURL('image/png');
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The device cannot draw: no WebGL2, no context, or a lost one. The choosers give up photoreal after
 * it (the old pictures stay), but it never marks the game's photoreal as failed; a shader that does
 * not compile or a slow start only keeps the old pictures for that draw. The queue in
 * `components/photoreal-pictures.ts` reads the `device` flag, so it need not load this file.
 */
export class DeviceFailureError extends Error {
  readonly device = true;
  constructor(message: string) {
    super(message);
    this.name = 'DeviceFailureError';
  }
}

/** True for an error that says the device cannot draw (see `DeviceFailureError`). */
export const isDeviceFailure = (error: unknown): boolean =>
  error instanceof DeviceFailureError ||
  (error instanceof Error && (error as { device?: unknown }).device === true);

/** Makes the renderer, or throws when this browser cannot draw the photoreal film. */
export async function createThumbnailMaker(): Promise<ThumbnailMaker> {
  let renderer: WebGLRenderer;
  try {
    renderer = (await autoDetectRenderer({
      width: 64,
      height: 64,
      backgroundAlpha: 0,
      resolution: THUMBNAIL_RENDERER_RESOLUTION,
      antialias: true,
      preference: 'webgl',
      powerPreference: 'low-power',
      // Read back at once after each draw, so the buffer need not be kept.
      preserveDrawingBuffer: false,
    })) as WebGLRenderer;
  } catch (error) {
    throw new DeviceFailureError(`no GL context: ${String(error)}`);
  }
  let atlas: FilmAtlas | null = null,
    film: ShaderFilm | null = null,
    guns: GunLive | null = null,
    lost = false,
    released = false;
  const stage = new Container();
  const release = () => {
    if (released) return;
    released = true;
    try {
      film?.destroy();
      guns?.destroy();
      atlas?.destroy();
      stage.destroy({ children: true });
      renderer.gl.getExtension('WEBGL_lose_context')?.loseContext();
      // Not `destroy(true)`: that also empties Pixi's global pools (batch textures and the like),
      // which the game's own renderer on the same page shares; its next draw would then throw.
      renderer.destroy({ removeView: true });
    } catch {
      // Whatever is left goes with the context.
    }
  };
  try {
    if (renderer.context.webGLVersion !== 2) throw new DeviceFailureError('no WebGL2');
    const gl = renderer.gl as WebGL2RenderingContext,
      shader = filmShaderWorks(gl);
    if (!shader.ok) throw new Error(`film shader failed: ${shader.log}`);
    renderer.canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      lost = true;
    });
    atlas = await loadFilmAtlas();
    // Steady: no wobble, no dent, no ripple, as with reduced motion.
    const motion = new FilmMotion();
    motion.setRules(motionRules(true, true));
    guns = new GunLive(gunModeFromSearch(window.location.search), gl, renderer);
    film = new ShaderFilm(() => renderer.resolution, motion, guns);
    film.setAtlas(atlas);
    stage.addChild(film.root);
  } catch (error) {
    release();
    throw error;
  }
  const gl2 = renderer.gl as WebGL2RenderingContext;
  const filmNow = film!,
    gunsNow = guns!;
  let uid = 0;
  // One tank id per design, so a frame of the animation looks like the still (same bubble seeds).
  const uids = new WeakMap<object, number>();
  const tankOf = (design: TankDesign): FilmTank & { design: Pick<TankDesign, 'parts'> } => {
    let id = uids.get(design);
    if (id === undefined) uids.set(design, (id = ++uid));
    return { uid: id, side: 'player', design };
  };

  /** One draw of the tank on a canvas of `size * scale` pixels square, which it resizes to. */
  const draw = (
    tank: FilmTank,
    data: ReturnType<typeof filmCircles>,
    size: number,
    scale: number,
    frame: ReturnType<typeof pictureFrame>,
  ) => {
    const { fit, cx, cy } = frame;
    if (lost) throw new DeviceFailureError('GL context lost');
    // Each draw is read back in its own task: a still and a play frame can take turns at any size.
    renderer.resize(size, size, Math.ceil(size * scale) / size);
    // The layer's origin is the middle of the picture.
    stage.position.set(size / 2, size / 2);
    filmNow.setScene({
      background: Texture.WHITE.source,
      lens: false,
      rootX: size / 2,
      rootY: size / 2,
      width: size,
      height: size,
      light: LIGHT,
    });
    gunsNow.setLight(LIGHT);
    filmNow.beginFrame();
    filmNow.drawTank(
      tank,
      { a: fit, b: 0, c: 0, d: fit, tx: -cx * fit, ty: -cy * fit },
      data.circles.slice(),
      data.count,
    );
    filmNow.endFrame();
    renderer.render({ container: stage });
  };

  return {
    async render(design, size, scale, signal) {
      if (released) throw new Error('released');
      const data = filmCircles(design),
        tank = tankOf(design),
        frame = pictureFrame(design, size);
      gunsNow.prefetch(data.weapons);
      // The gun models load and go up to the GPU one texture a frame: draw until they are in
      // (the caller gives up after its timeout).
      for (let i = 0; gunsNow.pending(data.weapons); i++) {
        if (released) throw new Error('released');
        // Given up by the caller (timeout): stop drawing, but leave the renderer to a play.
        if (signal?.aborted) throw new Error('aborted');
        draw(tank, data, size, scale, frame);
        await sleep(POLL_MS);
      }
      if (signal?.aborted) throw new Error('aborted');
      draw(tank, data, size, scale, frame);
      if (released) throw new Error('released');
      // Read straight after the draw, in the same task, while the buffer holds it.
      return pictureUrl(straightImage(gl2, renderer.canvas.width, renderer.canvas.height));
    },
    frame(design, size, scale, bubbles) {
      if (released) throw new Error('released');
      if (lost) throw new DeviceFailureError('GL context lost');
      const data = filmCircles(design, bubbles);
      gunsNow.prefetch(data.weapons);
      const waiting = gunsNow.pending(data.weapons);
      // The gun models go up to the GPU one texture per draw, so a draw is made even while they are
      // pending; its picture is not wanted yet.
      draw(tankOf(design), data, size, scale, pictureFrame(design, size));
      if (waiting) return null;
      return straightImage(gl2, renderer.canvas.width, renderer.canvas.height);
    },
    release,
  };
}
