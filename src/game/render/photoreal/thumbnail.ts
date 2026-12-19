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
import { previewScale, tankBubbles } from '../tank-shapes';
import { loadFilmAtlas, type FilmAtlas } from './film-atlas';
import { FilmMotion, motionRules } from './film-motion';
import { filmShaderWorks, ShaderFilm } from './film-shader';
import { GunLive, gunModeFromSearch } from './gun-live';

/** A neutral light, as in shallow water. */
const LIGHT = 1;
/** How often the gun models are looked for while they load. */
const POLL_MS = 16;

/** What the components' queue needs of a maker (see `PictureMaker` there). */
export interface ThumbnailMaker {
  render(design: TankDesign, size: number, scale: number): Promise<string>;
  release(): void;
}

/** The circles of a design as the film takes them: `FILM_STRIDE` numbers each. */
export function filmCircles(design: Pick<TankDesign, 'parts'>): {
  circles: Float64Array;
  count: number;
  weapons: number[];
} {
  const bubbles = tankBubbles(design),
    circles = new Float64Array(bubbles.length * FILM_STRIDE),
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

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Makes the renderer, or throws when this browser cannot draw the photoreal film. */
export async function createThumbnailMaker(): Promise<ThumbnailMaker> {
  const renderer = (await autoDetectRenderer({
    width: 64,
    height: 64,
    backgroundAlpha: 0,
    resolution: 1,
    antialias: true,
    preference: 'webgl',
    powerPreference: 'low-power',
    // Read back at once after each draw, so the buffer need not be kept.
    preserveDrawingBuffer: false,
  })) as WebGLRenderer;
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
      renderer.destroy(true);
    } catch {
      // Whatever is left goes with the context.
    }
  };
  try {
    if (renderer.context.webGLVersion !== 2) throw new Error('no WebGL2');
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
  const filmNow = film!,
    gunsNow = guns!;
  let uid = 0;

  /** One draw of the tank on the renderer's canvas, which is `size * scale` pixels square. */
  const draw = (
    tank: FilmTank,
    data: ReturnType<typeof filmCircles>,
    size: number,
    fit: number,
  ) => {
    if (lost) throw new Error('GL context lost');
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
      { a: fit, b: 0, c: 0, d: fit, tx: 0, ty: 0 },
      data.circles.slice(),
      data.count,
    );
    filmNow.endFrame();
    renderer.render({ container: stage });
  };

  return {
    async render(design, size, scale) {
      if (released) throw new Error('released');
      const pixels = Math.ceil(size * scale);
      renderer.resize(size, size, pixels / size);
      const data = filmCircles(design),
        tank: FilmTank & { design: Pick<TankDesign, 'parts'> } = {
          uid: ++uid,
          side: 'player',
          design,
        },
        fit = previewScale(design, size);
      gunsNow.prefetch(data.weapons);
      // The gun models load and go up to the GPU one texture a frame: draw until they are in
      // (the caller gives up after its timeout).
      for (let i = 0; gunsNow.pending(data.weapons); i++) {
        if (released) throw new Error('released');
        draw(tank, data, size, fit);
        await sleep(POLL_MS);
      }
      draw(tank, data, size, fit);
      if (released) throw new Error('released');
      // Read straight after the draw, in the same task, while the buffer holds it.
      return renderer.canvas.toDataURL('image/png');
    },
    release,
  };
}
