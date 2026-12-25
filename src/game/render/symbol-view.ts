import { CONTACT_IDENTITY, type ContactMatrix } from '../core/art/contact-transform';
import {
  AlphaFilter,
  Container,
  Graphics,
  Matrix,
  Sprite,
  type Texture,
  type BLEND_MODES,
} from 'pixi.js';
import type { AssetPack, Raster } from '../assets/asset-pack';
import type { DisplayPlacement } from '../core/art/art-types';
import { ArtClip, type ArtClipView, type ClipLine } from '../core/art/art-clip';
import {
  composeColor,
  fixedColorMultiplier,
  IDENTITY_COLOR,
  type ColorTransform,
} from '../assets/color-transform';
import { GlowFilter } from './glow-filter';
import { composeAffine, newAffine, transformAlpha, type Affine } from './dewdrop-tank';
import { LEAVES, type LeafFacts } from './tank-shapes';
import { ColorFilter } from './color-filter';
export interface RasterTextures {
  get(raster: Raster): Texture;
}
export interface ClipPlayback {
  random: () => number;
}

/** The latest `stamp` handed out. */
let stampClock = 0;

/** Display list: matrices advance once per game frame; leaf textures are shared. */
export class SymbolView {
  root = new Container();
  private children = new Map<
    number,
    {
      id: number;
      view: SymbolView;
      pose?: ArtClipView;
      /** The last placement matrix applied to the child (a, b, c, d, tx, ty). */
      placed: Float64Array;
    }
  >();
  private lastFrame = -1;
  private lastAge = -1;
  private lastRevision = -1;
  private matrix = new Matrix();
  private colorFilter: ColorFilter | null = null;
  private isolation: AlphaFilter | null = null;
  private bitmapCache: AlphaFilter | null = null;
  private glows: GlowFilter[] = [];
  private filterKey = '';
  private localColor = IDENTITY_COLOR;
  private inheritedColor = IDENTITY_COLOR;
  private combinedColor = IDENTITY_COLOR;
  private colorKey = '';
  private runtimeAlpha?: number;
  private parentAlpha = 1;
  private terminal: boolean;
  private effectiveBlend: BLEND_MODES = 'normal';
  private localBlend: BLEND_MODES = 'inherit';
  private ownedPose?: ArtClip;
  private renderedPose?: ArtClipView;
  private drawnLines?: readonly ClipLine[];
  private drawing?: Graphics;
  private leaf?: Sprite;
  /**
   * New look only: the leaf shape of a bubble leaf. Such a view draws no raster and no glow; its
   * `root` is the anchor whose transform places the tank's Dewdrop sprites (`walkBubbles`).
   */
  readonly bubble?: LeafFacts;
  /** The child views in draw order (back to front) as of the last paint; what `walkBubbles` follows. */
  private ordered: SymbolView[] = [];
  /** The alpha the combined colour leaves, kept so the bubble walk does not work it out per node. */
  private combinedAlpha = 1;
  /**
   * New look: a number that grows whenever anything the bubble walk reads changed in this view or
   * below it (a child came, went or moved, or a colour or alpha changed). A caller whose stamp
   * and own matrix are the same as at its last walk may keep the bubbles it placed then.
   */
  stamp = 0;
  /**
   * New look: this view's placement in its parent as the display list gave it (in tank units), the
   * matrix `walkBubbles` composes. Written by the parent's paint; the Pixi `root` transform of a
   * bubble leaf is not kept (the leaf is not in the tree).
   */
  readonly localAffine = newAffine();
  /** This view's matrix in the space of the walk's start; only meaningful during `walkBubbles`. */
  private walked = newAffine();
  constructor(
    readonly id: number,
    private assets: AssetPack,
    private textures: RasterTextures,
    playback?: ClipPlayback,
    /** Bubble leaves become anchors for Dewdrop sprites (new look) instead of raster sprites. */
    private dewdrop = false,
  ) {
    this.terminal = !assets.spriteInfo(id)?.placements.some((p) => p.charId !== undefined);
    if (playback) this.ownedPose = new ArtClip(id, assets, playback.random);
    const facts = dewdrop ? LEAVES[id] : undefined;
    if (facts?.circles.length) this.bubble = facts;
    const r = this.bubble ? undefined : assets.leaves.get(id);
    if (r) {
      this.leaf = new Sprite(textures.get(r));
      this.leaf.position.set(r.x, r.y);
      this.leaf.width = r.width;
      this.leaf.height = r.height;
      this.root.addChild(this.leaf);
    }
  }
  /** The sprites that draw pictures, here and in every child. */
  sprites(): Sprite[] {
    return [
      ...(this.leaf ? [this.leaf] : []),
      ...[...this.children.values()].flatMap((c) => c.view.sprites()),
    ];
  }
  /**
   * New look: visits every visible bubble leaf below (and including) this view, back to front, with
   * its matrix in the space `parent` is given in and the alpha it is drawn with. Subtrees that are
   * hidden are skipped. `alpha` is what captured ancestors (glow or cached groups) still apply.
   */
  walkBubbles(
    parent: Affine,
    alpha: number,
    visit: (view: SymbolView, matrix: Affine, alpha: number) => void,
  ) {
    if (!this.root.visible) return;
    const m = composeAffine(parent, this.localAffine, this.walked),
      own = alpha * this.combinedAlpha;
    if (this.bubble) {
      visit(this, m, own);
      return;
    }
    const next = this.glows.length > 0 || this.bitmapCache ? own : alpha,
      ordered = this.ordered;
    for (let i = 0; i < ordered.length; i++) ordered[i].walkBubbles(m, next, visit);
  }
  /** The view at these depths below this one, as last painted (see `gunBubble`). */
  at(path: readonly number[]): SymbolView | undefined {
    let view: SymbolView | undefined = this;
    for (const depth of path) view = view?.children.get(depth)?.view;
    return view;
  }
  /** The pack's pictures changed scale: take the new ones, here and in every child. */
  retexture() {
    const r = this.assets.leaves.get(this.id);
    if (r && this.leaf) {
      this.leaf.texture = this.textures.get(r);
      this.leaf.width = r.width;
      this.leaf.height = r.height;
    }
    for (const child of this.children.values()) child.view.retexture();
  }
  update(age: number, heldFrame?: number, y = this.root.y) {
    if (this.ownedPose && heldFrame === undefined) {
      this.ownedPose.advance(age, y);
      this.updatePose(this.ownedPose);
      return;
    }
    const frame = heldFrame ?? age;
    this.paint(age, frame, undefined, heldFrame !== undefined);
  }
  updatePose(pose: ArtClipView) {
    if (this.drawnLines !== pose.lines) {
      this.drawnLines = pose.lines;
      if (pose.lines.length || this.drawing) {
        const drawing = this.drawing ?? (this.drawing = this.root.addChild(new Graphics()));
        drawing.clear().moveTo(0, 0);
        for (const line of pose.lines)
          drawing
            .lineTo(line.x, line.y)
            .stroke({ width: line.width, color: line.color, alpha: line.alpha });
      }
    }
    if (this.assets.leaves.has(this.id)) {
      this.renderedPose = pose;
      return;
    }
    this.paint(pose.age, pose.frame, pose);
  }
  private paint(age: number, frame: number, pose?: ArtClipView, held = false) {
    if (
      this.assets.leaves.has(this.id) ||
      (this.lastFrame === frame &&
        this.lastAge === age &&
        this.renderedPose === pose &&
        this.lastRevision === (pose?.revision ?? -1))
    )
      return;
    this.renderedPose = pose;
    this.lastRevision = pose?.revision ?? -1;
    this.lastFrame = frame;
    this.lastAge = age;
    const placements = pose?.placements ?? this.assets.displayList(this.id, frame),
      active = new Set(placements.map((p) => p.depth));
    for (const [depth, child] of this.children)
      if (!active.has(depth)) {
        child.view.destroy();
        this.children.delete(depth);
      }
    const masks: { depth: number; end: number; view: SymbolView }[] = [];
    // New look: has anything the bubble walk reads changed below? (`stamp`)
    let changed = placements.length !== this.ordered.length,
      stamp = this.stamp,
      at = 0;
    for (const p of placements) {
      const childPose = pose?.children.get(p.depth)?.clip;
      let node = this.children.get(p.depth);
      if (!node || node.id !== p.charId || (pose && node.pose !== childPose)) {
        node?.view.destroy();
        const view = new SymbolView(p.charId, this.assets, this.textures, undefined, this.dewdrop);
        node = { id: p.charId, view, pose: childPose, placed: new Float64Array(6).fill(NaN) };
        this.children.set(p.depth, node);
      }
      // A bubble leaf of the new look draws nothing in the Pixi tree: its matrix is only read by
      // `walkBubbles`, so it stays out of the tree (and is never decomposed), unless it is a mask.
      const inTree = !node.view.bubble || p.clipDepth !== undefined,
        attach = inTree && node.view.root.parent !== this.root;
      if (attach) this.root.addChild(node.view.root);
      else if (!inTree && node.view.root.parent) this.root.removeChild(node.view.root);
      if (this.ordered[at] !== node.view) changed = true;
      this.ordered[at++] = node.view;
      const m = p.matrix;
      // The new look moves a child only when its matrix really changed, and says so in `stamp`.
      const placed = node.placed;
      if (
        !this.dewdrop ||
        attach ||
        placed[0] !== m.a ||
        placed[1] !== m.b ||
        placed[2] !== m.c ||
        placed[3] !== m.d ||
        placed[4] !== m.tx ||
        placed[5] !== m.ty
      ) {
        placed[0] = m.a;
        placed[1] = m.b;
        placed[2] = m.c;
        placed[3] = m.d;
        placed[4] = m.tx;
        placed[5] = m.ty;
        changed = true;
        const l = node.view.localAffine;
        l.a = m.a;
        l.b = m.b;
        l.c = m.c;
        l.d = m.d;
        l.tx = m.tx / 20;
        l.ty = m.ty / 20;
        if (inTree)
          node.view.root.setFromMatrix(this.matrix.set(m.a, m.b, m.c, m.d, m.tx / 20, m.ty / 20));
      }
      node.view.setPlacementFilters(p);
      node.view.setColor(
        p.color ?? IDENTITY_COLOR,
        this.glows.length || this.bitmapCache ? IDENTITY_COLOR : this.combinedColor,
      );
      // A bubble leaf of the new look has nothing of its own to blend, isolate or filter.
      if (!node.view.bubble)
        node.view.setBlendMode(
          p.blendMode ?? 1,
          this.root.filters?.length ? 'normal' : this.effectiveBlend,
        );
      if (inTree) this.root.setChildIndex(node.view.root, this.root.children.length - 1);
      if (childPose) node.view.updatePose(childPose);
      else if (node.view.root.visible)
        node.view.update(held ? Math.max(1, age) : this.assets.childAge(this.id, age, p));
      if (node.view.stamp > stamp) stamp = node.view.stamp;
      if (inTree)
        node.view.root.mask =
          masks.findLast((mask) => p.depth > mask.depth && p.depth <= mask.end)?.view.root ?? null;
      if (p.clipDepth !== undefined)
        masks.push({ depth: p.depth, end: p.clipDepth, view: node.view });
    }
    this.ordered.length = at;
    this.stamp = changed ? ++stampClock : stamp;
  }
  gotoAndPlay(frame: number, y = this.root.y) {
    if (!this.ownedPose) return;
    this.ownedPose.gotoAndPlay(frame, y);
    this.lastFrame = -1;
    this.updatePose(this.ownedPose);
  }
  hitTest(x: number, y: number, inverse: ContactMatrix = CONTACT_IDENTITY): boolean {
    return this.renderedPose ? this.assets.hitClip(this.renderedPose, x, y, inverse) : false;
  }
  scriptBounds() {
    const pose = this.renderedPose ?? this.ownedPose;
    return pose ? this.assets.clipScriptBounds(pose) : undefined;
  }
  namedChild(name: string): SymbolView | undefined {
    const placement = this.assets.displayList(this.id, this.lastFrame).find((p) => p.name === name);
    return placement ? this.children.get(placement.depth)?.view : undefined;
  }
  /** Assigning alpha overwrites this object's alpha multiplier, retaining RGB/add terms. */
  setAlpha(alpha: number) {
    alpha = fixedColorMultiplier(alpha);
    if (alpha === this.runtimeAlpha) return;
    this.runtimeAlpha = alpha;
    this.refreshColor();
  }
  /** Opacity of an embedding owner; keep Pixi ancestors opaque during filter capture. */
  setParentAlpha(alpha: number) {
    alpha = fixedColorMultiplier(alpha);
    if (alpha === this.parentAlpha) return;
    this.parentAlpha = alpha;
    this.refreshColor();
  }
  private setColor(local: ColorTransform, inherited: ColorTransform) {
    if (local === this.localColor && inherited === this.inheritedColor) return;
    this.localColor = local;
    this.inheritedColor = inherited;
    this.refreshColor();
  }
  private refreshColor() {
    const local =
      this.runtimeAlpha === undefined
        ? this.localColor
        : {
            ...this.localColor,
            mult: this.localColor.mult.map((m, i) => (i === 3 ? this.runtimeAlpha! : m)),
          };
    const inherited =
      this.parentAlpha === 1
        ? this.inheritedColor
        : composeColor(
            { mult: [1, 1, 1, this.parentAlpha], add: [0, 0, 0, 0] },
            this.inheritedColor,
          );
    const combined = composeColor(inherited, local),
      capture = this.glows.length > 0 || !!this.bitmapCache,
      key = JSON.stringify([combined, capture]);
    if (key === this.colorKey) return;
    this.colorKey = key;
    this.combinedColor = combined;
    this.combinedAlpha = transformAlpha(combined.mult[3], combined.add[3]);
    this.stamp = ++stampClock;
    this.lastFrame = -1;
    this.colorFilter?.destroy();
    this.colorFilter = null;
    this.root.alpha = 1;
    const { mult: m, add: a } = combined;
    this.root.visible = m[3] !== 0 || a[3] !== 0;
    // Unfiltered branches pass accumulated color to their leaves. A filtered object
    // captures with identity color, then applies its accumulated color AFTER the glows.
    if (!this.bubble && (capture || this.terminal)) {
      const identity = m.every((n) => n === 1) && a.every((n) => n === 0);
      if (!identity) {
        if (
          !capture &&
          m[3] >= 0 &&
          m[3] <= 1 &&
          m.slice(0, 3).every((n) => n === 1) &&
          a.every((n) => n === 0)
        )
          this.root.alpha = m[3];
        else {
          this.colorFilter = new ColorFilter(combined);
        }
      }
    }
    this.applyFilters();
  }
  /** LAYER is an isolated surface: child ERASE must not punch through the game. */
  setBlendMode(mode: number, inherited: BLEND_MODES = 'normal') {
    const isolate = mode === 2;
    if (isolate !== !!this.isolation) {
      this.isolation?.destroy();
      this.isolation = isolate ? new AlphaFilter({ alpha: 1, resolution: 'inherit' }) : null;
      this.refreshColor();
    }
    const local: BLEND_MODES =
      mode === 12
        ? 'erase'
        : mode === 8
          ? 'add'
          : mode === 3
            ? 'multiply'
            : mode === 4
              ? 'screen'
              : 'inherit';
    const effective = local === 'inherit' ? inherited : local;
    this.localBlend = local;
    if (effective !== this.effectiveBlend) this.lastFrame = -1;
    this.effectiveBlend = effective;
    this.applyFilters();
    // Capture source normally; apply its effective blend only on the final filtered quad.
    this.root.blendMode = this.root.filters?.length ? 'normal' : local;
  }
  private setPlacementFilters(p: DisplayPlacement) {
    // A bubble leaf in the new look has no picture to glow or cache (plan section 3).
    if (this.bubble) return;
    const key = JSON.stringify([p.filters ?? [], p.cacheAsBitmap ?? 0]);
    if (key === this.filterKey) return;
    this.filterKey = key;
    const filters = p.filters ?? [];
    while (this.glows.length > filters.length) this.glows.pop()!.destroy();
    filters.forEach((f, i) => {
      if (this.glows[i]) this.glows[i].setOptions(f);
      else this.glows.push(new GlowFilter(f));
    });
    if (p.cacheAsBitmap) this.bitmapCache ??= new AlphaFilter({ alpha: 1, resolution: 'inherit' });
    else {
      this.bitmapCache?.destroy();
      this.bitmapCache = null;
    }
    this.refreshColor();
    this.applyFilters();
  }
  private applyFilters() {
    const captured = !!this.root.filters?.length;
    const filters = [...this.glows, this.colorFilter, this.bitmapCache, this.isolation].filter(
      (f) => f !== null,
    );
    for (const f of filters) f.blendMode = 'normal';
    if (filters.length) filters.at(-1)!.blendMode = this.effectiveBlend;
    this.root.filters = filters.length ? filters : null;
    this.root.blendMode = filters.length ? 'normal' : this.localBlend;
    if (captured !== !!filters.length) this.lastFrame = -1;
  }
  destroy() {
    for (const child of this.children.values()) child.view.destroy();
    this.children.clear();
    this.ordered.length = 0;
    this.colorFilter?.destroy();
    this.isolation?.destroy();
    this.bitmapCache?.destroy();
    for (const glow of this.glows) glow.destroy();
    if (!this.root.destroyed) this.root.destroy({ children: true });
  }
}
