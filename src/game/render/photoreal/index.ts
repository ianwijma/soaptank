// The photoreal test's renderer module (docs/photoreal-test-spec.md): loaded by one dynamic
// `import()` in `pixi-renderer.ts`, only with the hidden switch on. Without the switch nothing of
// it is fetched. It draws the readout (package 1), the reef background and the giant arena
// bubble's wall (package 4), and the tanks' soap film (package 8): the live film shader (route B,
// the default) or baked sprites (route A, the fallback), both through the tank views' film hook.

import { Container, Texture, type WebGLRenderer } from 'pixi.js';
import type { PhotorealFilm } from '../../core/photoreal-switch';
import type { Field } from '../../core/types';
import type { World } from '../../simulation/world';
import type { TankFilmHook } from '../tank-film-hook';
import { fieldLight } from '../world-light-source';
import { ArenaFilm } from './arena-film';
import { ARENA_FILM_FILE, loadPicture } from './assets';
import { depthOf, requestDepthJump } from './depth-jump';
import { DrawCounter } from './draw-counter';
import { loadFilmAtlas, type FilmAtlas } from './film-atlas';
import { pickBackdrop, pickRoute } from './film-route';
import { filmShaderWorks, ShaderFilm } from './film-shader';
import { SpriteFilm } from './tank-film-sprites';
import { FrameStats, Readout } from './readout';
import { ReefAnchor } from './reef-keys';
import { loadReefSteps, ReefView } from './reef';

declare global {
  interface Window {
    /** Set by the photoreal module, for tests: its presence says the switch is on. */
    __soaptankPhotoreal?: boolean;
  }
}

/** A field as the renderer places its disc: centre and scale in the world layer's pixels. */
export interface PhotorealField {
  field: Field;
  transform: { x: number; y: number; scale: number; alpha?: number };
}

/** Where the renderer's world layer and the visible area are, in the reef layer's pixels. */
export interface PhotorealView {
  /** The world layer's origin (the box centre, where the player is drawn). */
  rootX: number;
  rootY: number;
  width: number;
  height: number;
}

export interface PhotorealHandle {
  /** The reef: the renderer puts it under everything, at the visible area's top left. */
  readonly background: Container;
  /** The arena walls: the renderer puts it where the field gates go. */
  readonly walls: Container;
  /** The tanks' soap film: the renderer puts it above the tanks and below the shots. */
  readonly filmLayer: Container;
  /** The hook the tank views hand their bubbles to; undefined when no film can be drawn. */
  readonly film: TankFilmHook | undefined;
  /**
   * Places the reef and the arena walls for this draw. True once the pictures are in: then the
   * renderer leaves out the fields' discs and gates, which the walls replace.
   */
  drawScene(
    world: World,
    fields: readonly PhotorealField[],
    view: PhotorealView,
    efficient: boolean,
  ): boolean;
  /** Called after each render of the picture. */
  frame(world: World): void;
  destroy(): void;
}

/** The readout is rewritten at this interval (ms); the numbers are averages over their windows. */
const TEXT_EVERY_MS = 250;
/** The bubble count is taken from the rules every this many frames. */
const COUNT_EVERY_FRAMES = 20;

/** The bubbles the world shows: the body parts the rules have not hidden or removed. */
export function visibleBubbles(world: World): number {
  let bubbles = 0;
  const tanks = [world.player, ...world.currentWrapper.enemies];
  for (const tank of tanks) {
    if (tank.dead) continue;
    for (const part of tank.design.parts) {
      if (part.type >= 2000) continue;
      if (tank.hiddenParts.has(part.key) || tank.removedParts.has(part.key)) continue;
      bubbles++;
    }
  }
  return bubbles;
}

