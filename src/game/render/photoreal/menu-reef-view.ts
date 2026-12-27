import { autoDetectRenderer, Container, type WebGLRenderer } from 'pixi.js';
import { fieldBaseRadius } from '../../core/field-radius';
import { MENU_PLACES, spotNearness } from '../menu-camera';
import { flightSpan, type FlightPath } from '../menu-flight';
import type { ShownFoam } from '../menu-foam';
import { menuReefPlace } from '../menu-reef';
import { flightResolution } from '../sharpness';
import type { Field } from '../../core/types';
import { loseCanvasContext, requireContext } from '../context-probe';
import { LooseBubblesView } from './loose-bubbles-view';
import { MenuFoamView } from './menu-foam-view';
import { loadReefSteps, ReefView } from './reef';

/** An ordinary field, for the open sand in the middle. */
const FIELD = { boss: false } as Field,
  SPOTS = Object.values(MENU_PLACES);

/** The live reef behind the menus, on a canvas and a graphics context of its own. */
export interface MenuReef {
  readonly canvas: HTMLCanvasElement;
  /** The browser took the context: the canvas is empty, and a new reef has to be made. */
  readonly lost: boolean;
  /**
   * Draws the reef where the menus' camera is (`MenuCamera.at`; home is `menuReefPlace`), `sway` CSS
   * pixels off it. With `still` the light stands still, `efficient` also draws it coarser. `show`
   * brings it on the canvas.
   */
  draw(
    size: { width: number; height: number; pixelRatio: number },
    camera: { x: number; y: number; light: number },
    sway: { x: number; y: number },
    still: boolean,
    efficient: boolean,
  ): void;
  /**
   * Lays the menu's foam over the reef as it was last drawn, `away` CSS pixels off its place, and
   * shows both.
   */
  show(foam: ShownFoam | null, away: { x: number; y: number }, seconds: number): void;
  /**
   * Pictures the reef as it was last drawn, wide enough for a flight along `path`, and the foam as it
   * was last shown (with `home`) on nothing. The last thing it does: the canvas is not itself after it.
   */
  picture(path: FlightPath, home: boolean): FlightPictures;
  /** Gives the context back at once. */
  release(): void;
}
export interface FlightPictures {
  reef: HTMLCanvasElement;
  foam: HTMLCanvasElement | null;
}

