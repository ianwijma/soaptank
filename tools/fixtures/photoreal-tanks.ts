/**
 * Photoreal for a fixture with its own Pixi app and lone `TankView`s: the film, the live guns and
 * the shield dome, put together as in `render/photoreal/thumbnail.ts`. Steady and at film time 0.
 * The film is a layer above the tank containers, so capture the app's canvas (or `root`), never a
 * `view.container` alone. Fixture bundle only.
 */
import { Container, Texture, type Application, type WebGLRenderer } from 'pixi.js';
import type { AssetPack } from '../../src/game/assets/asset-pack';
import type { PoseReader } from '../../src/game/core/art/pose-store';
import type { Tank, TankDesign } from '../../src/game/core/types';
import { NO_FIELD_LIGHT } from '../../src/game/core/world-light';
import type { ArtTextures } from '../../src/game/render/art-textures';
import { loadFilmAtlas } from '../../src/game/render/photoreal/film-atlas';
import { FilmMotion, motionRules } from '../../src/game/render/photoreal/film-motion';
import { ShaderFilm } from '../../src/game/render/photoreal/film-shader';
import { GunLive } from '../../src/game/render/photoreal/gun-live';
import { ShieldLayer } from '../../src/game/render/photoreal/shield-layer';
import { TankView } from '../../src/game/render/tank-view';
import { visibleBubbleSprites } from './bubble-sprites';
import { fixtureTankLook } from './tank-look';

/** Guns that are not up after this long (ms) are a failure. */
const GUNS_MS = 30000;

export async function photorealTanks(app: Application, pack: AssetPack, textures: ArtTextures) {
  const renderer = app.renderer as WebGLRenderer,
    tankLook = fixtureTankLook(renderer.resolution);
  if (!tankLook.look) throw new Error('A photoreal fixture cannot run with look=classic');
  const atlas = await loadFilmAtlas(),
    motion = new FilmMotion();
  motion.setRules(motionRules(true, true));
  const guns = new GunLive(renderer),
    film = new ShaderFilm(() => renderer.resolution, motion, guns),
    shields = new ShieldLayer(() => film.active);
  shields.setReduced(true);
  film.setAtlas(atlas);
  const root = new Container(),
    tanks = new Container();
  root.addChild(tanks, film.root, shields.root);
  app.stage.addChild(root);
  const scene = () =>
    film.setScene({
      background: Texture.WHITE.source,
      lens: false,
      rootX: 0,
      rootY: 0,
      width: app.screen.width,
      height: app.screen.height,
      light: NO_FIELD_LIGHT,
      time: 0,
    });
  // From here on the film is active, so a view leaves its bubbles and shields to it.
  scene();
  // What the views handed over in the latest `draw`.
  let bubbles = 0,
    domes: { radius: number; alpha: number }[] = [];
  const drawTank = film.drawTank.bind(film),
    drawDomes = shields.draw.bind(shields);
  film.drawTank = (tank, matrix, circles, count) => {
    bubbles += count;
    drawTank(tank, matrix, circles, count);
  };
  shields.draw = (tank, circles, matrix) => {
    domes.push(...circles.map(({ radius, alpha }) => ({ radius, alpha })));
    drawDomes(tank, circles, matrix);
  };

  const frame = (shown: [TankView, Tank][]) => {
    bubbles = 0;
    domes = [];
    scene();
    film.beginFrame();
    shields.beginFrame();
    for (const [view, tank] of shown) {
      view.update(tank);
      view.drawFilm(tank);
      view.drawShield(tank);
    }
    film.endFrame();
    shields.endFrame();
    app.render();
    const sprites = shown.reduce((sum, [view]) => sum + visibleBubbleSprites(view), 0);
    return { bubbles, sprites, domes };
  };

  return {
    root,
    /** The film (bubbles and guns) and the dome layer, for a fixture that measures one of them. */
    film: film.root,
    shields: shields.root,
    /**
     * Forgets what the film remembers of these tanks, so that a bubble which went away does not
     * stay popping in a picture at a fixed time: the picture then follows the tank's state alone.
     */
    forget(...tanks: Tank[]) {
      for (const tank of tanks) motion.forget(tank.uid);
    },
    /** A tank view that draws photoreal; the caller places its container and destroys it. */
    view(design: TankDesign, poses: PoseReader) {
      const view = new TankView(design, pack, textures, poses, tankLook.look);
      view.film = film;
      view.shieldHook = shields;
      tanks.addChild(view.container);
      return view;
    },
    /** Waits until the gun models of these designs are up. Call before the first `draw` of them. */
    async ready(...designs: TankDesign[]) {
      const types = designs.flatMap((design) =>
        design.parts.map((part) => part.type).filter((type) => type >= 2000),
      );
      guns.hold(1, types);
      guns.prefetch(types);
      const deadline = performance.now() + GUNS_MS;
      for (;;) {
        guns.warmSome(4);
        const status = guns.status(types);
        if (status === 'ready') return;
        if (status === 'failed') throw new Error('A gun model did not load');
        if (performance.now() > deadline) throw new Error(`Guns not up after ${GUNS_MS} ms`);
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
    },
    /** One frame of these views, and what the film and the dome got for it. */
    draw(...shown: [TankView, Tank][]) {
      const drawn = frame(shown);
      if (!drawn.bubbles || drawn.sprites)
        throw new Error(
          `Not a photoreal picture: ${drawn.bubbles} film bubbles, ${drawn.sprites} sprites`,
        );
      return drawn;
    },
    /** As `draw`, for a frame which may hold no bubble (a wiped tank, or no tank at all). */
    drawBare(...shown: [TankView, Tank][]) {
      const drawn = frame(shown);
      if (drawn.sprites) throw new Error(`Not a photoreal picture: ${drawn.sprites} sprites`);
      return drawn;
    },
    /** Destroy the views first. */
    destroy() {
      film.destroy();
      guns.destroy();
      shields.destroy();
      atlas.destroy();
      tankLook.destroy();
      root.destroy({ children: true });
    },
  };
}
