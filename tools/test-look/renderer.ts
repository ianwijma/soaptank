/*
 * The light game renderer of the test build (decision 288): one flat ground and a plain blue
 * circle per bubble of the shown tanks and growth bubbles, on a 2D canvas. Shots, effects, walls,
 * field lettering and the canvas HUD are not drawn, on purpose. It behaves like `GameRenderer`
 * where the game and the specs can tell. No Pixi, also not indirectly.
 */
import { DEFAULT_HUD_LAYOUT, type HudLayout } from '@/game/core/hud-layout';
import { DEG } from '@/game/core/math';
import type { Settings, Tank, TankDesign, Vec } from '@/game/core/types';
import { boxOrigin, viewGeometry, type ViewGeometry } from '@/game/core/view-geometry';
import { pickupRadius } from '@/game/render/dewdrop-shots';
import { fieldPoint, type FieldTransform } from '@/game/render/field-transform';
import { markGameDraw } from '@/game/render/game-busy';
import { HeldPicture, screenHoldsPicture } from '@/game/render/held-picture';
import { MotionHistory } from '@/game/render/motion-history';
import { MotionView, recordWorld } from '@/game/render/motion-view';
import type { DrawOutcome, StageRenderer } from '@/game/render/picture-renderer';
import { stageResolution, UNSCALED, type RenderScale } from '@/game/render/sharpness';
import { tankBubbles, type TankBubble } from '@/game/render/tank-shapes';
import type { World } from '@/game/simulation/world';
import { TEST_BUBBLE_COLOR, TEST_GROUND_COLOR, TEST_LOOK_MARKER } from './marker';

export { TEST_BUBBLE_COLOR, TEST_GROUND_COLOR };

export class TestRenderer implements StageRenderer {
  /** The canvas is there from `init` on. */
  app = {
    canvas: undefined as unknown as HTMLCanvasElement,
    renderer: { resolution: 1 },
  };
  captionsHidden = false;
  avatarHidden = false;
  holdBehindScreens = false;
  menuOpen: () => boolean = () => false;
  onContext?: (event: 'lost' | 'restored') => void;
  failure?: unknown;
  rendered: 'live' | 'held' | null = null;
  photoreal = false;
  photorealTest = false;
  readonly contextLost = false;

  private context?: CanvasRenderingContext2D;
  private destroyed = false;
  private unseen = false;
  private history = new MotionHistory();
  private heldPicture = new HeldPicture();
  private renderScale: RenderScale = UNSCALED;
  private view: ViewGeometry = viewGeometry();
  private hudLayout = DEFAULT_HUD_LAYOUT;
  private hudLayouts = 0;
  /** The lettering and the tank as last drawn; there is no lettering before `init`. */
  private lettering = true;
  private avatar = true;
  private poses = new WeakMap<TankDesign, readonly TankBubble[]>();

  get captionsShown() {
    return !!this.context && this.lettering;
  }
  get avatarShown() {
    return this.avatar;
  }
  get pictureLost() {
    return this.unseen;
  }

  async init(host: HTMLElement, settings: Settings) {
    if (this.destroyed) return;
    const canvas = document.createElement('canvas'),
      context = canvas.getContext('2d');
    if (!context) throw new Error('the test renderer got no 2D context');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.setAttribute('data-test-look', TEST_LOOK_MARKER);
    if (this.photoreal) canvas.style.visibility = 'hidden';
    this.app.canvas = canvas;
    this.context = context;
    this.resize(settings);
    host.appendChild(canvas);
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    const canvas = this.app.canvas;
    if (!canvas) return;
    canvas.remove();
    canvas.width = canvas.height = 0;
  }

  setView(view: ViewGeometry) {
    this.view = view;
  }
  setRenderScale(scale: RenderScale) {
    this.renderScale = scale;
  }
  setHudLayout(layout: HudLayout) {
    if (layout === this.hudLayout) return;
    this.hudLayout = layout;
    this.hudLayouts++;
  }

  frame(world: World) {
    recordWorld(this.history, world);
  }
  private holds(world: World) {
    return this.holdBehindScreens && screenHoldsPicture(world.mode, this.menuOpen());
  }
  private motion(world: World, alpha: number) {
    return new MotionView(this.history, world, this.holds(world) ? 1 : alpha);
  }
  cameraLag(world: World, alpha: number): Vec {
    return this.motion(world, alpha).cameraLag();
  }

  loadProgress() {
    return 1;
  }
  present() {
    return !this.destroyed && !this.pictureLost;
  }
  showPhotoreal() {
    if (this.context) this.app.canvas.style.visibility = '';
  }
  unsee() {
    this.unseen = true;
    this.heldPicture.forget();
    if (this.photoreal && this.context) this.app.canvas.style.opacity = '0';
  }
  reattach() {
    this.unsee();
  }