export function attachPhotoreal(
  renderer: WebGLRenderer,
  host: HTMLElement,
  filmChoice: PhotorealFilm = 'shader',
): PhotorealHandle {
  window.__soaptankPhotoreal = true;
  const counter = new DrawCounter(renderer.gl);
  const stats = new FrameStats();
  const readout = new Readout(host, requestDepthJump);
  const reef = new ReefView(renderer);
  const film = new ArenaFilm();
  const anchor = new ReefAnchor();
  let destroyed = false;
  // The reef's shader is GLSL ES 3.00: on WebGL1 nothing is loaded and today's look stays.
  const webgl2 = renderer.context.webGLVersion === 2;
  // The tanks' film: route B when the switch asks for it and the shader really compiles and links
  // on this GL context (a phone that refuses it falls back to A, with the reason in the readout).
  const gl = renderer.gl as WebGL2RenderingContext;
  const shader = filmChoice === 'shader' && webgl2 ? filmShaderWorks(gl) : { ok: false, log: '' };
  const choice = pickRoute({ film: filmChoice, webgl2, shaderOk: shader.ok });
  if (shader.log) console.warn('photoreal: film shader failed, using sprites', shader.log);
  const resolution = () => renderer.resolution;
  const shaderFilm = choice.route === 'B' ? new ShaderFilm(resolution) : null;
  const spriteFilm = choice.route === 'A' ? new SpriteFilm(resolution) : null;
  const hook: TankFilmHook = (shaderFilm ?? spriteFilm)!;
  const filmLayer = new Container();
  filmLayer.addChild((shaderFilm ?? spriteFilm)!.root);
  let atlas: FilmAtlas | null = null;
  // The bubble atlas: the film sprites of route A, the gun collars of both routes.
  void loadFilmAtlas().then(
    (loaded) => {
      if (destroyed) {
        loaded.destroy();
        return;
      }
      atlas = loaded;
      shaderFilm?.setAtlas(loaded);
      spriteFilm?.setAtlas(loaded);
    },
    (error: unknown) => console.warn('photoreal: bubble atlas not loaded', error),
  );
  /**
   * The reef layer's picture of this frame (half resolution), which the film lenses; a neutral
   * 1x1 picture with the lens off while the reef gives none.
   */
  const reefBackdrop = () => pickBackdrop<Texture>(reef, Texture.WHITE);
  if (webgl2)
    void Promise.all([
      loadReefSteps(),
      loadPicture(ARENA_FILM_FILE, {
        addressModeU: 'repeat',
        addressModeV: 'clamp-to-edge',
        autoGenerateMipmaps: false,
      }),
    ]).then(
      ([keys, strip]) => {
        if (destroyed) {
          for (const key of keys) {
            key.sand.destroy();
            key.coral.destroy();
          }
          strip.source.destroy();
          return;
        }
        reef.setKeys(keys);
        film.setStrip(strip);
      },
      (error: unknown) => console.warn('photoreal: pictures not loaded, today’s look stays', error),
    );
  let last = performance.now(),
    textAt = 0,
    frames = 0,
    callsInWindow = 0,
    framesInWindow = 0,
    bubbles = 0;
  return {
    background: reef.root,
    walls: film.root,
    filmLayer,
    film: hook,
    drawScene(world, fields, view, efficient) {
      const light = fieldLight(world);
      spriteFilm?.setLight(light);
      if (!reef.ready || !film.ready) return false;
      const places = fields.map(({ field, transform }) => ({
        key: field,
        col: field.col,
        row: field.row,
        x: view.rootX + transform.x,
        y: view.rootY + transform.y,
      }));
      const current = places.find((place) => place.key === world.field) ?? places[0];
      const origin = current
        ? anchor.update(current, places)
        : { x: view.width / 2, y: view.height / 2 };
      reef.update(view, origin, light, efficient, fields);
      film.update(fields);
      const backdrop = reefBackdrop();
      shaderFilm?.setScene({
        background: backdrop.picture.source,
        lens: backdrop.lens,
        rootX: view.rootX,
        rootY: view.rootY,
        width: view.width,
        height: view.height,
        light,
      });
      return true;
    },
    frame(world) {
      readout.hide(world.mapMode === 2);
      const now = performance.now();
      stats.push(now, now - last);
      last = now;
      callsInWindow += counter.take();
      framesInWindow++;
      if (frames++ % COUNT_EVERY_FRAMES === 0) bubbles = visibleBubbles(world);
      if (now - textAt < TEXT_EVERY_MS) return;
      textAt = now;
      readout.show({
        fps: stats.fps(now),
        worstMs: stats.worst(now),
        drawCalls: framesInWindow > 0 ? callsInWindow / framesInWindow : 0,
        bubbles,
        route: choice.route,
        reason: choice.reason,
        depth: depthOf(world),
      });
      callsInWindow = 0;
      framesInWindow = 0;
    },
    destroy() {
      destroyed = true;
      // The renderer drops its handle with this call, so the tank views get no hook after it.
      shaderFilm?.destroy();
      spriteFilm?.destroy();
      filmLayer.destroy({ children: true });
      atlas?.destroy();
      atlas = null;
      reef.destroy();
      film.destroy();
      counter.destroy();
      readout.destroy();
      delete window.__soaptankPhotoreal;
    },
  };
}
