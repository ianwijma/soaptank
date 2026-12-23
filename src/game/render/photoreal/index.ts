// The photoreal test's renderer module (docs/photoreal-test-spec.md): loaded by one dynamic
// `import()` in `pixi-renderer.ts`, only with the hidden switch on. Without the switch nothing of
// it is fetched. It draws the readout (package 1), the reef background and the giant arena
// bubble's wall (package 4), and the tanks' soap film (package 8): the live film shader (route B,
// the default) or baked sprites (route A, the fallback), both through the tank views' film hook.

import { Container, Texture, type WebGLRenderer } from 'pixi.js';
import type { PhotorealFilm } from '../../core/photoreal-switch';
import type { Field } from '../../core/types';
import type { World } from '../../simulation/world';
import type { TankFilmHook, TankShieldHook } from '../tank-film-hook';
import type { FxRecord } from '../../core/types';
import { ShieldLayer } from './shield-layer';
import type { CentreOf } from './shield-state';
import { fieldLight } from '../world-light-source';
import { ArenaFilm, type RimLevel } from './arena-film';
import { ClearedPulse } from './cleared-pulse';
import { PickupGlow } from './pickup-glow';
import { PinataGlow, withPinataGlow } from './pinata-glow';
import { ARENA_FILM_FILE, loadPicture } from './assets';
import { depthOf, requestDepthJump } from './depth-jump';
import { DrawCounter } from './draw-counter';
import { loadFilmAtlas, type FilmAtlas } from './film-atlas';
import { FilmMotion, motionRules } from './film-motion';
import { pickBackdrop, pickRoute } from './film-route';
import { filmShaderWorks, ShaderFilm } from './film-shader';
import { JourneyFilm, journeyShaderWorks } from './journey-film';
import { ownBubbleRadius } from './journey-state';
import { ShotWatch, type ShotLike } from './ripple';
import { ShotLayer } from './shot-layer';
import type { ShotInput, ShotMoved, ShotPlace, SpecialExtras } from './shot-pack';
import { renderTimeMs } from '../render-clock';
import { SpriteFilm } from './tank-film-sprites';
import { FrameStats, memoryMegabytes, Readout } from './readout';
import { GunLive, gunModeFromSearch, textureBytes, type FiredShot } from './gun-live';
import { firstFrameReadiness, type Readiness } from './first-frame';
import { ReefAnchor, type FieldPlace } from './reef-keys';
import { destroyReefPictures, loadReefSteps, ReefView } from './reef';

declare global {
  interface Window {
    /** Set by the photoreal module, for tests: its presence says the switch is on. */
    __soaptankPhotoreal?: boolean;
    /** Tests only: draw the journey layer with nothing bent, to compare it with the arena film. */
    __soaptankJourneyForce?: boolean;
    /** Tests and captures only: set it before the run to have `__soaptankJourney` kept up to date. */
    __soaptankJourneyProbe?: boolean;
    /** The journey of this draw, when the probe is on: its phase and its step counters. */
    __soaptankJourney?: {
      phase: string;
      age: number;
      planned: number;
      tiny: number;
      events: { pinch: number; touch: number; pop: number; mergeEnd: number } | null;
      /** The own bubble's radius and the press bulge of arena A, in layer px. */
      rb: number;
      bump: number;
    } | null;
  }
}