  draw(world: World, settings: Settings, alpha = 1): DrawOutcome {
    this.rendered = null;
    // First, so that the records never pile up, whatever this draw comes to.
    world.drainFx();
    if (settings.look === 'classic') this.photoreal = false;
    if (!this.context || this.destroyed) return 'waiting';
    if (!this.onContext) return this.drawFrame(world, settings, alpha);
    try {
      return this.drawFrame(world, settings, alpha);
    } catch (error) {
      this.heldPicture.forget();
      this.failure = error;
      console.warn('a draw failed', error);
      return 'failed';
    }
  }

  private resize(settings: Settings) {
    const { width, height } = this.view.visible,
      resolution = stageResolution({
        ...this.renderScale,
        stageWidth: width,
        stageHeight: height,
        efficient: settings.efficient,
      }),
      canvas = this.app.canvas,
      w = Math.round(width * resolution),
      h = Math.round(height * resolution);
    this.app.renderer.resolution = resolution;
    // Setting a size clears the canvas, the same size too.
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
  }

  private drawFrame(world: World, settings: Settings, alpha: number): DrawOutcome {
    this.resize(settings);
    const held = this.holds(world),
      { width, height } = this.view.visible;
    const action = this.heldPicture.next(held, this.app.renderer.resolution, [
      world.revision,
      this.hudLayouts,
      width,
      height,
    ]);
    if (action === 'draw') markGameDraw();
    // What an upright phone's pause leaves out, as in `GameRenderer`.
    const bare = held && this.hudLayout.upright && world.mode === 'paused' && !this.menuOpen(),
      lettering = !this.captionsHidden && !bare,
      avatar = !(bare && this.avatarHidden),
      switched = lettering !== this.lettering || avatar !== this.avatar;
    this.lettering = lettering;
    this.avatar = avatar;
    if (action !== 'keep' || switched) {
      this.paint(world, alpha);
      this.rendered = held ? 'held' : 'live';
    }
    if (this.unseen) {
      this.unseen = false;
      this.app.canvas.style.opacity = '';
    }
    return 'ok';
  }

  private paint(world: World, alpha: number) {
    const context = this.context!,
      { width, height } = this.app.canvas,
      resolution = this.app.renderer.resolution,
      origin = boxOrigin(this.view),
      centerX = origin.x + this.view.box.cx,
      centerY = origin.y + this.view.box.cy,
      motion = this.motion(world, alpha),
      fields = world.attachedFields();
    // A field of unknown size fails the draw, as in `GameRenderer`, before anything is painted.
    for (const { field } of fields) world.fieldDisplays.requireResolvedGeometry(field);
    context.fillStyle = TEST_GROUND_COLOR;
    context.fillRect(0, 0, width, height);
    context.fillStyle = TEST_BUBBLE_COLOR;
    context.beginPath();
    /** A bubble at a place from the box's centre, in stage pixels. */
    const circle = (x: number, y: number, radius: number) => {
      const cx = resolution * (centerX + x),
        cy = resolution * (centerY + y),
        r = resolution * radius;
      if (cx + r < 0 || cy + r < 0 || cx - r > width || cy - r > height) return;
      context.moveTo(cx + r, cy);
      context.arc(cx, cy, r, 0, Math.PI * 2);
    };
    const tank = (t: Tank, at: Vec, transform: FieldTransform, degrees: number) => {
      const point = fieldPoint(at, transform),
        cos = Math.cos(degrees * DEG) * transform.scale,
        sin = Math.sin(degrees * DEG) * transform.scale,
        shown = t.design.parts.map(
          ({ key }) =>
            t.displayChildren.includes(`part:${key}`) &&
            !t.hiddenParts.has(key) &&
            !t.removedParts.has(key),
        );
      let pose = this.poses.get(t.design);
      if (!pose) this.poses.set(t.design, (pose = tankBubbles(t.design)));
      for (const b of pose)
        if (shown[b.part])
          circle(
            point.x + b.x * cos - b.y * sin,
            point.y + b.x * sin + b.y * cos,
            b.r * transform.scale,
          );
    };
    for (const { field } of fields) {
      // A `MotionView` answer is reused: each is read before the next is asked for.
      const transform = motion.field(field, 'actors');
      if (transform.alpha === 0) continue;
      for (const t of world.actorParents.owned(field)) {
        const blended = motion.tank(t, field);
        tank(t, blended ?? t, transform, blended?.angles[0] ?? t.rotation);
      }
    }
    if (this.avatar) {
      const transform = motion.avatar(),
        blended = motion.tank(world.player);
      tank(world.player, world.player, transform, blended?.angles[0] ?? world.player.rotation);
    }
    for (const { field } of fields) {
      const transform = motion.field(field, 'life');
      for (const pickup of world.pickupDisplays.owned(field)) {
        const { symbol } = world.pickupDisplays.read(pickup)!.clip,
          point = fieldPoint(motion.pickup(pickup, field) ?? pickup, transform);
        circle(point.x, point.y, pickupRadius(symbol) * transform.scale);
      }
    }
    context.fill();
  }
}
