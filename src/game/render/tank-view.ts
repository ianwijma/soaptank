import { ColorMatrixFilter, Container, Graphics, Sprite } from 'pixi.js';
import type { AssetPack } from '../assets/asset-pack';
import type { PoseReader } from '../core/art/pose-store';
import { tankProtectionRadius } from '../core/art/tank-shapes';
import type { Tank, TankChild, TankDesign } from '../core/types';
import { partById } from '../data/catalog';
import { GROWTH_BUBBLE, pinataMatrix, pinataTint } from './growth-colors';

type ColorMatrix = ColorMatrixFilter['matrix'];
import { SymbolView, type RasterTextures } from './symbol-view';

/** Shared live pose for the world and tank-information portrait. No simulation clocks advance here. */
export class TankView {
  container = new Container();
  private parts: { root: Container; animation?: SymbolView; sprite?: Sprite }[];
  private shield = new Graphics();
  private statusMark = new Graphics();
  private halo = new Graphics({ blendMode: 'add' });
  // The filter's own texture holds the whole tank and the halo ring. Left at its default of 1 it
  // is smaller than the screen on any sharper stage and the ring is stretched soft.
  // The filter's own texture holds the whole tank and the halo ring. Left at its default of 1 it
  // is smaller than the screen on any sharper stage and the ring is stretched soft.
  private washFilter = new ColorMatrixFilter({ resolution: 'inherit' });
  private mountedShields = new Map<TankChild, Graphics>();
  constructor(
    readonly design: TankDesign,
    private assets: AssetPack,
    private textures: RasterTextures,
    /** The world's poses. Reading a pose creates and moves nothing; the pack holds none. */
    private poses: PoseReader,
  ) {
    this.parts = design.parts.map((p) => {
      const root = new Container(),
        symbol = partById(p.type)?.symbol;
      let animation: SymbolView | undefined, sprite: Sprite | undefined;
      if (assets.hasPartTimeline(p.type) && symbol) {
        animation = new SymbolView(symbol, assets, textures);
        root.addChild(animation.root);
      } else {
        const raster = assets.part(p.type);
        sprite = new Sprite(textures.get(raster));
        sprite.position.set(raster.x, raster.y);
        sprite.width = raster.width;
        sprite.height = raster.height;
        root.addChild(sprite);
      }
      root.position.set(p.x, p.y);
      root.scale.set(p.scale);
      return { root, animation, sprite };
    });
  }
  /** The sprites of the visible parts that draw pictures, each with how many stage pixels one
   * authored pixel of its part covers now (the part's own scale and everything above it; not the
   * animation's own scaling of a bubble inside the part). */
  sprites(): { sprite: Sprite; scale: number }[] {
    return this.parts.flatMap((part) => {
      if (!part.root.visible) return [];
      const t = part.root.worldTransform,
        scale = Math.hypot(t.a, t.b);
      return [...(part.sprite ? [part.sprite] : []), ...(part.animation?.sprites() ?? [])].map(
        (sprite) => ({ sprite, scale }),
      );
    });
  }
  /** The pack's pictures changed scale: every part takes the new ones now. */
  retexture() {
    for (const [i, p] of this.design.parts.entries()) {
      const { animation, sprite } = this.parts[i];
      animation?.retexture();
      if (sprite) {
        const raster = this.assets.part(p.type);
        sprite.texture = this.textures.get(raster);
        sprite.position.set(raster.x, raster.y);
        sprite.width = raster.width;
        sprite.height = raster.height;
      }
    }
  }
  /**
   * `angles` are the blended body angle and then each part's angle (see `tankAngles`); without
   * them the tank is drawn at the angles it has now. Only placement is blended, never the poses.
   */
  update(t: Tank, angles?: readonly number[]) {
    this.container.angle = angles ? angles[0] : t.rotation;
    this.container.alpha = 1;
    this.shield.alpha = t.alpha;
    for (const [i, part] of t.design.parts.entries()) {
      const view = this.parts[i];
      view.root.visible =
        t.displayChildren.includes(`part:${part.key}`) &&
        !t.hiddenParts.has(part.key) &&
        !t.removedParts.has(part.key);
      view.root.angle =
        angles?.[i + 1] ?? t.guns.find((g) => g.part.key === part.key)?.angle ?? part.rotation;
      if (view.root.visible) {
        view.animation?.setParentAlpha(t.alpha);
        view.animation?.updatePose(this.poses.partClip(t, part));
        if (view.sprite) {
          view.sprite.alpha = t.alpha;
          const raster = this.assets.livePart(t, part);
          view.sprite.texture = this.textures.get(raster);
          view.sprite.position.set(raster.x, raster.y);
          view.sprite.width = raster.width;
          view.sprite.height = raster.height;
        }
        // Editor leaves keep the shared gold; hostile live mounts get a mild warm tint.
        view.root.tint = t.side === 'enemy' && part.type >= 2000 ? 0xffe6cc : 0xffffff;
      }
    }
    this.shield.clear();
    const shieldFilm = t.displayChildren.includes('shield-film');
    const films = t.shieldClips.filter((clip) => clip.kind === 'film');
    const keys = new Set<TankChild>(films.map((clip) => clip.key));
    for (const [key, view] of this.mountedShields)
      if (!keys.has(key)) {
        view.destroy();
        this.mountedShields.delete(key);
      }
    for (const clip of films) {
      let view = this.mountedShields.get(clip.key);
      if (!view) {
        view = new Graphics();
        view
          .circle(0, 0, Number.isNaN(clip.diameter) ? 65 : clip.diameter / 2)
          .fill({ color: 0xaaddff, alpha: 0.07 })
          .stroke({ color: 0xbbeeff, alpha: 0.65, width: 1.5 });
        this.mountedShields.set(clip.key, view);
      }
      view.alpha = t.alpha;
      view.visible = t.displayChildren.includes(clip.key);
    }
    if (
      shieldFilm ||
      (t.design.parts.some((p) => p.type === 5005) &&
        t.forcefieldReady &&
        t.forcefieldAttached &&
        t.displayChildren.includes('forcefield'))
    ) {
      const diameter = shieldFilm
        ? t.side === 'player'
          ? (t.shieldDiameter ?? tankProtectionRadius(this.poses, t) * 2)
          : t.radius * 2
        : this.poses.forcefieldRadius(t) * 2.1;
      this.shield
        .circle(0, 0, Number.isNaN(diameter) ? 65 : diameter / 2)
        .fill({ color: 0xaaddff, alpha: 0.07 })
        .stroke({ color: 0xbbeeff, alpha: 0.65, width: 1.5 });
    }
    this.orderChildren(t);
    this.statusMark.clear();
    this.drawPinata(t);
    if (t.displayChildren.includes('status') && t.status.stun > 0)
      this.statusMark.star(0, -t.radius - 6, 5, 5, 2).fill(0xffffff);
    if (t.displayChildren.includes('infection') && t.status.infect > 0)
      this.container.tint = 0xb1ed80;
    else if (t.displayChildren.includes('status') && t.status.sticky > 0)
      this.container.tint = 0xbbb0ff;
    else this.container.tint = 0xffffff;
  }
  /** The piñata shimmers in the growth bubble's colours: a wash over the body plus an additive halo. */
  private drawPinata(t: Tank) {
    const shimmer = t.pinata ? pinataTint(t.age) : undefined;
    this.halo.clear();
    if (shimmer === undefined) {
      this.container.filters = null;
      if (this.halo.parent) this.container.removeChild(this.halo);
      return;
    }
    this.washFilter.matrix = pinataMatrix(shimmer) as ColorMatrix;
    this.container.filters = [this.washFilter];
    const r = t.radius;
    this.halo
      .circle(0, 0, r + 5)
      .fill({ color: GROWTH_BUBBLE.glow, alpha: 0.1 })
      .circle(0, 0, r + 1)
      .stroke({ color: shimmer, alpha: 0.9, width: 2 });
    this.halo.alpha = t.alpha;
    this.container.addChild(this.halo);
  }
  private orderChildren(tank: Tank) {
    const entries: [TankChild, Container][] = this.parts.map((view, i) => [
      `part:${tank.design.parts[i].key}`,
      view.root,
    ]);
    entries.push(...this.mountedShields);
    entries.push(
      [tank.displayChildren.includes('shield-film') ? 'shield-film' : 'forcefield', this.shield],
      ['status', this.statusMark],
    );
    // Absence means removeChild, not an implicit last-place entry. Keep detached
    // part/clip views available for explicit reattachment of the same identity.
    const attached = new Set(tank.displayChildren);
    for (const [key, child] of entries)
      if (!attached.has(key) && child.parent === this.container) this.container.removeChild(child);
    let index = 0;
    for (const key of tank.displayChildren)
      for (const [entryKey, child] of entries) {
        if (key !== entryKey) continue;
        child.label = key;
        if (child.parent !== this.container) this.container.addChildAt(child, index);
        else if (this.container.getChildIndex(child) !== index)
          this.container.setChildIndex(child, index);
        index++;
      }
  }
  destroy() {
    this.container.filters = null;
    for (const part of this.parts) {
      part.animation?.destroy();
      part.root.destroy({ children: true });
    }
    this.shield.destroy();
    this.statusMark.destroy();
    this.halo.destroy();
    this.washFilter.destroy();
    for (const view of this.mountedShields.values()) view.destroy();
    this.mountedShields.clear();
    this.container.destroy({ children: true });
  }
}
