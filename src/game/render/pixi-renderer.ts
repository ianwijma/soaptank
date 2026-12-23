import { Application, Container, Graphics, Sprite, Texture, type WebGLRenderer } from 'pixi.js';
import type { AssetPack, Raster } from '../assets/asset-pack';
import { ArtBuckets } from '../assets/art-buckets';
import { FIRST_FRAME_TIMEOUT_MS, waitForFirstFrame } from './photoreal/first-frame';
import { DrawFailures, TIMED_OUT, withDeadline } from './photoreal/startup-guard';
import type { LoadPacer } from '../assets/load-steps';
import { DEFAULT_HUD_LAYOUT, type HudLayout } from '../core/hud-layout';
import type { PoseReader } from '../core/art/pose-store';
import { DEG } from '../core/math';
import {
  boxOrigin,
  coverRect,
  SHAKE_MARGIN,
  viewGeometry,
  type ViewGeometry,
} from '../core/view-geometry';
import { collapseShakeCorrection, drawnShake, NO_SHAKE } from './drawn-shake';
import {
  ARTWORK_MEMORY_BUDGET,
  ARTWORK_SCALE,
  FALLBACK_MAX_TEXTURE_SIZE,
  STAGE_ANTIALIAS,
  UNSCALED,
  artworkBytes,
  stageResolution,
  type ArtworkBucketInput,
  type RenderScale,
} from './sharpness';
import { FieldDisc, type FieldDiscMesh } from './field-disc';
import { renderTimeMs } from './render-clock';
import { fieldLight } from './world-light-source';
import { MainBackgroundView } from './main-background-view';
import type { Field, FxRecord, Look, Pickup, Settings, Tank } from '../core/types';
import type { World } from '../simulation/world';
import { whipSamples } from '../simulation/whip';
import { drawProjectile } from './projectile-view';
import { ArtTextures } from './art-textures';
import { MinimapView } from './minimap-view';
import { HudView } from './hud-view';
import { hudSkinFor } from './hud-skin';
import { DewdropAtlas, type DewdropFrames } from './dewdrop-atlas';
import { DropAtlas, type DropFrames } from './dewdrop-drops';
import { DewdropSpriteLayer } from './dewdrop-sprites';
import { ShotDropView } from './dewdrop-shot-view';
import { drawsAsDrops, drawsAsHeavyDrop, pickupRadius } from './dewdrop-shots';
import { bubbleColor, bubbleSide, type TankLook } from './dewdrop-tank';
import type { HitFxEnv } from './fx/fx-system';
import { EditSliderView } from './edit-slider-view';
import { FieldCaptions } from './field-captions';
import { FieldGates } from './field-gates';
import { TacticalHudView } from './tactical-hud-view';
import { TankView } from './tank-view';
import { GROWTH_BUBBLE } from './growth-colors';
import { CombatEffectsView } from './combat-effects-view';
import { FxSystem, fxBudgetFor } from './fx/fx-system';
import {
  deviceReducedMotion,
  onDeviceReducedMotionChange,
  reducedMotionOn,
} from './reduced-motion';
import { BeamView } from './beam-view';
import { fieldPoint, type FieldTransform } from './field-transform';
import { MotionHistory } from './motion-history';
import { blendProjectile, MotionView, recordWorld, tetherTarget } from './motion-view';
import type { Placement } from './motion-history';
import { projectEffects, projectLowerEffectMasks } from './effect-projection';
import { HeldPicture, screenHoldsFlashes, screenHoldsPicture } from './held-picture';
import { markGameDraw } from './game-busy';
import { FieldUnderAvatarView } from './field-under-avatar-view';

/**
 * What one `draw` came to. `ok`: nothing is wrong (a picture went through, or was left as it is).
 * `waiting`: nothing to show yet (context lost, a new layer still loading). `failed`: the draw threw.
 * `layer-failed`: the photoreal layer will not come.
 */
export type DrawOutcome = 'ok' | 'waiting' | 'failed' | 'layer-failed';