/** What the journey needs of this draw: where the player's tank is drawn, and the draw's alpha. */
export interface PhotorealJourney {
  avatar: { x: number; y: number; scale: number };
  alpha: number;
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
   * The shield dome (decision 232): the renderer hands it to the tank views, which then leave
   * out today's flat circle. Its layer is part of `filmLayer`.
   */
  readonly shields: TankShieldHook;
  /**
   * The sim's FX records of this draw (the one drain): the `shield-hit` ones make the dome react.
   * `centreOf` gives the centre of the tank with an id, where it is in the field.
   */
  noteFx(records: readonly FxRecord[], centreOf: CentreOf): void;
  /**
   * True once the film is in: the pinch-off journey's bubble (or, without its shader, a film
   * bubble round the avatar) replaces the rules' flat bubble under the avatar, which the renderer
   * then never draws.
   */
  readonly journeyBubble: boolean;
  /**
   * Places the reef and the arena walls for this draw. True once the pictures are in: then the
   * renderer leaves out the fields' discs and gates, which the walls replace.
   */
  drawScene(
    world: World,
    fields: readonly PhotorealField[],
    view: PhotorealView,
    efficient: boolean,
    /** Reduced motion (decision 150): no wobble, no dent, no ripple. */
    reduced?: boolean,
    /** The pinch-off journey (package 7b): the drawn avatar and the draw's alpha. */
    journey?: PhotorealJourney,
  ): boolean;
  /**
   * The shots of one field this draw, for the ripples: a shot that ends near the arena wall makes
   * a ring wave on the arena film. Called once per field per draw, after `drawScene`.
   */
  noteShots(field: Field, shots: ArrayLike<ShotLike>): void;
  /** The steel tracers (decision 205): the renderer puts this into its shot layer, on top. */
  readonly shotLayer: Container;
  /** True when a part of the layer could not be made (the shot layer on a WebGL2 context). */
  readonly broken: boolean;
  /**
   * The glow and trail behind the XP bubbles flying to the player (decision 231). The renderer puts
   * `pickupGlow.layer` into its pickup art once, calls `begin`, one `add` per drawn pickup, then `end`.
   */
  readonly pickupGlow: PickupGlow;
  /** Once per draw before the shots of the fields, and once after them. */
  beginShots(): void;
  endShots(): void;
  /**
   * Draws one shot as a steel tracer when its kind has that look. True when it took the shot (the
   * renderer then skips its own drawing of it); false leaves the shot to today's look. The shot is
   * read, never changed. `light` is the depth light of this draw.
   */
  drawShot(
    transform: ShotPlace,
    b: ShotInput,
    moved: ShotMoved | undefined,
    light: number,
    extras?: SpecialExtras,
  ): boolean;
  /**
   * Whether the first frame of this world can be the photoreal look: the reef, the arena film, the
   * bubble atlas and the guns of the field are in (`ready`), still loading (`wait`), or will not
   * come (`failed`). The renderer keeps the canvas hidden until it is not `wait`.
   */
  readiness(world: World): Readiness;
  /**
   * Puts one loaded gun's next texture on the GPU without drawing it: after a restored graphics
   * context a gun out of view must be up too before `readiness` is `ready`.
   */
  warmGuns(): void;
  /** The share of the field's guns that are up on the GPU, 0 to 1. */
  progress(world: World): number;
  /** Shows the readout, which starts hidden so it does not show over the wait for the first frame. */
  reveal(): void;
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

/** The weapon part types of the tanks in the world's current field (player and enemies). */
export function* fieldWeapons(world: World): Generator<number> {
  // During a crossing the next field's tanks are about to come: their guns go up on the way.
  const next = world.transit?.next.enemies ?? [];
  for (const tank of [world.player, ...world.currentWrapper.enemies, ...next])
    for (const part of tank.design.parts) if (part.type >= 2000) yield part.type;
}

export function attachPhotoreal(
  renderer: WebGLRenderer,
  host: HTMLElement,
  filmChoice: PhotorealFilm = 'shader',
  /** The readout and its depth buttons: test mode (`?photoreal=1`) only. */
  showReadout = false,
): PhotorealHandle {
  window.__soaptankPhotoreal = true;
  const counter = new DrawCounter(renderer.gl);
  const stats = new FrameStats();
  const readout = showReadout ? new Readout(host, requestDepthJump) : null;
  readout?.hold(true);
  const reef = new ReefView(renderer);
  const film = new ArenaFilm();
  const clearedPulse = new ClearedPulse();
  const pickupGlow = new PickupGlow();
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
  // The wobble, dents and ripples (package 5): one motion for whichever route draws the film.
  const motion = new FilmMotion();
  const watches = new WeakMap<Field, ShotWatch>();
  // The guns (package 9): live models, baked sprites or today's rings (`guns=` in the address).
  const gunLive = new GunLive(
    gunModeFromSearch(window.location.search),
    webgl2 ? gl : null,
    renderer,
  );
  const shaderFilm = choice.route === 'B' ? new ShaderFilm(resolution, motion, gunLive) : null;
  const spriteFilm = choice.route === 'A' ? new SpriteFilm(resolution, motion, gunLive) : null;
  // The piñata's green halo lies under the film (decisions 240 and 242); the hook adds it.
  const pinataGlow = new PinataGlow();
  const hook: TankFilmHook = withPinataGlow((shaderFilm ?? spriteFilm)!, pinataGlow);
  const filmLayer = new Container();
  filmLayer.addChild(pinataGlow.layer, (shaderFilm ?? spriteFilm)!.root);
  // The shield domes lie over the film: today's circle lay over the tank's parts as well.
  const shields = new ShieldLayer(() => hook.active);
  filmLayer.addChild(shields.root);
  // The pinch-off journey (package 7b): its shader must compile and link here, else the crossing is
  // today's slide with the new arena edge.
  const journeyCheck = webgl2 ? journeyShaderWorks(gl) : { ok: false, log: '' };
  if (journeyCheck.log)
    console.warn('photoreal: journey shader failed, no journey', journeyCheck.log);
  const journey = journeyCheck.ok ? new JourneyFilm(resolution) : null;
  // The steel tracers: instanced shaders on this GL context, so WebGL2 only; else today's shots.
  let shotLayer: ShotLayer | null = null;
  const shotRoot = new Container();
  if (webgl2) {
    try {
      shotLayer = new ShotLayer();
      shotRoot.addChild(shotLayer.root);
    } catch (error) {
      console.warn('photoreal: shot layer failed, today’s shots stay', error);
    }
  }
  const walls = new Container();
  walls.addChild(film.root);
  if (journey) walls.addChild(journey.root);
  let atlas: FilmAtlas | null = null;
  // What the first frame waits for (`readiness`).
  let atlasState: 'loading' | 'loaded' | 'failed' = 'loading',
    pictures: 'loading' | 'loaded' | 'failed' = webgl2 ? 'loading' : 'loaded';
  // The bubble atlas: the film sprites of route A, the gun collars of both routes.
  void loadFilmAtlas().then(
    (loaded) => {
      atlasState = 'loaded';
      if (destroyed) {
        loaded.destroy();
        return;
      }
      atlas = loaded;
      shaderFilm?.setAtlas(loaded);
      spriteFilm?.setAtlas(loaded);
    },
    (error: unknown) => {
      // Route A's film sprites and both routes' gun collars need it: the look fails (drop-style stays).
      atlasState = 'failed';
      console.warn('photoreal: bubble atlas not loaded', error);
    },
  );
  /**
   * The reef layer's picture of this frame, which the film lenses; a neutral
   * 1x1 picture with the lens off while the reef gives none.
   */
  const reefBackdrop = () => pickBackdrop<Texture>(reef, Texture.WHITE);
  if (webgl2)
    void Promise.allSettled([
      loadReefSteps(),
      loadPicture(ARENA_FILM_FILE, {
        addressModeU: 'repeat',
        addressModeV: 'clamp-to-edge',
        autoGenerateMipmaps: false,
      }),
    ]).then(([keysResult, stripResult]) => {
      const keys = keysResult.status === 'fulfilled' ? keysResult.value : null,
        strip = stripResult.status === 'fulfilled' ? stripResult.value : null;
      if (!keys || !strip || destroyed) {
        // One load failing (or the handle gone) frees the one that did load.
        if (keys) destroyReefPictures(keys);
        if (strip) strip.source.destroy();
        if (destroyed) return;
        pictures = 'failed';
        const failure =
          keysResult.status === 'rejected'
            ? keysResult.reason
            : stripResult.status === 'rejected'
              ? stripResult.reason
              : null;
        console.warn('photoreal: pictures not loaded, today’s look stays', failure);
        return;
      }
      reef.setKeys(keys);
      film.setStrip(strip);
      journey?.setStrip(strip);
      pictures = 'loaded';
    });
  // Scratch records of `drawScene`, reused every frame (nothing keeps them past the call).
  const places: FieldPlace[] = [],
    fallbackOrigin = { x: 0, y: 0 },
    rimScratch: { time: number; field?: Field; level?: RimLevel; dark?: number } = {
      time: 0,
      dark: 0,
    },
    bubbleScratch = { x: 0, y: 0, r: 0 };
  let last = performance.now(),
    textAt = 0,
    frames = 0,
    callsInWindow = 0,
    framesInWindow = 0,
    bubbles = 0;
  return {
    background: reef.root,
    walls,
    filmLayer,
    film: hook,
    shields,
    noteFx(records, centreOf) {
      shields.noteFx(records, centreOf);
    },
    get journeyBubble() {
      // The journey's own bubble, or the film bubble that stands in for it, replaces the flat disc.
      return film.ready;
    },
    drawScene(world, fields, view, efficient, reduced = false, journeyDraw) {
      const light = fieldLight(world);
      spriteFilm?.setLight(light);
      // Efficiency Mode: no wobble, no ripple animation; reduced motion: no wobble, dent or ripple.
      const rules = motionRules(efficient, reduced);
      motion.setRules(rules);
      shields.setReduced(reduced);
      // In the rules' transit the wall press lets go, so the tank springs back to round.
      motion.setTransit(!!world.transit);
      film.setRipples(rules.ripple);
      if (!reef.ready || !film.ready) return false;
      // The place records are reused from frame to frame (no allocation in the draw).
      let current: FieldPlace | undefined;
      for (let i = 0; i < fields.length; i++) {
        const { field, transform } = fields[i]!;
        const place = (places[i] ??= { key: field, col: 0, row: 0, x: 0, y: 0 });
        place.key = field;
        place.col = field.col;
        place.row = field.row;
        place.x = view.rootX + transform.x;
        place.y = view.rootY + transform.y;
        if (field === world.field) current = place;
      }
      places.length = fields.length;
      current ??= places[0];
      let origin: { x: number; y: number };
      if (current) origin = anchor.update(current, places);
      else {
        origin = fallbackOrigin;
        fallbackOrigin.x = view.width / 2;
        fallbackOrigin.y = view.height / 2;
      }
      reef.update(view, origin, light, efficient, fields, reduced);
      const backdrop = reefBackdrop();
      // The journey draws the arenas it bends itself: the arena film leaves those out.
      let hidden: ReadonlySet<Field> | undefined;
      if (journey && journeyDraw) {
        journey.setScene({
          background: backdrop.picture.source,
          lens: backdrop.lens,
          rootX: view.rootX,
          rootY: view.rootY,
          width: view.width,
          height: view.height,
        });
        const drawn = journey.update(
          world,
          fields,
          journeyDraw.avatar,
          journeyDraw.alpha,
          efficient,
          window.__soaptankJourneyForce === true,
        );
        hidden = drawn.hidden;
        if (window.__soaptankJourneyProbe)
          window.__soaptankJourney = drawn.draw
            ? {
                phase: drawn.draw.shapes.phase,
                age: drawn.draw.age,
                planned: drawn.draw.planned,
                tiny: drawn.draw.shapes.tiny.length,
                events: drawn.draw.shapes.events,
                rb: drawn.draw.rb,
                bump: drawn.draw.shapes.a.bump[2],
              }
            : null;
      }
      // The cleared pulse (decision 231): only the current field pulses; reduced motion freezes the
      // rim's time (steady, slightly brighter rim instead of the animation).
      const frame = world.stats.frames;
      // The piñata's glow pulses by the frame counter; reduced motion and Efficiency Mode hold it.
      pinataGlow.setFrame(frame, reduced || efficient);
      const here = world.currentWrapper;
      clearedPulse.update(here, here.cleared, world.stats.visited, frame);
      rimScratch.time = reduced ? 0 : frame;
      rimScratch.field = here;
      rimScratch.level = clearedPulse.level(here, frame, reduced);
      // Dark water (deep, low light) lifts the rim; render only.
      rimScratch.dark = Math.min(1, Math.max(0, 1 - light));
      film.update(fields, renderTimeMs(), hidden, rimScratch);
      // Without the journey's own shader a film bubble round the avatar stands in for the flat disc.
      if (!journey && journeyDraw && world.transit) {
        bubbleScratch.x = journeyDraw.avatar.x;
        bubbleScratch.y = journeyDraw.avatar.y;
        bubbleScratch.r = ownBubbleRadius(world.player.radius * journeyDraw.avatar.scale);
        film.setBubble(bubbleScratch);
      } else film.setBubble(null);
      motion.setArenas(film.placed);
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
    noteShots(field, shots) {
      // A gun that fired kicks back (render only; the shots are read, not changed).
      gunLive.noteShots(shots as unknown as ArrayLike<FiredShot>);
      if (!motion.rules.ripple) return;
      let watch = watches.get(field);
      if (!watch) watches.set(field, (watch = new ShotWatch()));
      watch.update(shots, field.scale, (angle) => film.ripple(field, angle, renderTimeMs()));
    },
    shotLayer: shotRoot,
    broken: webgl2 && !shotLayer,
    pickupGlow,
    beginShots() {
      shotLayer?.begin();
    },
    endShots() {
      shotLayer?.end();
    },
    drawShot(transform, b, moved, light, extras) {
      return shotLayer ? shotLayer.draw(transform, b, moved, light, extras) : false;
    },
    reveal() {
      readout?.hold(false);
    },
    readiness(world) {
      return firstFrameReadiness({
        loads: webgl2,
        pictures,
        atlas: atlasState,
        reefReady: reef.ready,
        filmReady: film.ready,
        gunsPending: gunLive.pending(fieldWeapons(world)),
      });
    },
    warmGuns() {
      gunLive.warmSome(1);
    },
    progress(world) {
      return gunLive.progress(fieldWeapons(world));
    },
    frame(world) {
      readout?.hide(world.mapMode === 2);
      const now = performance.now();
      stats.push(now, now - last);
      last = now;
      callsInWindow += counter.take();
      framesInWindow++;
      if (frames++ % COUNT_EVERY_FRAMES === 0) {
        bubbles = visibleBubbles(world);
        // The weapons of every tank of the field, in view or not, are about to come: load their guns.
        gunLive.prefetch(fieldWeapons(world));
      }
      if (!readout || now - textAt < TEXT_EVERY_MS) return;
      textAt = now;
      readout.show({
        fps: stats.fps(now),
        worstMs: stats.worst(now),
        drawCalls: framesInWindow > 0 ? callsInWindow / framesInWindow : 0,
        bubbles,
        route: choice.route,
        reason: choice.reason,
        depth: depthOf(world),
        memoryMb: memoryMegabytes({
          // The reef's pieces and its film-sized picture, the film's data texture and the arena
          // strip, the bubble atlas, and the loaded guns: what was made.
          reef: reef.bytes,
          film: (shaderFilm?.dataBytes ?? 0) + (film.ready ? textureBytes(1024, 64) : 0),
          atlas: atlas ? textureBytes(2048, 2048) : 0,
          guns: gunLive.bytes,
        }),
        guns: {
          mode: gunLive.mode,
          triangles: gunLive.triangles,
          instances: gunLive.instances,
          warmMs: gunLive.worstWarmMs,
        },
      });
      callsInWindow = 0;
      framesInWindow = 0;
    },
    destroy() {
      destroyed = true;
      // The renderer drops its handle with this call, so the tank views get no hook after it.
      shaderFilm?.destroy();
      spriteFilm?.destroy();
      shields.destroy();
      filmLayer.destroy({ children: true });
      gunLive.destroy();
      shotLayer?.destroy();
      shotRoot.destroy({ children: true });
      atlas?.destroy();
      atlas = null;
      reef.destroy();
      journey?.destroy();
      pickupGlow.destroy();
      pinataGlow.destroy();
      film.destroy();
      counter.destroy();
      readout?.destroy();
      delete window.__soaptankPhotoreal;
    },
  };
}
