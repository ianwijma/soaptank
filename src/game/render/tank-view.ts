import { Container, Graphics, Matrix, Sprite } from 'pixi.js';
import type { AssetPack } from '../assets/asset-pack';
import type { PoseReader } from '../core/art/pose-store';
import { tankProtectionRadius } from '../core/art/tank-shapes';
import type { Tank, TankChild, TankDesign } from '../core/types';
import { partById } from '../data/catalog';
import type { Affine } from './dewdrop-tank';
import { FLASH_END, hitAge, newSquash, shrinkEase, squashAt } from './fx/hit-sequence';
import { renderTimeMs } from './render-clock';
import {
  FILM_ALPHA,
  FILM_ANGLE,
  FILM_OWN,
  FILM_PART,
  FILM_R,
  FILM_STRIDE,
  FILM_TYPE,
  FILM_X,
  FILM_Y,
  type ShieldCircle,
  type TankFilmHook,
  type TankShieldHook,
} from './tank-film-hook';

/** At most this many parts of one tank squash at once (the hit sequence). */
const SQUASH_SLOTS = 4;
const DEG = Math.PI / 180;
import { SymbolView, type RasterTextures } from './symbol-view';
import { gunBubble } from './tank-shapes';

/** Shared live pose for the world and tank-information portrait. No simulation clocks advance here. */
export class TankView {
  container = new Container();
  private parts: { root: Container; animation?: SymbolView; sprite?: Sprite }[];
  /** Squash slots: part index (-1 free), when it was struck, tank-local hit heading in radians. */
  private readonly sqPart = new Int16Array(SQUASH_SLOTS).fill(-1);
  private readonly sqT0 = new Float64Array(SQUASH_SLOTS);
  private readonly sqAngle = new Float64Array(SQUASH_SLOTS);
  /** Per part: the scale (1 = the sim's) drawn last frame, where a shrink began from and when (NaN = none). */
  private readonly drawn: Float64Array;
  private readonly shrinkFrom: Float64Array;
  private readonly shrinkT0: Float64Array;
  private readonly squash = newSquash();
  private readonly squashMatrix = new Matrix();
  private reducedMotion = false;
  /**
   * The film that draws the bubbles (`tank-film-hook.ts`), set by the renderer. While it is active
   * their circles are kept in `filmCircles` and handed to it by `drawFilm`; otherwise the bubbles
   * are not drawn.
   */
  film?: TankFilmHook;
  /** The tank this view last gave the film (a hit is told to the film with it). */
  private filmTank?: Tank;
  /** True while the last update gave the bubbles to the film. */
  private filming = false;
  /** The circles of the last film update, `FILM_STRIDE` numbers each (see `tank-film-hook.ts`). */
  private filmCircles = new Float64Array(0);
  private filmUsed = 0;
  private filmPart = 0;
  /** The bubble that holds the gun of the part being walked: its leaf view and circle. */
  private filmGun?: SymbolView;
  private filmGunCircle = 0;
  /** Per part: what the last bubble walk of it saw and where it wrote its circles. */
  private readonly filmWalks: {
    stamp: number;
    start: number;
    count: number;
    local: Float64Array;
  }[] = [];
  private readonly visitFilm = (view: SymbolView, m: Affine, alpha: number) => {
    const circles = view.bubble!.circles,
      part = this.design.parts[this.filmPart]!,
      angle = this.parts[this.filmPart]!.root.rotation;
    for (let ci = 0; ci < circles.length; ci++) {
      const circle = circles[ci]!,
        k = this.filmUsed++;
      if ((k + 1) * FILM_STRIDE > this.filmCircles.length) {
        const grown = new Float64Array(Math.max(16 * FILM_STRIDE, this.filmCircles.length * 2));
        grown.set(this.filmCircles);
        this.filmCircles = grown;
      }
      const f = this.filmCircles,
        o = k * FILM_STRIDE;
      f[o + FILM_X] = m.a * circle.x + m.c * circle.y + m.tx;
      f[o + FILM_Y] = m.b * circle.x + m.d * circle.y + m.ty;
      f[o + FILM_R] = Math.sqrt(Math.abs((m.a * m.d - m.b * m.c) * circle.rx * circle.ry));
      f[o + FILM_PART] = this.filmPart;
      f[o + FILM_TYPE] = part.type;
      f[o + FILM_ANGLE] = angle;
      f[o + FILM_ALPHA] = alpha;
      f[o + FILM_OWN] = view === this.filmGun && ci === this.filmGunCircle ? 1 : 0;
    }
  };
  /**
   * The shield dome (`tank-film-hook.ts`), set by the renderer. While it is active the circles of
   * the shield are given to it by `drawShield`.
   */
  shieldHook?: TankShieldHook;
  private shieldCircles: ShieldCircle[] = [];
  private statusMark = new Graphics();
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
    this.drawn = new Float64Array(this.parts.length).fill(1);
    this.shrinkFrom = new Float64Array(this.parts.length);
    this.shrinkT0 = new Float64Array(this.parts.length).fill(NaN);
  }
  /** Reduced motion: no squash (the shrink and everything else stays). */
  setReducedMotion(on: boolean) {
    this.reducedMotion = on;
    if (on) this.sqPart.fill(-1);
  }
  private partIndex(key: string): number {
    const parts = this.design.parts;
    for (let i = 0; i < parts.length; i++) if (parts[i]!.key === key) return i;
    return -1;
  }
  /**
   * The part `partKey` was struck. `angle` is the hit heading in degrees in the tank's own
   * frame. The part squashes for one hit; a part already squashing starts again, and with all slots
   * busy the oldest is taken. Allocates nothing.
   */
  noteHit(partKey: string, angle: number, now: number) {
    if (this.reducedMotion) return;
    const i = this.partIndex(partKey);
    if (i < 0) return;
    // The photoreal film dents the struck bubble from the side the shot came from.
    if (this.film?.active && this.filmTank) this.film.noteHit?.(this.filmTank, i, angle * DEG, now);
    let same = -1,
      free = -1,
      oldest = 0;
    for (let s = 0; s < SQUASH_SLOTS; s++) {
      if (this.sqPart[s] === i) same = s;
      else if (this.sqPart[s]! < 0) free = s;
      else if (this.sqT0[s]! < this.sqT0[oldest]!) oldest = s;
    }
    const slot = same >= 0 ? same : free >= 0 ? free : oldest;
    this.sqPart[slot] = i;
    this.sqT0[slot] = now;
    this.sqAngle[slot] = angle * DEG;
  }
  /** The part `partKey` degrades; its drawn scale eases from what it is to the sim's new one. */
  noteDegrade(partKey: string, now: number) {
    const i = this.partIndex(partKey);
    if (i < 0) return;
    this.shrinkFrom[i] = this.drawn[i]!;
    this.shrinkT0[i] = now;
  }
  /** The ratio of the drawn scale of part `i` to the sim's, now; 1 when nothing eases. */
  private shrinkRatio(i: number, simVisible: boolean, now: number): number {
    const t0 = this.shrinkT0[i]!;
    let r = 1;
    if (t0 === t0) {
      const a = hitAge(now, t0),
        target = simVisible ? 1 : 0;
      if (a >= FLASH_END) {
        this.shrinkT0[i] = NaN;
        r = target;
      } else {
        const from = this.shrinkFrom[i]!;
        r = from + (target - from) * shrinkEase(a);
      }
    } else if (!simVisible) r = 0;
    this.drawn[i] = r;
    return r;
  }
  /**
   * The part's matrix in the tank with its squash and shrink: the struck part is squashed along the
   * hit axis about its centre and shifted along the hit direction; the shrink scales it about the
   * centre. Returns `lt` itself when neither applies.
   */
  private effective(i: number, lt: Matrix, now: number): Matrix {
    let slot = -1;
    for (let s = 0; s < SQUASH_SLOTS; s++) if (this.sqPart[s] === i) slot = s;
    if (slot >= 0 && hitAge(now, this.sqT0[slot]!) >= FLASH_END) {
      this.sqPart[slot] = -1;
      slot = -1;
    }
    // The shrink is already in `lt`: the part's root is scaled by it in `update`.
    if (slot < 0) return lt;
    const sq = this.squash;
    sq.sx = sq.sy = 1;
    sq.off = 0;
    let c = 1,
      s = 0;
    if (slot >= 0) {
      squashAt(hitAge(now, this.sqT0[slot]!), sq);
      c = Math.cos(this.sqAngle[slot]!);
      s = Math.sin(this.sqAngle[slot]!);
    }
    // The squash as a matrix: sx along the axis (c, s), sy across it.
    const dx = sq.sx - 1,
      dy = sq.sy - 1,
      s00 = 1 + dx * c * c + dy * s * s,
      s01 = (dx - dy) * c * s,
      s11 = 1 + dx * s * s + dy * c * c;
    const part = this.design.parts[i]!,
      shift = sq.off * part.radius * part.scale,
      m = this.squashMatrix;
    m.a = s00 * lt.a + s01 * lt.b;
    m.b = s01 * lt.a + s11 * lt.b;
    m.c = s00 * lt.c + s01 * lt.d;
    m.d = s01 * lt.c + s11 * lt.d;
    m.tx = lt.tx + shift * c;
    m.ty = lt.ty + shift * s;
    return m;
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
    const now = renderTimeMs();
    for (const [i, part] of t.design.parts.entries()) {
      const view = this.parts[i];
      view.root.visible =
        t.displayChildren.includes(`part:${part.key}`) &&
        !t.hiddenParts.has(part.key) &&
        !t.removedParts.has(part.key);
      // A degraded part is hidden by the sim at once; its shrink keeps it drawn until it is gone.
      const ratio = this.shrinkRatio(i, view.root.visible, now);
      if (
        !view.root.visible &&
        ratio > 0.001 &&
        t.displayChildren.includes(`part:${part.key}`) &&
        !t.removedParts.has(part.key)
      )
        view.root.visible = true;
      else if (!view.root.visible) this.drawn[i] = 0;
      // The shrink scales the whole part (its raster art as well as its bubbles) about its origin.
      view.root.scale.set(part.scale * this.drawn[i]!);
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
      }
    }
    if (this.film?.active) this.updateFilm();
    else this.filming = false;
    this.updateShields(t);
    this.orderChildren(t);
    this.statusMark.clear();
    if (t.displayChildren.includes('status') && t.status.stun > 0)
      this.statusMark.star(0, -t.radius - 6, 5, 5, 2).fill(0xffffff);
    if (t.displayChildren.includes('infection') && t.status.infect > 0)
      this.container.tint = 0xb1ed80;
    else if (t.displayChildren.includes('status') && t.status.sticky > 0)
      this.container.tint = 0xbbb0ff;
    else this.container.tint = 0xffffff;
  }
  /** Collects the circles of the shield dome: the mounted films first, then the tank's own. */
  private updateShields(t: Tank) {
    this.shieldCircles.length = 0;
    for (const clip of t.shieldClips)
      if (clip.kind === 'film' && t.displayChildren.includes(clip.key))
        this.shieldCircles.push({
          radius: Number.isNaN(clip.diameter) ? 65 : clip.diameter / 2,
          alpha: t.alpha,
        });
    const shieldFilm = t.displayChildren.includes('shield-film');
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
      const radius = Number.isNaN(diameter) ? 65 : diameter / 2;
      this.shieldCircles.push({ radius, alpha: t.alpha });
    }
  }
  /**
   * Walks the parts and keeps each bubble's circle (centre and radius in the tank's space) for the
   * film. The squash and shrink of a part are in its matrix, so they are in the circles.
   */
  private updateFilm() {
    if (!this.filming) {
      this.filming = true;
      for (const walk of this.filmWalks) walk.stamp = -1;
    }
    const now = renderTimeMs();
    this.filmUsed = 0;
    for (const [i, part] of this.parts.entries()) {
      const walk = (this.filmWalks[i] ??= {
        stamp: -1,
        start: 0,
        count: 0,
        local: new Float64Array(6),
      });
      if (!part.animation || !part.root.visible) {
        walk.stamp = -1;
        continue;
      }
      part.root.updateLocalTransform();
      // The matrix the walk is given: the part's own, with its squash and shrink when it has them.
      const lt = this.effective(i, part.root.localTransform, now),
        local = walk.local;
      // A part whose pictures, colours and matrix are what they were, and whose circles still sit
      // in the same slots, keeps those it wrote last time.
      if (
        walk.stamp === part.animation.stamp &&
        walk.start === this.filmUsed &&
        local[0] === lt.a &&
        local[1] === lt.b &&
        local[2] === lt.c &&
        local[3] === lt.d &&
        local[4] === lt.tx &&
        local[5] === lt.ty
      ) {
        this.filmUsed += walk.count;
        continue;
      }
      this.filmPart = i;
      const gun = gunBubble(this.design.parts[i]!.type);
      this.filmGun = gun && part.animation.at(gun.path);
      this.filmGunCircle = gun?.circle ?? 0;
      walk.start = this.filmUsed;
      part.animation.walkBubbles(lt, 1, this.visitFilm);
      walk.count = this.filmUsed - walk.start;
      walk.stamp = part.animation.stamp;
      local[0] = lt.a;
      local[1] = lt.b;
      local[2] = lt.c;
      local[3] = lt.d;
      local[4] = lt.tx;
      local[5] = lt.ty;
    }
  }
  /**
   * Hands the circles of the last update to the film, with the matrix that takes them into the
   * layer above. Call after the container has been placed. Does nothing unless the film is active.
   */
  drawFilm(t: Tank) {
    const hook = this.film;
    if (!hook?.active || !this.filming) return;
    this.filmTank = t;
    this.container.updateLocalTransform();
    hook.drawTank(t, this.container.localTransform, this.filmCircles, this.filmUsed);
  }
  /**
   * Hands the shield circles of the last update to the shield dome, with the matrix that takes them
   * into the layer above. Call after the container has been placed. Does nothing unless the hook
   * is active.
   */
  drawShield(t: Tank) {
    const hook = this.shieldHook;
    if (!hook?.active || this.shieldCircles.length === 0) return;
    this.container.updateLocalTransform();
    hook.draw(t, this.shieldCircles, this.container.localTransform);
  }
  private orderChildren(tank: Tank) {
    const entries: [TankChild, Container][] = this.parts.map((view, i) => [
      `part:${tank.design.parts[i].key}`,
      view.root,
    ]);
    entries.push(['status', this.statusMark]);
    // Absence means removeChild, not an implicit last-place entry. Keep detached
    // part views available for explicit reattachment of the same identity.
    const attached = new Set(tank.displayChildren);
    for (const [key, child] of entries)
      if (!attached.has(key) && child.parent === this.container) this.container.removeChild(child);
    let index = 0;
    for (const key of tank.displayChildren) {
      for (const [entryKey, child] of entries) {
        if (key !== entryKey) continue;
        child.label = key;
        if (child.parent !== this.container) this.container.addChildAt(child, index);
        else if (this.container.getChildIndex(child) !== index)
          this.container.setChildIndex(child, index);
        index++;
      }
    }
  }
  destroy() {
    for (const part of this.parts) {
      part.animation?.destroy();
      part.root.destroy({ children: true });
    }
    this.statusMark.destroy();
    this.container.destroy({ children: true });
  }
}