export class GameRenderer {
  app = new Application();
  root = new Container();
  fields = new Container();
  entities = new Container();
  underAvatars = new Container();
  private underAvatarNodes = new Map<Field, FieldUnderAvatarView>();
  projectiles = new Container();
  pickupArt = new Container();
  private shotLayers = new Map<Field, Graphics>();
  /** The `col,row` FX key of each field, built once per field object. */
  private readonly fieldKeys = new WeakMap<Field, string>();
  private pickupNodes = new Map<Pickup, Graphics>();
  private combatEffects?: CombatEffectsView;
  private readonly fxSystem = new FxSystem();
  private readonly beamView = new BeamView(this.projectiles, this.fxSystem);
  /** Visible beams, rope meshes and whether a splash shows, as of the last draw. */
  beamStats() {
    return this.beamView.beamStats();
  }
  mapArt = new Container();
  private minimap?: MinimapView;
  private hud?: HudView;
  private editSlider?: EditSliderView;
  private captions?: FieldCaptions;
  private gates = new FieldGates();
  private tacticalHud?: TacticalHudView;
  overlay = new Graphics();
  screenEffects = new Container();
  private rasterTextures = new ArtTextures(true);
  private ownedTextures: Texture[] = [];
  /** The fixtures' own background picture and its texture; null when the game supplies it. */
  private backgroundView: MainBackgroundView | null = null;
  private backgroundTexture: Texture | null = null;
  private tankNodes = new Map<Tank, TankView>();
  private actorLayers = new Map<Field, Container>();
  private fieldNodes = new Map<Field, FieldDiscMesh>();
  private fieldDisc?: FieldDisc;
  /** The artwork at the scale bucket the screen needs; the tank views draw from its `view`. */
  private buckets?: ArtBuckets;
  private art: AssetPack;
  /** What the bucket rule needs to know about this pack and GPU. */
  private artNeed?: Omit<ArtworkBucketInput, 'resolution' | 'magnification' | 'current'>;
  private drawCount = 0;
  private player?: Tank;
  private background: Sprite | null = null;
  private destroyed = false;
  private history = new MotionHistory();
  private renderScale: RenderScale = UNSCALED;
  private view: ViewGeometry = viewGeometry();
  private appliedResolution = 0;
  private appliedSize = { width: 0, height: 0 };
  private appliedEfficient: boolean | null = null;
  /** The initial state before the first `init` or `draw`; the look in play always comes from the settings. */
  private appliedLook: Look = 'classic';
  /** The device's `prefers-reduced-motion`, kept fresh by a listener (decision 150). */
  private deviceReduced = deviceReducedMotion();
  private readonly stopDeviceWatch = onDeviceReducedMotionChange((reduced) => {
    this.deviceReduced = reduced;
  });
  /** The motion level last given to the effect systems; null until the first apply. */
  private appliedReduced: boolean | null = null;
  /** Whether a heavy shot wobbles: off in efficiency mode (art plan budgets). */
  private appliedWobble = true;
  /** Reduced motion and efficiency to the FX budget, the views and the shots. Only on a change. */
  private applyMotion(settings: Settings) {
    const reduced = reducedMotionOn(settings, this.deviceReduced);
    if (reduced === this.appliedReduced && settings.efficient === this.motionEfficient) return;
    this.appliedReduced = reduced;
    this.motionEfficient = settings.efficient;
    this.appliedWobble = !settings.efficient;
    this.fxSystem.setBudget(fxBudgetFor({ efficient: settings.efficient, reduced }));
    this.fxSystem.setReducedMotion(reduced);
    this.beamView.setReducedMotion(reduced);
    this.beamView.setWobble(this.appliedWobble);
    for (const node of this.tankNodes.values()) node.setReducedMotion(reduced);
    this.shotBubbles?.setReducedMotion(reduced);
    this.shotBubbles?.setWobble(this.appliedWobble);
  }
  private motionEfficient: boolean | null = null;
  /** The look the last `init` or `draw` was given. Later steps branch on it; nothing does yet. */
  get look(): Look {
    return this.appliedLook;
  }
  private heldPicture = new HeldPicture();
  /**
   * Set by whoever shows the game to the player: the picture holds behind the screens that cover
   * it (`screenHoldsPicture`). Left off, every draw follows the world (fixtures that stage a
   * stopped world by hand).
   */
  holdBehindScreens = false;
  /** Whether an upgrade or edit menu is up. The owner of the menus supplies it. */
  menuOpen: () => boolean = () => false;
  constructor(
    public assets: AssetPack,
    private externalMainEffects = false,
  ) {
    this.art = assets;
  }
  /** How big the stage is shown; the next `draw` applies the matching canvas resolution. */
  setRenderScale(scale: RenderScale) {
    this.renderScale = scale;
  }
  /**
   * Leaves out the fields' faint lettering (the tutorial and the logo), as under the pause screen's
   * settings; the next `draw` applies it.
   */
  captionsHidden = false;
  /** Whether the lettering is in the picture as last drawn. */
  get captionsShown() {
    return this.captions?.root.visible ?? false;
  }
  /**
   * On an upright phone only: leaves the player's tank and the bubble under it out of the picture
   * held behind pause, as behind its settings and tank information; the next `draw` applies it.
   */
  avatarHidden = false;
  /** Whether the tank is in the picture as last drawn. */
  get avatarShown() {
    return this.underAvatars.visible;
  }
  private hudLayout = DEFAULT_HUD_LAYOUT;
  /** Counts layout changes; a held picture is built again after one. */
  private hudLayouts = 0;
  /** Where the HUD goes in the view; the next `draw` applies it. */
  setHudLayout(layout: HudLayout) {
    if (layout === this.hudLayout) return;
    this.hudLayout = layout;
    this.hudLayouts++;
  }
  /**
   * The view the canvas covers: its visible area is the canvas's size in stage pixels, and the
   * simulation box sits centred in it. The next `draw` resizes the canvas. Never set (the fixtures'
   * stages), it is the 550x450 view with the box filling it.
   */
  setView(view: ViewGeometry) {
    this.view = view;
  }
  /**
   * Where the box's top left is in the canvas, in stage pixels: everything drawn in box coordinates
   * is moved by it. The view carries the place the stylesheet laid the box at (whole CSS pixels),
   * so the canvas and the DOM overlays agree to the pixel.
   */
  private origin() {
    return boxOrigin(this.view);
  }
  /** The backing store is rounded to whole pixels; the canvas is still shown at the view's size. */
  private keepViewSize() {
    this.app.canvas.style.width = `${this.view.visible.width}px`;
    this.app.canvas.style.height = `${this.view.visible.height}px`;
  }
  private stageResolution(settings: Settings) {
    return stageResolution({
      ...this.renderScale,
      stageWidth: this.view.visible.width,
      stageHeight: this.view.visible.height,
      efficient: settings.efficient,
      maxCanvasSide: this.gpuCanvasSide,
    });
  }
  /** The GPU's largest texture and renderbuffer side, once the renderer has started and says. */
  private gpuCanvasSide?: number;
  async init(host: HTMLElement, settings: Settings) {
    const resolution = this.stageResolution(settings);
    this.appliedSize = { width: this.view.visible.width, height: this.view.visible.height };
    // Our own canvas, so that even a start that fails half way gives its context back.
    const own = typeof document === 'undefined' ? undefined : document.createElement('canvas');
    const started = this.app.init({
      canvas: own,
      width: this.view.visible.width,
      height: this.view.visible.height,
      backgroundAlpha: 0,
      antialias: STAGE_ANTIALIAS,
      resolution,
      autoDensity: true,
      autoStart: false,
      preference: 'webgl',
      powerPreference: 'low-power',
    });
    try {
      await started;
    } catch (error) {
      own?.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
      throw error;
    }
    // Given up while it started: it never reaches the page.
    if (this.destroyed) return this.dispose();
    this.app.canvas.setAttribute('aria-hidden', 'true');
    // Added after Pixi's own listener, so Pixi has rebuilt its GPU state when this one runs.
    this.app.canvas.addEventListener('webglcontextrestored', this.contextRestored);
    this.app.canvas.addEventListener('webglcontextlost', this.contextGone);
    host.appendChild(this.app.canvas);
    this.host = host;
    // Switch on: nothing of the game shows until `awaitPhotoreal` says the photoreal look is ready.
    if (this.photoreal) this.app.canvas.style.visibility = 'hidden';
    if (this.photoreal) {
      // The whole startup, the module fetches included, is bounded by `FIRST_FRAME_TIMEOUT_MS`
      // from here (`awaitPhotoreal` counts from the same moment).
      this.photorealStartedAt = performance.now();
      // A failure here (the module will not load, the effect will not start) leaves the normal look.
      try {
        // Outside the test mode a context without WebGL2 does not attach (and does not even fetch
        // the module): the drop-style New look stays (decision 268).
        const webgl2 = (this.app.renderer as WebGLRenderer).context?.webGLVersion === 2;
        if (!this.photorealTest && !webgl2) throw new Error('WebGL2 is not available');
        const loaded = await withDeadline(
          import(/* webpackChunkName: "photoreal" */ './photoreal/index'),
          FIRST_FRAME_TIMEOUT_MS,
        );
        if (loaded === TIMED_OUT) throw new Error('the photoreal module did not load in time');
        this.photorealModule = loaded;
      } catch (error) {
        this.photorealStartFailed(error);
      }
    }
    if (this.destroyed) return;
    this.appliedResolution = resolution;
    this.keepViewSize();
    this.appliedEfficient = settings.efficient;
    this.appliedLook = settings.look;
    this.applyMotion(settings);
    this.app.canvas.style.imageRendering = settings.efficient ? 'pixelated' : 'auto';
    if (!this.externalMainEffects) {
      // The fixtures' own background (the game draws it as a separate canvas).
      const backgroundView = new MainBackgroundView(this.view);
      backgroundView.setLook(settings.look, fieldLight(null));
      backgroundView.draw();
      const texture = Texture.from(backgroundView.canvas);
      this.backgroundView = backgroundView;
      this.backgroundTexture = texture;
      this.ownedTextures.push(texture);
      this.background = new Sprite(texture);
      const origin = this.origin();
      this.background.position.set(-origin.x, -origin.y);
      this.app.stage.addChild(this.background);
    }
    this.app.stage.addChild(this.root, this.screenEffects, this.mapArt, this.overlay);
    this.minimap = new MinimapView();
    this.mapArt.addChild(this.minimap.root);
    this.hud = new HudView();
    this.mapArt.addChild(this.hud.root);
    this.editSlider = new EditSliderView();
    this.mapArt.addChild(this.editSlider.root);
    this.tacticalHud = new TacticalHudView();
    this.mapArt.addChild(this.tacticalHud.root);
    this.captions = new FieldCaptions();
    this.combatEffects = new CombatEffectsView(this.view);
    this.screenEffects.addChild(this.combatEffects.screen);
    this.root.addChild(
      this.fields,
      this.gates.root,
      this.captions.root,
      this.combatEffects.bottom,
      this.underAvatars,
      this.pickupArt,
      this.entities,
      this.projectiles,
      this.combatEffects.top,
      this.fxSystem.container,
    );
    this.fieldDisc = new FieldDisc();
    this.stageBuilt = true;
    if (this.photoreal)
      try {
        this.attachLayer();
      } catch (error) {
        this.photorealStartFailed(error);
      }
    const gl = (this.app.renderer as WebGLRenderer).gl;
    // The first resolution was chosen before the GPU could be asked; the next draw applies this.
    const textureLimit = gl?.getParameter(gl.MAX_TEXTURE_SIZE) as number | undefined,
      renderbufferLimit = gl?.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number | undefined;
    this.gpuCanvasSide =
      textureLimit && renderbufferLimit ? Math.min(textureLimit, renderbufferLimit) : undefined;
    // The pack is the base (ARTWORK_SCALE); the game draws from the bucket the screen needs.
    this.artNeed = {
      maxTextureSize: textureLimit || FALLBACK_MAX_TEXTURE_SIZE,
      sizes: [...this.assets.leaves.values()].map((r) => ({ width: r.width, height: r.height })),
      baseBytes: artworkBytes(this.assets.rasters(), ARTWORK_SCALE),
      budget: ARTWORK_MEMORY_BUDGET,
    };
    this.buckets = new ArtBuckets(this.assets, {
      prepare: (rasters, pacer, stop) => this.uploadAhead(rasters, pacer, stop),
      onSwap: () => this.swapBucket(),
      onRelease: (rasters) => this.rasterTextures.release(rasters),
    });
    this.art = this.buckets.view;
  }
  private host?: HTMLElement;
  /** The `photoreal/` module, once `init` has fetched it; `attachLayer` makes its layer from it. */
  private photorealModule?: Pick<typeof import('./photoreal/index'), 'attachPhotoreal'>;
  /** True once `init` has made the stage the photoreal layers go into. */
  private stageBuilt = false;
  /** True once `showPhotoreal` has run: a layer attached later shows its readout at once. */
  private revealed = false;
  /**
   * True once the run's first picture is in, or for a renderer that repairs it. From then on no
   * failure leads to another look: it is reported, and the repair (`services/game-picture`) acts.
   * Before that, a failure still leaves the normal look (decision 268).
   */
  inRun = false;
  /** Told of the context's loss and return while `inRun`. */
  onContext?: (event: 'lost' | 'restored') => void;
  private photorealStartFailed(error: unknown) {
    if (this.inRun) throw error;
    this.detachLayer();
    this.photoreal = false;
    delete window.__soaptankPhotoreal;
    console.warn('Photoreal look could not start; using the normal look.', error);
    this.onPhotorealFailed?.();
  }
  /**
   * Makes the photoreal layer and puts its parts into the stage, with new textures from the files
   * and pictures in memory. A no-op while one is on, and before `init` has the module.
   */
  attachLayer() {
    const module = this.photorealModule;
    if (this.destroyed || this.photorealHandle || !module || !this.host) return;
    const handle = module.attachPhotoreal(
      this.app.renderer as WebGLRenderer,
      this.host,
      this.photorealFilm,
      this.photorealTest,
    );
    // A layer that lacks a part is no layer for a running game.
    if (this.inRun && handle.broken) {
      handle.destroy();
      throw new Error('a part of the photoreal layer could not be made');
    }
    this.photorealHandle = handle;
    // The photoreal test's reef under everything, its arena walls where the gates are.
    this.app.stage.addChildAt(handle.background, 0);
    this.root.addChildAt(handle.walls, this.root.getChildIndex(this.gates.root) + 1);
    // The tanks' soap film: above every tank, below the shots and effects.
    this.root.addChildAt(handle.filmLayer, this.root.getChildIndex(this.projectiles));
    // The steel tracers lie in the shot layer, kept on top of its other children each draw.
    this.projectiles.addChild(handle.shotLayer);
    // The glow and trail of the XP bubbles flying in (decision 231), under the pickup drops.
    this.pickupArt.addChildAt(handle.pickupGlow.layer, 0);
    if (this.revealed) handle.reveal();
  }
  /** Takes the photoreal layer off the stage and destroys it. A no-op without one. */
  detachLayer() {
    const handle = this.photorealHandle;
    if (!handle) return;
    this.photorealHandle = undefined;
    this.drawnWorld = undefined;
    for (const layer of [
      handle.background,
      handle.walls,
      handle.filmLayer,
      handle.shotLayer,
      handle.pickupGlow.layer,
    ])
      layer.removeFromParent();
    try {
      handle.destroy();
    } catch {
      // Nothing more to do for a layer that is gone.
    }
    for (const node of this.tankNodes.values()) node.film = node.shieldHook = undefined;
    this.gates.root.visible = true;
    for (const node of this.fieldNodes.values()) node.visible = true;
  }
  /**
   * Counts the times the textures went away (a bucket switch, a restored graphics context); a held
   * picture is rendered again after one.
   */
  private textureSwaps = 0;
  /**
   * True while the graphics context is lost (a phone takes it from a tab in the background):
   * nothing can be drawn or uploaded. Asked of the context itself, which is lost before the
   * browser's event says so. Only once `init` has resolved.
   */
  get contextLost() {
    return (this.app.renderer as WebGLRenderer).context.isLost;
  }
  /**
   * True while the player has no picture: from the loss of the graphics context until a whole
   * picture has been drawn on the restored one (with photoreal: the layer is ready, guns included).
   * Only once `init` has resolved.
   */
  get pictureLost() {
    return this.contextLost || this.renderedRestores !== this.contextRestores;
  }
  /** Counts the restored graphics contexts: what was uploaded before one is gone. */
  private contextRestores = 0;
  /** `contextRestores` as it was at the latest whole picture (see `draw`). */
  private renderedRestores = 0;
  private render() {
    this.app.render();
    if (this.photorealHandle && this.drawnWorld) this.photorealHandle.frame(this.drawnWorld);
  }
  /**
   * The hidden photoreal test switch, set by whoever shows the game before `init`. Only then is the
   * `photoreal/` module fetched; left off, nothing of it is loaded or run.
   */
  photoreal = false;
  /**
   * The developer's test mode (`?photoreal=1`, New look only): photoreal with the readout and
   * depth buttons, and today's route A (no fallback to the normal look) on a context without WebGL2.
   * Every other mode is the New look's photoreal, which falls back to the drop-style look.
   */
  photorealTest = false;
  /** Called when photoreal could not start or broke (the viewport marks the tab as failed). */
  onPhotorealFailed?: () => void;
  /**
   * With the photoreal switch on: keeps the canvas hidden, drawing the world unseen, until the
   * photoreal look can be the first frame (its reef, film, atlas and the field's guns are in), has
   * failed, or `FIRST_FRAME_TIMEOUT_MS` has passed; then it returns and `showPhotoreal` shows the canvas.
   * So the player never sees the normal look first. The world is not stepped here. A failure or a
   * timeout detaches photoreal for good (the drop-style look stays, late pictures change nothing)
   * and tells `onPhotorealFailed`, also when the wait itself throws.
   * Switch off: nothing happens at all.
   */
  async awaitPhotoreal(world: World, settings: Settings): Promise<void> {
    const restores = this.contextRestores;
    try {
      // The canvas and the readout are held since `init`; `showPhotoreal` lets them go.
      if (!this.photorealHandle) return;
      const ready = await waitForFirstFrame({
        startedAt: this.photorealStartedAt,
        // A restored graphics context brings a new layer: ask the one that is on.
        check: () => this.photorealHandle?.readiness(world) ?? 'wait',
        draw: () => this.draw(world, settings),
        // A hidden tab gets no animation frames: the timer keeps the wait (and its timeout) going.
        nextFrame: () =>
          new Promise<void>((resolve) => {
            const done = () => resolve();
            requestAnimationFrame(done);
            setTimeout(done, 100);
          }),
        now: () => performance.now(),
        cancelled: () => this.destroyed || !this.photoreal,
      });
      // Not ready, and not because the renderer is gone or photoreal went already: it failed or
      // the time ran out. A restore on the way is no failure: `pictureLost` holds the world until
      // the new layer is in.
      if (!ready && !this.destroyed && this.contextRestores === restores)
        this.disablePhotoreal(new Error('photoreal was not ready in time'), true);
    } catch (error) {
      // Never leave the game hidden: a wait that broke shows what there is (the normal look),
      // not "Graphics could not start".
      this.disablePhotoreal(error, true);
      this.showPhotoreal();
    }
  }
  /**
   * Shows the canvas and the readout that `init` held. Called with the start flash's first paint
   * (`GameViewport`), so the picture does not come before the flash. A no-op when nothing is held.
   */
  showPhotoreal() {
    this.revealed = true;
    this.app.canvas.style.visibility = '';
    this.photorealHandle?.reveal();
  }
  /** Which route the photoreal test draws the tank film with (the switch's `film`). */
  photorealFilm: 'sprite' | 'shader' = 'shader';
  private photorealHandle?: import('./photoreal/index').PhotorealHandle;
  /** When `init` began the photoreal startup (`performance.now()`): the clock of the 8 s bound. */
  private photorealStartedAt?: number;
  private photorealDrawFailures = new DrawFailures();
  /**
   * Switches the photoreal layer off for good: its layers leave the stage and the drop-style look
   * draws from the next frame. `failed`: photoreal broke (a draw that keeps throwing, a timeout),
   * so the tab is told (`onPhotorealFailed`); not failed: the player chose the Classic look.
   */
  private disablePhotoreal(error: unknown, failed: boolean) {
    if (!this.photorealHandle) return;
    if (failed) console.warn('photoreal: it failed, the normal look takes over.', error);
    this.photoreal = false;
    this.detachLayer();
    // The canvas is shown with the start flash (`showPhotoreal`), or already is.
    if (failed) this.onPhotorealFailed?.();
  }
  private drawnWorld?: World;
  /**
   * Renders the picture as last drawn once more, so the canvas can be read in this same task:
   * `preserveDrawingBuffer` is off, so a shown WebGL canvas reads empty. Behind a screen that holds
   * the picture (`screenHoldsPicture`) the scene is untouched, so this is the held picture of the
   * moment the hold began, before any dim (docs/feedback-plan.md, section 7). Nothing while the
   * graphics context is lost: then the canvas is blank and this answers false, so no picture of
   * the game is sent as if it were one.
   */
  present(): boolean {
    if (this.destroyed || this.pictureLost) return false;
    this.render();
    return true;
  }
  /**
   * The picture counts as lost until `draw` has made a whole one again: it is built in full, a held
   * one too. With photoreal the canvas is unseen meanwhile, so that guns do not pop in one by one.
   * Not `visibility`: the canvas still takes the player's input.
   */
  unsee() {
    this.contextRestores++;
    this.textureSwaps++;
    this.photorealDrawFailures.succeeded();
    if (this.photoreal && this.stageBuilt) this.app.canvas.style.opacity = '0';
  }
  /** Step A of a repair: the photoreal layer again, new, on the same context. Throws if it cannot. */
  reattach() {
    this.unsee();
    if (!this.photoreal || !this.stageBuilt) return;
    this.detachLayer();
    this.attachLayer();
  }
  private contextGone = () => {
    if (this.inRun) this.onContext?.('lost');
  };
  /**
   * Pixi makes its shaders, buffers and textures again from what it still holds (the artwork's
   * canvases included) as the next renders use them; the restored canvas is empty.
   *
   * The texture state is reset because Pixi 8.22 does not: `GlTextureSystem.contextChange` rebinds
   * units 0 to 15 only and keeps its record of what units 16 and up held. With 32 units, a source
   * recorded there counts as bound, is never bound on the new context and samples as opaque black
   * (the reef's pieces came back as black rectangles).
   *
   * In a run the repair decides what comes next; before the first picture the layer is attached
   * again here.
   */
  private contextRestored = () => {
    (this.app.renderer as WebGLRenderer).texture.resetState();
    if (this.inRun) {
      this.unsee();
      this.onContext?.('restored');
      return;
    }
    try {
      this.reattach();
    } catch (error) {
      console.warn('photoreal: the layer could not be attached again', error);
    }
  };
  /**
   * Upload a bucket's textures before the switch, one a frame, with their mipmaps: all at once in
   * the first frame that draws them, they would hold that frame up. It waits while the graphics
   * context is lost, and starts over after a restore; it is not done before both are past, since a
   * loss during the last upload takes them all too.
   */
  private async uploadAhead(rasters: readonly Raster[], pacer: LoadPacer, stop: () => boolean) {
    let restores = this.contextRestores,
      next = 0;
    while (next < rasters.length || this.contextLost || restores !== this.contextRestores) {
      await pacer.paint();
      if (stop()) return;
      if (this.contextLost) continue;
      if (restores !== this.contextRestores) {
        restores = this.contextRestores;
        next = 0;
      }
      // None when there are no pictures and only a restore kept the loop going.
      const raster = rasters[next++];
      if (raster)
        (this.app.renderer as WebGLRenderer).texture.initSource(
          this.rasterTextures.get(raster).source,
        );
    }
  }
  /** The tank views draw the new bucket: take its textures and drop the old ones. */
  private swapBucket() {
    this.textureSwaps++;
    for (const node of this.tankNodes.values()) node.retexture();
    this.rasterTextures.retain(new Set(this.art.rasters()));
    this.publishArt(); // a held picture is not drawn again, so the attributes would stay stale
  }
  /** Tell the artwork what the screen needs now; it decides the bucket and draws it. */
  private followArt(settings: Settings) {
    if (this.artNeed)
      this.buckets?.follow({
        ...this.artNeed,
        resolution: this.appliedResolution,
        magnification: 1,
      });
  }
  /** What the artwork is drawn at, for tests: the bucket, live textures, and the texels the player's
   * pictures have per stage pixel they cover (the smallest). Written on the canvas as `data-art-*`. */
  private publishArt() {
    const canvas = this.app.canvas,
      player = this.player && this.tankNodes.get(this.player);
    let density = Infinity;
    for (const { sprite, scale } of player?.sprites() ?? []) {
      const shown = sprite.texture.orig.width * scale;
      if (shown > 0) density = Math.min(density, sprite.texture.source.pixelWidth / shown);
    }
    canvas.dataset.artBucket = String(this.buckets?.bucket ?? ARTWORK_SCALE);
    canvas.dataset.artTextures = String(this.rasterTextures.count);
    canvas.dataset.artExtra = String(this.buckets?.extraRasters.length ?? 0);
    canvas.dataset.artBuildMs = String(Math.round(this.buckets?.lastBuild?.ms ?? 0));
    canvas.dataset.artDensity = Number.isFinite(density) ? density.toFixed(2) : '';
    // Where the HUD groups are painted, in canvas (view) pixels: `x,y,width,height`, or empty.
    const panels = this.hud?.paintedPanels(),
      rect = (r: { x: number; y: number; width: number; height: number } | null | undefined) =>
        r ? [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 100) / 100).join(',') : '';
    const map = this.minimap?.root.visible ? this.minimap.root.getBounds() : null;
    canvas.dataset.hudMinimap = rect(map && map.width > 0 ? map : null);
    canvas.dataset.hudBars = rect(panels?.bars);
    canvas.dataset.hudWeapons = rect(panels?.weapons);
  }
  private fieldNode(field: Field) {
    let node = this.fieldNodes.get(field);
    if (!node) {
      node = this.fieldDisc!.mesh();
      node.scale.set(field.scale);
      this.fields.addChild(node);
      this.fieldNodes.set(field, node);
    }
    return node;
  }
  /**
   * Smooth motion: call once after every `World.step` and every `World.artworkFrame`. The next
   * draws blend from the placements seen here to the world's next ones. Never calling it, or
   * drawing with alpha 1, draws the world exactly as it is.
   */
  frame(world: World) {
    recordWorld(this.history, world);
  }
  private holds(world: World) {
    return this.holdBehindScreens && screenHoldsPicture(world.mode, this.menuOpen());
  }
  /**
   * The blend a draw at `alpha` shows. A held picture is built from the latest step: a hold can
   * begin between two steps, and holding that half-way blend would jump when the picture is built
   * again or the world runs again.
   */
  motion(world: World, alpha: number) {
    return new MotionView(this.history, world, this.holds(world) ? 1 : alpha);
  }
  /** How far a draw at `alpha` holds the camera back, for the background behind this canvas. */
  cameraLag(world: World, alpha: number) {
    return this.motion(world, alpha).cameraLag();
  }
  /** The one Dewdrop atlas of this renderer, shared by every tank view; made at the first need. */
  private dewdropAtlas?: DewdropAtlas;
  /** The world light of the last draw: what the new look's tank bubbles are baked for. */
  private tankLight = 1;
  private tankLookOf?: TankLook;
  private tankLook(): TankLook {
    return (this.tankLookOf ??= {
      look: 'new',
      atlas: (this.dewdropAtlas ??= new DewdropAtlas()),
      light: () => this.tankLight,
      resolution: () => this.appliedResolution,
    });
  }
  private shotAtlas() {
    return (this.dewdropAtlas ??= new DewdropAtlas());
  }
  /** The baked drops of shots and growth bubbles (`dewdrop-drops.ts`); made at the first need. */
  private drops?: DropAtlas;
  private dropAtlas() {
    return (this.drops ??= new DropAtlas());
  }
  /** The new look's shots, their trails and their drops, above the per-field shot Graphics. */
  private shotBubbles?: ShotDropView;
  private shotSprites() {
    if (!this.shotBubbles) {
      this.shotBubbles = new ShotDropView(
        { drops: () => this.dropAtlas(), film: () => this.shotAtlas() },
        this.projectiles,
      );
      this.shotBubbles.setReducedMotion(this.appliedReduced ?? false);
      this.shotBubbles.setWobble(this.appliedWobble);
    }
    return this.shotBubbles;
  }
  /** The new look's growth bubbles. */
  private pickupBubbles?: DewdropSpriteLayer;
  private pickupSprites() {
    if (!this.pickupBubbles) {
      this.pickupBubbles = new DewdropSpriteLayer();
      this.pickupArt.addChild(this.pickupBubbles.container);
    }
    return this.pickupBubbles;
  }
  /** What the new look's hit effects ask of the world: the tank's colour set, a part's size, a tank's centre. */
  private hitTankOf(id: number): Tank | undefined {
    for (const tank of this.tankNodes.keys()) if (tank.uid === id) return tank;
    return undefined;
  }
  /** New look: tells the struck tank's view which part was hit or degraded (squash and shrink). */
  private noteHits(records: readonly FxRecord[], now: number) {
    for (let i = 0; i < records.length; i++) {
      const rec = records[i]!;
      if ((rec.kind !== 'hit' && rec.kind !== 'degrade') || rec.part === null) continue;
      const tank = this.hitTankOf(rec.tankId),
        node = tank && this.tankNodes.get(tank);
      if (!tank || !node) continue;
      if (rec.kind === 'hit') node.noteHit(rec.part, rec.angle - tank.rotation, now);
      else node.noteDegrade(rec.part, now);
    }
  }
  private hitEnvOf?: HitFxEnv;
  private hitEnv(): HitFxEnv {
    return (this.hitEnvOf ??= {
      light: 1,
      frames: (id) => {
        const tank = this.hitTankOf(id);
        if (!tank) return undefined;
        const light = this.tankLight;
        return (this.dewdropAtlas ??= new DewdropAtlas()).frames(
          light,
          bubbleColor(bubbleSide(tank), light),
        );
      },
      partRadius: (id, key) => {
        const tank = this.hitTankOf(id);
        if (tank)
          for (const part of tank.design.parts)
            if (part.key === key) return part.radius * part.scale;
        return 0;
      },
      center: (id, out) => {
        const tank = this.hitTankOf(id);
        if (!tank) return false;
        out.x = tank.x;
        out.y = tank.y;
        return true;
      },
    });
  }
  private tank(
    t: Tank,
    transform: FieldTransform,
    parent: Container,
    poses: PoseReader,
    blended?: Placement,
    /** The avatar sits at its transform's origin: only its angles are blended. */
    avatar = false,
    /** False when the tank is not shown this draw: its bubbles are then not given to the film. */
    shown = true,
  ) {
    let node = this.tankNodes.get(t);
    if (node && (node.design !== t.design || node.look !== this.appliedLook)) {
      node.destroy();
      this.tankNodes.delete(t);
      node = undefined;
    }
    if (!node) {
      node = new TankView(
        t.design,
        this.art,
        this.rasterTextures,
        poses,
        this.appliedLook === 'new' ? this.tankLook() : undefined,
      );
      node.setReducedMotion(this.appliedReduced ?? false);
      this.tankNodes.set(t, node);
    }
    if (node.container.parent !== parent) parent.addChild(node.container);
    // The photoreal film draws this tank's bubbles instead of its sprites (`tank-film-hook.ts`).
    node.film = this.photorealHandle?.film;
    node.shieldHook = this.photorealHandle?.shields;
    node.update(t, blended?.angles);
    const point = fieldPoint(blended && !avatar ? { x: blended.x, y: blended.y } : t, transform);
    node.container.position.set(point.x, point.y);
    node.container.scale.set(transform.scale);
    if (shown) {
      node.drawFilm(t);
      node.drawShield(t);
    }
    return node;
  }
  /** Where the player's tank is drawn and the draw's alpha, for the photoreal pinch-off journey. */
  private journeyAvatar(world: World, transform: FieldTransform, alpha: number) {
    const point = fieldPoint(world.player, transform);
    return { avatar: { x: point.x, y: point.y, scale: transform.scale }, alpha };
  }
  /**
   * `alpha` in [0, 1) is the fraction of a step that has passed since the latest rule step: the
   * picture blends from the previous step's placement to the latest (see `frame`). The default 1
   * draws the latest state.
   */
  draw(world: World, settings: Settings, alpha = 1): DrawOutcome {
    this.rendered = null;
    // The Classic look never draws photoreal, not even in the test mode: a look changed mid-run
    // detaches it at once. Not a failure. Classic -> New attaches at the next `init`.
    if (settings.look === 'classic') {
      this.disablePhotoreal(null, false);
      // Also without a layer, when a restore could not attach one: nothing to wait for now.
      if (this.renderedRestores !== this.contextRestores) this.photoreal = false;
    }
    // After a restore the picture is built in full each time, a held one too, until it is whole:
    // the layer ready and one draw gone through. These draws upload the guns.
    const restoring = this.renderedRestores !== this.contextRestores;
    let whole = false;
    if (restoring) {
      // Restored with no layer to show it: nothing is drawn, rather than another look.
      if (this.photoreal && !this.photorealHandle) return 'waiting';
      // A new layer: the held picture's scene is built again. Without one it is only rendered
      // again (`textureSwaps`), so it stays the picture of the moment the hold began.
      if (this.photorealHandle) this.heldPicture.forget();
      // Guns out of view are never uploaded by a draw.
      this.photorealHandle?.warmGuns();
      const readiness = this.photorealHandle?.readiness(world) ?? 'ready';
      if (readiness === 'failed' && this.inRun) return 'layer-failed';
      whole = readiness === 'ready';
    }
    const drawn = (): DrawOutcome => {
      if (this.contextLost) return 'waiting';
      if (!restoring) return 'ok';
      if (!whole) return 'waiting';
      this.renderedRestores = this.contextRestores;
      this.app.canvas.style.opacity = '';
      return 'ok';
    };
    // In a run a draw that throws is only reported: no look is dropped for it.
    if (!this.photorealHandle && !this.inRun) {
      this.drawFrame(world, settings, alpha);
      return drawn();
    }
    // Before the first picture, a photoreal draw that throws repeatedly switches the photoreal layer
    // off, then the normal look is drawn: the same failing handle is never tried again.
    try {
      this.drawFrame(world, settings, alpha);
      this.photorealDrawFailures.succeeded();
      return drawn();
    } catch (error) {
      if (this.inRun) {
        // What was noted as held may never have reached the canvas.
        this.heldPicture.forget();
        console.warn('a draw failed', error);
        return 'failed';
      }
      if (!this.photorealDrawFailures.failed()) {
        console.warn('photoreal: a draw failed', error);
        return 'failed';
      }
      this.disablePhotoreal(error, true);
      // The first draw of the normal look can fail on the same broken state: that frame is lost,
      // and the run goes on (the next frame draws again), not stops.
      try {
        this.drawFrame(world, settings, alpha);
      } catch (fallbackError) {
        console.warn('photoreal: the normal look failed to draw once', fallbackError);
      }
      return 'failed';
    }
  }
  /**
   * What the latest `draw` put on the canvas, for the frozen copy, which must be taken in the same
   * task: a picture that moves on (`live`), a held one (`held`), or nothing (null).
   */
  rendered: 'live' | 'held' | null = null;
  private drawFrame(world: World, settings: Settings, alpha: number) {
    if (this.contextLost) return;
    if (this.photorealHandle) this.drawnWorld = world;
    const motion = this.motion(world, alpha);
    const resolution = this.stageResolution(settings),
      { width, height } = this.view.visible;
    if (
      resolution !== this.appliedResolution ||
      width !== this.appliedSize.width ||
      height !== this.appliedSize.height
    ) {
      this.appliedResolution = resolution;
      this.appliedSize = { width, height };
      this.app.renderer.resize(width, height, resolution);
      this.keepViewSize();
      this.combatEffects?.setView(this.view);
    }
    this.followArt(settings);
    this.player = world.player;
    this.appliedLook = settings.look;
    this.applyMotion(settings);
    if (this.appliedLook === 'new') this.tankLight = fieldLight(world);
    if (this.backgroundView?.setLook(settings.look, fieldLight(world))) {
      // A new look or light: the picture is painted again and the texture reads it again.
      this.backgroundView.draw();
      this.backgroundTexture?.source.update();
    }
    // The one drain of the sim's FX records, every frame in both looks.
    const now = renderTimeMs();
    const records = world.drainFx();
    const hitEnv = this.hitEnv();
    hitEnv.light = this.tankLight;
    this.fxSystem.ingest(records, this.appliedLook, now, hitEnv);
    if (this.appliedLook === 'new') this.noteHits(records, now);
    this.beamView.noteContacts(records);
    // Photoreal only: the shield dome reacts where a shot was stopped (decision 232).
    this.photorealHandle?.noteFx(records, (id) => this.hitTankOf(id));
    this.fxSystem.update(now);
    if (settings.efficient !== this.appliedEfficient) {
      this.appliedEfficient = settings.efficient;
      this.app.canvas.style.imageRendering = settings.efficient ? 'pixelated' : 'auto';
    }
    const offset = this.externalMainEffects ? NO_SHAKE : drawnShake(world, settings);
    const correction = collapseShakeCorrection(world, settings);
    const held = this.holds(world);
    const action = this.heldPicture.next(
      held,
      resolution,
      [
        1,
        offset.x,
        offset.y,
        correction.x,
        correction.y,
        world.revision,
        this.hudLayouts,
        width,
        height,
        // Photoreal leaving (or arriving) and a look change rebuild a held picture: it must not
        // keep the film's picture, with the tanks and the field hidden for it.
        this.photorealHandle ? 1 : 0,
        this.appliedLook === 'new' ? 1 : 0,
      ],
      this.textureSwaps,
    );
    if (action === 'draw') markGameDraw();
    // On an upright phone the pause pieces would lie on the field's hint text and the large map's
    // frame, so the picture held behind pause is without them.
    const bare = held && this.hudLayout.upright && world.mode === 'paused' && !this.menuOpen();
    // The lettering comes and goes under a pause screen, whose picture is held: it is switched
    // in the picture as it stands, which is then rendered again. Building it anew would lose what
    // the held picture carries of its moment, such as a screen flash.
    const lettering = !this.captionsHidden && !bare;
    // The tank behind an upright phone's pause settings and tank information, switched likewise.
    const avatar = !(bare && this.avatarHidden);
    const switched =
      (!!this.captions && this.captions.root.visible !== lettering) ||
      this.underAvatars.visible !== avatar;
    if (switched) {
      if (this.captions) this.captions.root.visible = lettering;
      this.underAvatars.visible = avatar;
      const node = this.tankNodes.get(world.player);
      if (node) node.container.visible = avatar;
    }
    if (action === 'keep' && !switched) return;
    if (action !== 'draw') {
      this.render();
      this.rendered = held ? 'held' : 'live';
      return;
    }
    this.overlay.clear();
    // The stage is in box coordinates (the box's top left is its origin), as everything drawn in
    // it was laid out; the canvas reaches beyond the box to the view's edges.
    const origin = this.origin();
    this.app.stage.position.set(offset.x + origin.x, offset.y + origin.y);
    // The HUD groups are placed in VIEW coordinates (see `hud-layout.ts`): take the box's origin
    // back off, so they are not shifted twice. The tactical HUD's positions are in view pixels
    // around the visible centre; it rides on the avatar (the box centre), which is where the
    // rounded origin puts it, a fraction of a pixel off the view's centre.
    this.mapArt.position.set(-origin.x, -origin.y);
    this.tacticalHud?.root.position.set(
      origin.x + this.view.box.cx - this.view.visible.cx,
      origin.y + this.view.box.cy - this.view.visible.cy,
    );
    this.root.position.set(this.view.box.cx, this.view.box.cy);
    this.root.scale.set(1);
    const activeFields = world.attachedFields().map(({ field }) => field);
    this.captions?.update(world, motion);
    if (this.minimap) this.minimap.root.visible = !(bare && world.mapMode === 2);
    // Project renderable owners only; obsolete wrapper projections must not retain
    // historical worlds. The simulation retains identities and poses.
    for (const [field, view] of this.underAvatarNodes)
      if (!activeFields.includes(field)) {
        view.destroy();
        this.underAvatarNodes.delete(field);
      }
    for (const field of activeFields) {
      world.fieldDisplays.requireResolvedGeometry(field);
      const read = world.fieldDisplays.read(field);
      let view = this.underAvatarNodes.get(field);
      if (!view) {
        view = new FieldUnderAvatarView(read);
        this.underAvatarNodes.set(field, view);
        this.underAvatars.addChild(view.root);
      }
      view.update(read, motion.field(field), motion.avatarUnder(field));
    }

    for (const [field, node] of this.fieldNodes)
      if (!activeFields.includes(field)) {
        node.destroy();
        this.fieldNodes.delete(field);
      }
    const states = world.attachedFields().map((state) => ({
      ...state,
      transform: motion.field(state.field, 'actors'),
    }));
    const walls: Parameters<FieldGates['update']>[1][number][] = [];
    for (const { field } of states) {
      const node = this.fieldNode(field),
        transform = motion.field(field, 'background'),
        scale = transform.scale;
      node.visible = world.fieldDisplays.read(field).root.rooted;
      node.alpha = transform.alpha ?? 1;
      node.position.set(transform.x, transform.y);
      node.scale.set(scale);
      if (node.visible) walls.push({ field, transform });
    }
    this.gates.update(world, walls);
    if (this.photorealHandle) {
      // The photoreal test: once its pictures are in, its walls stand in for discs and gates.
      const replaced = this.photorealHandle.drawScene(
        world,
        walls,
        {
          rootX: origin.x + this.view.box.cx,
          rootY: origin.y + this.view.box.cy,
          width,
          height,
        },
        settings.efficient,
        this.appliedReduced ?? false,
        // The pinch-off journey follows the tank where it is drawn.
        this.journeyAvatar(world, motion.avatar(), alpha),
      );
      // The journey's own bubble stands in for the rules' bubble under the avatar.
      if (this.photorealHandle.journeyBubble)
        for (const view of this.underAvatarNodes.values()) view.root.visible = false;
      this.photorealHandle.background.position.set(-origin.x, -origin.y);
      this.gates.root.visible = !replaced;
      if (replaced) for (const node of this.fieldNodes.values()) node.visible = false;
    }
    // Setup places HUD last; attaching a new field raises the screen layer at first crossing.
    const screenInFront = world.transit !== null || world.connections.size > 0;
    if (
      this.app.stage.getChildIndex(this.screenEffects) >
        this.app.stage.getChildIndex(this.mapArt) !==
      screenInFront
    )
      this.app.stage.swapChildren(this.screenEffects, this.mapArt);
    // Actual enemyLayer children, including empty/deactivated and display-only clips.
    // Field transforms remain the separate presentation adapter above.
    this.photorealHandle?.film?.beginFrame();
    this.photorealHandle?.shields.beginFrame();
    const tanks = states.flatMap(({ field, transform }, index) => {
      let layer = this.actorLayers.get(field);
      if (!layer) {
        layer = new Container();
        this.actorLayers.set(field, layer);
        this.entities.addChild(layer);
      }
      this.entities.setChildIndex(layer, index);
      layer.visible = (transform.alpha ?? 1) !== 0;
      return [...world.actorParents.owned(field)].map((tank, childIndex) => {
        const view = this.tank(
          tank,
          transform,
          layer,
          world.poses,
          motion.tank(tank, field),
          false,
          layer.visible,
        );
        layer.setChildIndex(view.container, childIndex);
        return { tank, transform, field: field as Field | undefined };
      });
    });
    const playerTransform = motion.avatar();
    const playerNode = this.tank(
      world.player,
      playerTransform,
      this.entities,
      world.poses,
      motion.tank(world.player),
      true,
      avatar,
    );
    this.photorealHandle?.film?.endFrame();
    this.photorealHandle?.shields.endFrame();
    playerNode.container.visible = avatar;
    tanks.push({ tank: world.player, transform: playerTransform, field: undefined });
    const retained = new Set(tanks.map(({ tank }) => tank));
    for (const [tank, node] of this.tankNodes)
      if (!retained.has(tank)) {
        node.destroy();
        this.tankNodes.delete(tank);
      }
    for (const [field, layer] of this.actorLayers)
      if (!activeFields.includes(field)) {
        layer.destroy();
        this.actorLayers.delete(field);
      }
    // The avatar is a sibling above the field enemy layers, not one of their children.
    this.entities.setChildIndex(playerNode.container, this.entities.children.length - 1);
    for (const nodes of [this.shotLayers])
      for (const [field, graphics] of nodes)
        if (!activeFields.includes(field)) {
          graphics.destroy();
          nodes.delete(field);
        }
    this.beamView.prune(activeFields);
    for (const graphics of this.shotLayers.values()) graphics.clear();
    const newLook = this.appliedLook === 'new',
      light = newLook ? fieldLight(world) : 0;
    // The new look's shot bubbles, one frame set per colour and frame; classic keeps no layer.
    const shots = newLook ? this.shotSprites() : undefined;
    // The atlas film of this frame for the pickups: it is never tinted.
    let film: DewdropFrames<Texture> | undefined;
    if (shots) shots.begin(light, this.appliedResolution);
    else this.shotBubbles?.clear();
    this.photorealHandle?.beginShots();
    for (const { runtime, field } of states) {
      const transform = motion.layer(field, 'bullet');
      let drawing = this.shotLayers.get(field);
      if (!drawing) {
        drawing = new Graphics();
        this.shotLayers.set(field, drawing);
        this.projectiles.addChild(drawing);
      }
      drawing.position.set(transform.x, transform.y);
      drawing.scale.set(transform.scale);
      // The FX layer of this field sits where the shot layer does: records are field-local.
      let fieldKey = this.fieldKeys.get(field);
      if (fieldKey === undefined) {
        fieldKey = `${field.col},${field.row}`;
        this.fieldKeys.set(field, fieldKey);
      }
      this.fxSystem.placeField(fieldKey, transform.x, transform.y, transform.scale);
      this.photorealHandle?.noteShots(field, runtime.bullets);
      for (const b of runtime.bullets) {
        if (b.dead) continue;
        const owner =
          b.kind === 'turret' ? tanks.find(({ tank }) => tank.uid === b.owner) : undefined;
        const moved = motion.bullet(b, field);
        // The photoreal test's steel tracers take the slug and torpedo kinds (decision 205), and
        // "Steel and glass" the special kinds (decision 206): a turret needs its tether target, a
        // whip its samples.
        if (this.photorealHandle) {
          // The tether ends at the owner's smoothed place, in field pixels like the shot.
          const home = owner && (motion.tank(owner.tank, owner.field) ?? owner.tank),
            extras =
              b.kind === 'turret'
                ? { tether: home && { x: home.x, y: home.y } }
                : b.kind === 'whip'
                  ? { whip: whipSamples(b) }
                  : undefined;
          if (this.photorealHandle.drawShot(transform, b, moved, light, extras)) continue;
        }
        if (newLook && (b.kind === 'beam' || b.kind === 'healBeam')) {
          // The Dewdrop beam replaces both the art and the plain line; it follows the same
          // smoothed origin and heading as the classic line (`blendProjectile`).
          this.beamView.draw(field, transform, b, moved, light);
          continue;
        }
        const target =
          owner && tetherTarget(b, moved, motion.tank(owner.tank, owner.field) ?? owner.tank);
        if (shots && (drawsAsDrops(b) || drawsAsHeavyDrop(b))) {
          // Every shot is drawn as Dewdrop drops: the light ones in their classic silhouette, the
          // heavy ones as one big wobbling drop with a trail.
          shots.draw(b, moved, transform, field, drawing, target);
          continue;
        }
        if (moved) blendProjectile(drawing, b, moved);
        try {
          if (drawProjectile(drawing, b, target)) continue;
          if (b.artPose && !b.artPose.placements.length) continue;
          const color = b.enemy ? 0xdf6688 : 0xff503b;
          if (b.kind === 'whip') {
            for (const p of whipSamples(b)) {
              drawing
                .circle(p.x, p.y, 5)
                .fill({ color: 0xffcf46, alpha: 0.8 })
                .stroke({ color: 0xffffae, alpha: 0.7, width: 1 });
            }
          } else if (b.kind === 'beam' || b.kind === 'healBeam') {
            const ex = b.x + Math.cos(b.angle * DEG) * (b.beamLength ?? b.speed),
              ey = b.y + Math.sin(b.angle * DEG) * (b.beamLength ?? b.speed);
            drawing
              .moveTo(b.x, b.y)
              .lineTo(ex, ey)
              .stroke({ color: b.kind === 'beam' ? 0xc9faff : 0x7dffad, width: 2, alpha: 0.85 });
          } else if (b.kind === 'turret') {
            drawing
              .circle(b.x, b.y, 8)
              .fill({ color: 0xa9b4ee, alpha: 0.3 })
              .stroke({ color: 0xf5ebff, width: 1 });
            drawing
              .circle(b.x, b.y, Math.max(1, (b.build ?? 1) * 1.4))
              .fill({ color: 0xe1dbff, alpha: 0.6 });
          } else if (b.kind === 'mine' || b.kind === 'seekerMine') {
            drawing
              .circle(b.x, b.y, 4)
              .fill({
                color: b.kind === 'mine' ? 0xc7a5df : 0x79adb4,
                alpha: b.kind === 'seekerMine' ? 0.35 : 0.8,
              })
              .stroke({ color: 0xffffff, width: 0.5, alpha: 0.6 });
          } else {
            const dx = Math.cos(b.angle * DEG),
              dy = Math.sin(b.angle * DEG);
            drawing
              .moveTo(b.x - dx * 7, b.y - dy * 7)
              .lineTo(b.x, b.y)
              .stroke({
                color: b.status ? 0xba7cdf : color,
                width: Math.max(1, b.radius),
                alpha: 0.7 * (b.artAlpha ?? 1),
              });
            drawing
              .circle(b.x, b.y, Math.max(0.9, b.radius * 0.65))
              .fill({ color: b.enemy ? 0xf5c9e4 : 0xfff2bf, alpha: b.artAlpha ?? 1 });
          }
        } finally {
          if (moved) drawing.restore();
        }
      }
    }
    if (this.photorealHandle) {
      this.photorealHandle.endShots();
      const tracers = this.photorealHandle.shotLayer;
      if (this.projectiles.getChildIndex(tracers) !== this.projectiles.children.length - 1)
        this.projectiles.setChildIndex(tracers, this.projectiles.children.length - 1);
    }
    if (shots) {
      shots.end();
      // The drops lie over the per-field shot Graphics whatever order the session made them in:
      // a session that starts in the new look adds the layer first, one that starts in classic
      // adds the Graphics first. Only the layer moves, so classic's own order is untouched.
      const layer = shots.layer.container;
      let top = -1;
      for (const drawing of this.shotLayers.values())
        top = Math.max(top, this.projectiles.getChildIndex(drawing));
      if (top > this.projectiles.getChildIndex(layer)) this.projectiles.setChildIndex(layer, top);
    }
    this.beamView.endFrame();
    const displayedPickups = new Set<Pickup>();
    // The new look draws growth bubbles as green drop sprites; classic keeps its Graphics.
    const pickups = newLook ? this.pickupSprites() : undefined;
    let pickupDrops: DropFrames<Texture> | undefined;
    if (pickups) pickups.begin();
    else this.pickupBubbles?.clear();
    // Photoreal only: a glow and a short trail on the pickups that move (decision 231).
    const pickupGlow = this.photorealHandle?.pickupGlow;
    pickupGlow?.setReduced(this.appliedReduced ?? false);
    pickupGlow?.begin();
    let pickupIndex = 0;
    for (const { field } of states) {
      const transform = motion.field(field, 'life');
      for (const b of world.pickupDisplays.owned(field)) {
        const clip = world.pickupDisplays.read(b)!.clip;
        displayedPickups.add(b);
        const moved = motion.pickup(b, field);
        const point = fieldPoint(moved ? { x: moved.x, y: moved.y } : b, transform);
        const authoredScale =
          clip.symbol === 1820 ? 2.2500152587890625 : clip.symbol === 1817 ? 1.6759185791015625 : 1;
        const pulse = (clip.pose.placements[0]?.matrix.a ?? authoredScale) / authoredScale;
        const r = pickupRadius(clip.symbol);
        if (pickups) {
          // Growth bubbles are green drops, the classic green at every light (#166), at the
          // classic size, pulse and alpha.
          pickupDrops ??= this.dropAtlas().frames(light, 'pickup', GROWTH_BUBBLE.body);
          film ??= this.shotAtlas().frames(light, bubbleColor('player', light));
          const size = r * transform.scale * pulse;
          // The mock's growth bubble: the film sits on a body 1.25 times the pickup's radius.
          pickups.drop(
            pickupDrops,
            film,
            point.x,
            point.y,
            size,
            size * 1.25,
            transform.alpha ?? 1,
            this.appliedResolution,
          );
          pickupGlow?.add(
            b,
            moved ? moved.x : b.x,
            moved ? moved.y : b.y,
            point.x,
            point.y,
            transform.scale,
            size,
            transform.alpha ?? 1,
          );
          continue;
        }
        let drawing = this.pickupNodes.get(b);
        if (!drawing) {
          drawing = new Graphics();
          this.pickupNodes.set(b, drawing);
          this.pickupArt.addChild(drawing);
        }
        this.pickupArt.setChildIndex(drawing, pickupIndex++);
        drawing.clear();
        drawing.position.set(point.x, point.y);
        drawing.scale.set(transform.scale * pulse);
        drawing.alpha = transform.alpha ?? 1;
        drawing.circle(0, 0, r + 2).fill({ color: GROWTH_BUBBLE.glow, alpha: 0.08 });
        drawing
          .circle(0, 0, r)
          .fill({ color: GROWTH_BUBBLE.body, alpha: 0.4 })
          .stroke({ color: GROWTH_BUBBLE.rim, alpha: 0.85, width: 0.7 });
        drawing.circle(-r * 0.35, -r * 0.35, Math.max(0.5, r * 0.18)).fill(GROWTH_BUBBLE.highlight);
      }
    }
    pickups?.end();
    pickupGlow?.end();
    for (const [pickup, drawing] of this.pickupNodes)
      // The new look has no Graphics per pickup: what classic drew goes when the look changes.
      if (newLook || !displayedPickups.has(pickup)) {
        drawing.destroy();
        this.pickupNodes.delete(pickup);
      }
    this.combatEffects?.update(
      projectEffects(world, correction, motion),
      projectLowerEffectMasks(world, motion),
      this.appliedLook,
      this.tankLight,
    );
    // The new look's glass capsules, in the light of the field; classic draws the flat panels.
    const skin = hudSkinFor(this.appliedLook, world);
    this.tacticalHud?.update(world.tacticalHud, motion.hudShifts(1), this.view, skin);
    this.minimap?.update(world, this.hudLayout.offsets.minimap, this.hudLayout.largeMapWidth, skin);
    this.hud?.update(world, this.hudLayout, skin);
    this.editSlider?.update(world.editSlider, this.hudLayout.offsets.editSlider);
    // A paused picture includes the flashes of its moment, under whatever covers the game.
    if (!this.externalMainEffects || (held && screenHoldsFlashes(world.mode))) {
      // A flash covers the whole view, and `SHAKE_MARGIN` past it for the shake.
      const cover = coverRect(this.view, SHAKE_MARGIN);
      for (const flash of world.mainEffects.flashes)
        this.overlay
          .rect(
            this.view.box.cx + cover.left,
            this.view.box.cy + cover.top,
            cover.width,
            cover.height,
          )
          .fill({
            color: flash.color,
            alpha: Math.max(0, flash.alpha) * flash.fillAlpha,
          });
    }
    this.render();
    this.rendered = held ? 'held' : 'live';
    // A held picture is drawn only when something changed, so what is published is stale unless
    // it is written with it.
    if (held || this.drawCount++ % 30 === 0) this.publishArt();
  }
  /**
   * Takes everything down, the context with it. Also while `init` is on the way: what it makes is
   * then taken down when it arrives.
   */
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.stopDeviceWatch();
    if (this.app.renderer) this.dispose();
  }
  private dispose() {
    const canvas = this.app.canvas;
    canvas.removeEventListener('webglcontextrestored', this.contextRestored);
    canvas.removeEventListener('webglcontextlost', this.contextGone);
    this.detachLayer();
    this.minimap?.destroy();
    this.hud?.destroy();
    this.editSlider?.destroy();
    this.captions?.destroy();
    this.gates.destroy();
    for (const view of this.underAvatarNodes.values()) view.destroy();
    this.underAvatarNodes.clear();
    this.tacticalHud?.destroy();
    this.combatEffects?.destroy();
    this.beamView.destroy();
    this.fxSystem.destroy();
    this.shotBubbles?.destroy();
    this.pickupBubbles?.destroy();
    for (const tank of this.tankNodes.values()) tank.destroy();
    this.dewdropAtlas?.destroy();
    this.drops?.destroy();
    // Never `destroy(true)`: it empties pools that all renderers on the page share. This releases
    // the context too (`WEBGL_lose_context`).
    this.app.destroy({ removeView: true }, { children: true });
    canvas.width = canvas.height = 0;
    this.buckets?.dispose();
    this.rasterTextures.destroy();
    this.fieldDisc?.destroy();
    for (const tex of this.ownedTextures) tex.destroy(true);
    this.tankNodes.clear();
    this.actorLayers.clear();
    this.pickupNodes.clear();
    this.fieldNodes.clear();
  }
}
