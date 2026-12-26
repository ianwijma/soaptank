import { autoDetectRenderer, Container, type WebGLRenderer } from 'pixi.js';
import { NO_FIELD_LIGHT } from '../../core/world-light';
import { fieldBaseRadius } from '../../core/field-radius';
import type { ShownFoam } from '../menu-foam';
import { menuReefPlace } from '../menu-reef';
import type { Field } from '../../core/types';
import { loseCanvasContext, requireContext } from '../context-probe';
import { LooseBubblesView } from './loose-bubbles-view';
import { MenuFoamView } from './menu-foam-view';
import { loadReefSteps, ReefView } from './reef';

/** An ordinary field, for the open sand in the middle. */
const FIELD = { boss: false } as Field;

/** The live reef behind the menus, on a canvas and a graphics context of its own. */
export interface MenuReef {
  readonly canvas: HTMLCanvasElement;
  /** The browser took the context: the canvas is empty, and a new reef has to be made. */
  readonly lost: boolean;
  /**
   * Draws the window's part of the reef (`menuReefPlace`), `sway` CSS pixels off its place. With
   * `still` the light stands still, `efficient` also draws it coarser. `show` brings it on the canvas.
   */
  draw(
    size: { width: number; height: number; pixelRatio: number },
    sway: { x: number; y: number },
    still: boolean,
    efficient: boolean,
  ): void;
  /** Lays the menu's foam over the reef as it was last drawn, and shows both. */
  show(foam: ShownFoam | null, seconds: number): void;
  /** Gives the context back at once. */
  release(): void;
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
    draw({ width, height, pixelRatio }, sway, still, efficient) {
      const place = menuReefPlace(width, height);
      scale = place.scale;
      ratio = pixelRatio;
      // In reef pixels, so the stage needs no scale of its own: the reef takes its sharpness from the
      // scale of the last picture, and a still reef has only one.
      renderer.resize(place.width, place.height, pixelRatio * place.scale);
      const x = sway.x / place.scale,
        y = sway.y / place.scale;
      reef.update(
        { rootX: 0, rootY: 0, width: Math.ceil(place.width), height: Math.ceil(place.height) },
        { x: place.origin.x - x, y: place.origin.y - y },
        NO_FIELD_LIGHT,
        efficient,
        [
          {
            field: FIELD,
            transform: {
              x: place.arena.x - x,
              y: place.arena.y - y,
              scale: place.arena.radius / fieldBaseRadius(FIELD),
            },
          },
        ],
        still,
      );
    },
    show(foam, seconds) {
      bubbles.update(foam, scale, ratio, seconds);
      loose?.update(foam?.loose ?? null, foam?.alpha ?? 0, scale, seconds);
      renderer.render({ container: stage });
    },
    release,
  };
}