/** Makes it, or throws when there is no context to be had or `signal` says nobody wants it any more. */
export async function createMenuReef(signal: AbortSignal): Promise<MenuReef> {
  signal.throwIfAborted();
  // The files first: they need no context.
  const pictures = await loadReefSteps();
  const free = () => {
    for (const piece of pictures.pieces) piece.destroy(true);
  };
  const canvas = document.createElement('canvas');
  const lose = () => loseCanvasContext(canvas);
  let renderer: WebGLRenderer;
  try {
    signal.throwIfAborted();
    signal.addEventListener('abort', lose, { once: true });
    requireContext();
    renderer = (await autoDetectRenderer({
      canvas,
      width: 64,
      height: 64,
      antialias: false,
      // The reef covers all of it; without the reef the foam is pictured on nothing.
      backgroundAlpha: 0,
      preference: 'webgl',
      powerPreference: 'low-power',
    })) as WebGLRenderer;
  } catch (error) {
    lose();
    free();
    throw error;
  }
  const stage = new Container(),
    reef = new ReefView(renderer),
    bubbles = new MenuFoamView();
  reef.setKeys(pictures);
  stage.addChild(reef.root, bubbles.root);
  let loose: LooseBubblesView | null = null,
    lost = false,
    released = false,
    /** The reef as last drawn: its place in the window, the camera, and the same in reef pixels. */
    seen: {
      place: ReturnType<typeof menuReefPlace>;
      camera: { x: number; y: number; light: number };
      x: number;
      y: number;
    } | null = null,
    scale = 1,
    ratio = 1;
  canvas.addEventListener('webglcontextlost', () => (lost = true));
  const release = () => {
    if (released) return;
    released = true;
    signal.removeEventListener('abort', lose);
    try {
      // (The pictures go with it.)
      reef.destroy();
      bubbles.destroy();
      loose?.destroy();
      stage.destroy();
    } catch {
      // Whatever is left goes with the context.
    }
    lose();
    try {
      // Not `destroy(true)`: that also empties Pixi's global pools, which the game's renderer shares.
      renderer.destroy({ removeView: true });
    } catch {
      // Its context is gone already.
    }
  };
  try {
    signal.throwIfAborted();
    // (It draws its pictures right away, so it needs the context.)
    loose = new LooseBubblesView(renderer);
    stage.addChild(loose.root);
  } catch (error) {
    release();
    throw error;
  }
  return {
    canvas,
    get lost() {
      return lost || renderer.gl.isContextLost();
    },
    draw({ width, height, pixelRatio }, camera, sway, still, efficient) {
      const place = menuReefPlace(width, height);
      scale = place.scale;
      ratio = pixelRatio;
      // In reef pixels, so the stage needs no scale of its own: the reef takes its sharpness from the
      // scale of the last picture, and a still reef has only one.
      renderer.resize(place.width, place.height, pixelRatio * place.scale);
      const x = camera.x * place.width + sway.x / place.scale,
        y = camera.y * place.height + sway.y / place.scale;
      seen = { place, camera, x, y };
      reef.update(
        { rootX: 0, rootY: 0, width: Math.ceil(place.width), height: Math.ceil(place.height) },
        { x: place.origin.x - x, y: place.origin.y - y },
        camera.light,
        efficient,
        // Every screen has open sand of its own, which counts only as far as the camera is near it:
        // at rest there is one, so home looks just like the still picture.
        SPOTS.map((spot) => ({ spot, near: spotNearness(spot, camera) }))
          .filter(({ near }) => near > 0)
          .map(({ spot, near }) => ({
            field: FIELD,
            transform: {
              x: place.arena.x + spot.x * place.width - x,
              y: place.arena.y + spot.y * place.height - y,
              scale: (place.arena.radius * spot.clear) / fieldBaseRadius(FIELD),
              alpha: near,
            },
          })),
        still,
      );
    },
    show(foam, away, seconds) {
      bubbles.update(
        foam && { ...foam, x: foam.x + away.x, y: foam.y + away.y },
        scale,
        ratio,
        seconds,
      );
      loose?.update(foam?.loose ?? null, foam?.alpha ?? 0, scale, seconds);
      loose?.root.position.set(away.x / scale, away.y / scale);
      renderer.render({ container: stage });
    },
    picture(path, home) {
      if (!seen) throw new Error('menu reef: nothing drawn yet');
      const { place, camera, x, y } = seen,
        /** In the same task as the drawing: the canvas keeps nothing after it. */
        copy = () => {
          const picture = document.createElement('canvas');
          picture.width = canvas.width;
          picture.height = canvas.height;
          picture.getContext('2d')!.drawImage(canvas, 0, 0);
          return picture;
        };
      let foam: HTMLCanvasElement | null = null;
      if (home) {
        reef.root.visible = false;
        renderer.render({ container: stage });
        foam = copy();
      }
      const span = flightSpan(path),
        width = place.width * span.width,
        height = place.height * span.height,
        left = x + span.left * place.width,
        top = y + span.top * place.height,
        there = { x: camera.x + path.x, y: camera.y + path.y, clear: path.clear };
      renderer.resize(width, height, flightResolution(width, height, ratio * scale));
      bubbles.root.visible = false;
      if (loose) loose.root.visible = false;
      reef.update(
        {
          rootX: 0,
          rootY: 0,
          width: Math.ceil(width),
          height: Math.ceil(height),
          // The light stands still on the window, which is a part of this picture.
          corner: { x: x - left, y: y - top },
        },
        { x: place.origin.x - left, y: place.origin.y - top },
        camera.light,
        false,
        [
          ...SPOTS.map((spot) => ({ spot, near: spotNearness(spot, camera) })),
          // (A dive ends where it begins.)
          ...(path.x || path.y ? [{ spot: there, near: 1 }] : []),
        ]
          .filter(({ near }) => near > 0)
          .map(({ spot, near }) => ({
            field: FIELD,
            transform: {
              x: place.arena.x + spot.x * place.width - left,
              y: place.arena.y + spot.y * place.height - top,
              scale: (place.arena.radius * spot.clear) / fieldBaseRadius(FIELD),
              alpha: near,
            },
          })),
        true,
      );
      renderer.render({ container: stage });
      return { reef: copy(), foam };
    },
    release,
  };
}
