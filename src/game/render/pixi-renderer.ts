import {
  Application,
  CanvasSource,
  Container,
  Graphics,
  Sprite,
  Texture,
  type WebGLRenderer,
} from 'pixi.js';
import type { AssetPack } from '../assets/asset-pack';
import { ArtBuckets } from '../assets/art-buckets';
import { nextTask } from '../assets/load-steps';
import { VISIBLE_AREA } from '../core/constants';
import type { PoseReader } from '../core/art/pose-store';
import { DEG } from '../core/math';
import { collapseShakeCorrection, drawnShake, NO_SHAKE } from './drawn-shake';
import {
  ARTWORK_MEMORY_BUDGET,
  ARTWORK_SCALE,
  FALLBACK_MAX_TEXTURE_SIZE,
  STAGE_ANTIALIAS,
  UNSCALED,
  artworkBucket,
  fieldDiscScale,
  stageResolution,
  type ArtworkSize,
  type RenderScale,
} from './sharpness';
import { FIELD_DISC_SIDE, drawFieldDisc } from './field-disc';
import { MainBackgroundView } from './main-background-view';
import type { Field, Pickup, Settings, Tank } from '../core/types';
import type { World } from '../simulation/world';
import { whipSamples } from '../simulation/whip';
import { drawProjectile } from './projectile-view';
import { ArtTextures } from './art-textures';
import { MinimapView } from './minimap-view';
import { HudView } from './hud-view';
import { EditSliderView } from './edit-slider-view';
import { FieldCaptions } from './field-captions';
import { TacticalHudView } from './tactical-hud-view';
import { TankView } from './tank-view';
import { CombatEffectsView } from './combat-effects-view';
import { fieldPoint, type FieldTransform } from './field-transform';
import { MotionHistory } from './motion-history';
import { blendProjectile, MotionView, recordWorld, tetherTarget } from './motion-view';
import type { Placement } from './motion-history';
import { projectEffects, projectLowerEffectMasks } from './effect-projection';
import { HeldPicture } from './held-picture';
import { FieldUnderAvatarView } from './field-under-avatar-view';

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
  private pickupNodes = new Map<Pickup, Graphics>();
  private combatEffects?: CombatEffectsView;
  mapArt = new Container();
  private minimap?: MinimapView;
  private hud?: HudView;
  private editSlider?: EditSliderView;
  private captions?: FieldCaptions;
  private tacticalHud?: TacticalHudView;
  overlay = new Graphics();
  screenEffects = new Container();
  private rasterTextures = new ArtTextures(true);
  private ownedTextures: Texture[] = [];
  private tankNodes = new Map<Tank, TankView>();
  private actorLayers = new Map<Field, Container>();
  private fieldNodes = new Map<Field, Sprite>();
  private fieldTexture: Texture | null = null;
  private fieldScale = 0;
  /** The artwork at the scale bucket the screen needs; the tank views draw from its `view`. */
  private buckets?: ArtBuckets;
  private art: AssetPack;
  private maxTextureSize = FALLBACK_MAX_TEXTURE_SIZE;
  private artSizes: ArtworkSize[] = [];
  private artKey = '';
  /** The bucket last decided; none at first, so the starting 2x base holds nothing back. */
  private decidedBucket: number | undefined;
  private drawCount = 0;
  private player?: Tank;
  private background: Sprite | null = null;
  private destroyed = false;
  private history = new MotionHistory();
  private renderScale: RenderScale = UNSCALED;
  private appliedResolution = 0;
  private appliedEfficient: boolean | null = null;
  private heldPicture = new HeldPicture();
  /**
   * Set by whoever shows the game to the player: the picture holds while the world is paused.
   * Left off, every draw follows the world (fixtures that stage a paused world by hand).
   */
  holdWhilePaused = false;
  constructor(
    public assets: AssetPack,
    private externalMainEffects = false,
  ) {
    this.art = assets;
  }
  /** WebGL's default framebuffer may clear between RAFs: render and copy synchronously. */
  capture(context: CanvasRenderingContext2D) {
    this.app.render();
    context.drawImage(this.app.canvas, 0, 0, VISIBLE_AREA.width, VISIBLE_AREA.height);
  }
  /** How big the stage is shown; the next `draw` applies the matching canvas resolution. */
  setRenderScale(scale: RenderScale) {
    this.renderScale = scale;
  }
  /** The backing store is rounded to whole pixels; the canvas is still shown at the stage size. */
  private keepStageSize() {
    this.app.canvas.style.width = `${VISIBLE_AREA.width}px`;
    this.app.canvas.style.height = `${VISIBLE_AREA.height}px`;
  }
  private stageResolution(settings: Settings) {
    return stageResolution({
      ...this.renderScale,
      stageWidth: VISIBLE_AREA.width,
      stageHeight: VISIBLE_AREA.height,
      efficient: settings.efficient,
    });
  }
  async init(host: HTMLElement, settings: Settings) {
    const resolution = this.stageResolution(settings);
    await this.app.init({
      width: VISIBLE_AREA.width,
      height: VISIBLE_AREA.height,
      backgroundAlpha: 0,
      antialias: STAGE_ANTIALIAS,
      resolution,
      autoDensity: true,
      autoStart: false,
      preference: 'webgl',
      powerPreference: 'low-power',
    });
    this.app.canvas.setAttribute('aria-hidden', 'true');
    host.appendChild(this.app.canvas);
    this.appliedResolution = resolution;
    this.keepStageSize();
    this.appliedEfficient = settings.efficient;
    this.app.canvas.style.imageRendering = settings.efficient ? 'pixelated' : 'auto';
    if (!this.externalMainEffects) {
      const texture = Texture.from(new MainBackgroundView().canvas);
      this.ownedTextures.push(texture);
      this.background = new Sprite(texture);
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
    this.combatEffects = new CombatEffectsView();
    this.screenEffects.addChild(this.combatEffects.screen);
    this.root.addChild(
      this.fields,
      this.captions.root,
      this.combatEffects.bottom,
      this.underAvatars,
      this.pickupArt,
      this.entities,
      this.projectiles,
      this.combatEffects.top,
    );
    const gl = (this.app.renderer as WebGLRenderer).gl;
    this.maxTextureSize = gl?.getParameter(gl.MAX_TEXTURE_SIZE) || FALLBACK_MAX_TEXTURE_SIZE;
    // The pack is the base (ARTWORK_SCALE); the game draws from the bucket the screen needs.
    this.artSizes = this.assets.rasters().map((r) => ({ width: r.width, height: r.height }));
    this.fieldScale = fieldDiscScale(ARTWORK_SCALE, FIELD_DISC_SIDE, this.maxTextureSize);
    this.fieldTexture = this.discTexture(this.fieldScale);
    this.buckets = new ArtBuckets(this.assets, {
      prepare: (bucket, stop) => this.prepareBucket(bucket, stop),
      onSwap: () => this.swapBucket(),
      onRelease: (rasters) => this.rasterTextures.release(rasters),
    });
    this.art = this.buckets.view;
  }
  private discTexture(scale: number) {
    return new Texture({
      source: new CanvasSource({
        resource: drawFieldDisc(scale),
        resolution: scale,
        autoGenerateMipmaps: true,
      }),
    });
  }
  /** Counts the bucket switches; a held picture is rendered again after one (old textures are gone). */
  private textureSwaps = 0;
  private pendingDisc: { scale: number; texture: Texture } | null = null;
  /**
   * Draw and upload the new field disc, in a task of its own. The part textures are made when the
   * views take them (`swapBucket`), and only for the pictures in use, so the switch uploads a few
   * textures, not the whole bucket.
   */
  private async prepareBucket(bucket: number, stop: () => boolean) {
    const scale = fieldDiscScale(bucket, FIELD_DISC_SIDE, this.maxTextureSize);
    if (scale === this.fieldScale) return;
    await nextTask();
    if (stop()) return;
    const texture = this.discTexture(scale);
    (this.app.renderer as WebGLRenderer).texture.initSource(texture.source);
    this.pendingDisc = { scale, texture };
  }
  /** The tank views draw the new bucket: take its textures, the new disc, and drop the old ones. */
  private swapBucket() {
    this.textureSwaps++;
    for (const node of this.tankNodes.values()) node.retexture();
    if (this.pendingDisc) {
      const old = this.fieldTexture;
      this.fieldTexture = this.pendingDisc.texture;
      this.fieldScale = this.pendingDisc.scale;
      this.pendingDisc = null;
      for (const node of this.fieldNodes.values()) node.texture = this.fieldTexture;
      old?.destroy(true);
    }
    this.rasterTextures.retain(new Set(this.art.rasters()));
    this.publishArt(); // a held picture draws nothing, so the attributes would stay stale
  }
  /** The scale bucket the screen needs, asked of the artwork every frame (cheap) and decided on change. */
  private requestArt(settings: Settings) {
    const resolution = this.appliedResolution,
      key = `${resolution}|${settings.zoom}`;
    if (key !== this.artKey) {
      this.artKey = key;
      this.decidedBucket = artworkBucket({
        resolution,
        magnification: settings.zoom,
        maxTextureSize: this.maxTextureSize,
        sizes: this.artSizes,
        discSide: FIELD_DISC_SIDE,
        budget: ARTWORK_MEMORY_BUDGET,
        current: this.decidedBucket,
      });
    }
    if (this.decidedBucket !== undefined) this.buckets?.request(this.decidedBucket);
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
  }
  private fieldNode(field: Field) {
    let node = this.fieldNodes.get(field);
    if (!node) {
      node = new Sprite(this.fieldTexture!);
      node.anchor.set(0.5);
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
    return this.holdWhilePaused && world.mode === 'paused';
  }
  /**
   * The blend a draw at `alpha` shows. A held picture is built from the latest step: a pause can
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
  private tank(
    t: Tank,
    transform: FieldTransform,
    parent: Container,
    poses: PoseReader,
    blended?: Placement,
    /** The avatar sits at its transform's origin: only its angles are blended. */
    avatar = false,
  ) {
    let node = this.tankNodes.get(t);
    if (node && node.design !== t.design) {
      node.destroy();
      this.tankNodes.delete(t);
      node = undefined;
    }
    if (!node) {
      node = new TankView(t.design, this.art, this.rasterTextures, poses);
      this.tankNodes.set(t, node);
    }
    if (node.container.parent !== parent) parent.addChild(node.container);
    node.update(t, blended?.angles);
    const point = fieldPoint(blended && !avatar ? { x: blended.x, y: blended.y } : t, transform);
    node.container.position.set(point.x, point.y);
    node.container.scale.set(transform.scale);
    return node;
  }
  /**
   * `alpha` in [0, 1) is the fraction of a step that has passed since the latest rule step: the
   * picture blends from the previous step's placement to the latest (see `frame`). The default 1
   * draws the latest state.
   */
  draw(world: World, settings: Settings, alpha = 1) {
    const motion = this.motion(world, alpha);
    const resolution = this.stageResolution(settings);
    if (resolution !== this.appliedResolution) {
      this.appliedResolution = resolution;
      this.app.renderer.resize(VISIBLE_AREA.width, VISIBLE_AREA.height, resolution);
      this.keepStageSize();
    }
    this.requestArt(settings);
    this.player = world.player;
    if (settings.efficient !== this.appliedEfficient) {
      this.appliedEfficient = settings.efficient;
      this.app.canvas.style.imageRendering = settings.efficient ? 'pixelated' : 'auto';
    }
    const offset = this.externalMainEffects ? NO_SHAKE : drawnShake(world, settings);
    const correction = collapseShakeCorrection(world, settings);
    const paused = this.holds(world);
    const action = this.heldPicture.next(
      paused,
      resolution,
      [settings.zoom, offset.x, offset.y, correction.x, correction.y, world.revision],
      this.textureSwaps,
    );
    if (action === 'keep') return;
    if (action === 'repaint') {
      this.app.render();
      return;
    }
    this.overlay.clear();
    this.app.stage.position.set(offset.x, offset.y);
    this.root.position.set(VISIBLE_AREA.cx, VISIBLE_AREA.cy);
    this.root.scale.set(settings.zoom);
    const activeFields = world.attachedFields().map(({ field }) => field);
    this.captions?.update(world, motion);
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
    for (const { field } of states) {
      const node = this.fieldNode(field),
        transform = motion.field(field, 'background'),
        scale = transform.scale;
      node.visible = world.fieldDisplays.read(field).root.rooted;
      node.alpha = transform.alpha ?? 1;
      node.position.set(transform.x, transform.y);
      node.scale.set(scale);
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
        const view = this.tank(tank, transform, layer, world.poses, motion.tank(tank, field));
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
    );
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
    for (const graphics of this.shotLayers.values()) graphics.clear();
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
      for (const b of runtime.bullets) {
        if (b.dead) continue;
        const owner =
          b.kind === 'turret' ? tanks.find(({ tank }) => tank.uid === b.owner) : undefined;
        const moved = motion.bullet(b, field);
        const target =
          owner && tetherTarget(b, moved, motion.tank(owner.tank, owner.field) ?? owner.tank);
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
    const displayedPickups = new Set<Pickup>();
    let pickupIndex = 0;
    for (const { field } of states) {
      const transform = motion.field(field, 'life');
      for (const b of world.pickupDisplays.owned(field)) {
        const clip = world.pickupDisplays.read(b)!.clip;
        displayedPickups.add(b);
        let drawing = this.pickupNodes.get(b);
        if (!drawing) {
          drawing = new Graphics();
          this.pickupNodes.set(b, drawing);
          this.pickupArt.addChild(drawing);
        }
        this.pickupArt.setChildIndex(drawing, pickupIndex++);
        drawing.clear();
        const moved = motion.pickup(b, field);
        const point = fieldPoint(moved ? { x: moved.x, y: moved.y } : b, transform);
        drawing.position.set(point.x, point.y);
        const authoredScale =
          clip.symbol === 1820 ? 2.2500152587890625 : clip.symbol === 1817 ? 1.6759185791015625 : 1;
        const pulse = (clip.pose.placements[0]?.matrix.a ?? authoredScale) / authoredScale;
        drawing.scale.set(transform.scale * pulse);
        drawing.alpha = transform.alpha ?? 1;
        const r = clip.symbol === 1820 ? 8 : clip.symbol === 1817 ? 4 : 2;
        drawing.circle(0, 0, r + 2).fill({ color: 0x9dff35, alpha: 0.08 });
        drawing
          .circle(0, 0, r)
          .fill({ color: 0x5bc52e, alpha: 0.4 })
          .stroke({ color: 0xb6ff63, alpha: 0.85, width: 0.7 });
        drawing.circle(-r * 0.35, -r * 0.35, Math.max(0.5, r * 0.18)).fill(0xeaffb9);
      }
    }
    for (const [pickup, drawing] of this.pickupNodes)
      if (!displayedPickups.has(pickup)) {
        drawing.destroy();
        this.pickupNodes.delete(pickup);
      }
    this.combatEffects?.update(
      projectEffects(world, correction, motion),
      projectLowerEffectMasks(world, motion),
    );
    this.tacticalHud?.update(world.tacticalHud, motion.hudShifts(settings.zoom));
    this.minimap?.update(world);
    this.hud?.update(world);
    this.editSlider?.update(world.editSlider);
    // A held picture includes the flashes of its moment, under whatever covers the game.
    if (!this.externalMainEffects || paused)
      for (const flash of world.mainEffects.flashes)
        this.overlay.rect(-40, -40, VISIBLE_AREA.width + 80, VISIBLE_AREA.height + 80).fill({
          color: flash.color,
          alpha: Math.max(0, flash.alpha) * flash.fillAlpha,
        });
    this.app.render();
    if (this.drawCount++ % 30 === 0) this.publishArt();
  }
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.minimap?.destroy();
    this.hud?.destroy();
    this.editSlider?.destroy();
    this.captions?.destroy();
    for (const view of this.underAvatarNodes.values()) view.destroy();
    this.underAvatarNodes.clear();
    this.tacticalHud?.destroy();
    this.combatEffects?.destroy();
    for (const tank of this.tankNodes.values()) tank.destroy();
    this.app.destroy({ removeView: true }, { children: true });
    this.buckets?.dispose();
    this.rasterTextures.destroy();
    this.pendingDisc?.texture.destroy(true);
    this.fieldTexture?.destroy(true);
    for (const tex of this.ownedTextures) tex.destroy(true);
    this.tankNodes.clear();
    this.actorLayers.clear();
    this.pickupNodes.clear();
    this.fieldNodes.clear();
  }
}
