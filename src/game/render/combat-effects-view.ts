import { Container, Graphics } from 'pixi.js';
import type { Effect, Field } from '../core/types';
import type { Look } from './dewdrop-tank';
import { PALE_AQUA, collapseRingStroke, hintColor, newRingStroke } from './fx/hit-sequence';
import { FieldLowerEffectsView, type LowerEffectMaskPaint } from './field-lower-effects-view';
import { readEffectPlayback } from '../simulation/effect-playback';
import {
  coverRect,
  SHAKE_MARGIN,
  viewGeometry,
  type ScreenRect,
  type ViewGeometry,
} from '../core/view-geometry';
import screenArt from '../data/screen-effect-art.json';

/** Paint projection retains the actual engine object independently of its transformed values. */
export interface EffectPaint extends Effect {
  readonly clip?: Effect;
  readonly parentAlpha?: number;
  readonly field?: Field;
}

/** Separate under-field and over-projectile layers, sharing the engine's effect identities. */
export class CombatEffectsView {
  bottom = new Container();
  top = new Container();
  screen = new Container();
  private effectNodes = new Map<Effect, Graphics>();
  private lowerViews = new Map<Field, FieldLowerEffectsView>();
  private cover: ScreenRect;
  /**
   * The screen layer is centred on the view's centre (the box's centre) and its full-area effects
   * (ink and the other screen clips) cover the whole visible area. Without a
   * view it is the 550x450 one of the fixtures.
   */
  constructor(view: ViewGeometry = viewGeometry()) {
    this.cover = coverRect(view, SHAKE_MARGIN);
    this.screen.position.set(view.box.cx, view.box.cy);
  }
  /** The view changed size: the next `update` covers it. */
  setView(view: ViewGeometry) {
    // Reaching `SHAKE_MARGIN` past the view, like the flashes: a shaken picture leaves no strip.
    this.cover = coverRect(view, SHAKE_MARGIN);
    this.screen.position.set(view.box.cx, view.box.cy);
  }
  lower(field: Field) {
    return this.lowerViews.get(field);
  }
  private readonly ringStroke = newRingStroke();
  /** `look` and `light` (0..1) only matter to the new look's toned-down collapse ring. */
  update(
    effects: readonly EffectPaint[],
    masks: readonly LowerEffectMaskPaint[] = [],
    look: Look = 'classic',
    light = 1,
  ) {
    const fields = new Set(masks.map(({ field }) => field));
    for (const mask of masks) {
      let view = this.lowerViews.get(mask.field);
      if (!view) {
        view = new FieldLowerEffectsView(mask.read);
        this.lowerViews.set(mask.field, view);
        this.bottom.addChild(view.root);
      }
      view.update(mask);
    }
    const activeEffects = new Set<Effect>();
    const order = new Map<Container, number>();
    for (const effect of effects) {
      const identity = effect.clip ?? effect;
      const alpha = effect.parentAlpha ?? 1;
      const playback = readEffectPlayback(identity);
      const layer =
        effect.layer === 'screen'
          ? this.screen
          : effect.layer === 'bottom'
            ? effect.field
              ? this.lowerViews.get(effect.field)?.content
              : this.bottom
            : this.top;
      if (!layer) throw new Error('Lower effect has no actual field mask projection');
      const index = order.get(layer) ?? 0;
      order.set(layer, index + 1);
      activeEffects.add(identity);
      let graphics = this.effectNodes.get(identity);
      if (!graphics) this.effectNodes.set(identity, (graphics = new Graphics()));
      if (graphics.parent !== layer) layer.addChild(graphics);
      layer.setChildIndex(graphics, index);
      graphics.clear();
      graphics.position.set(effect.x, effect.y);
      graphics.angle = effect.rotation ?? 0;
      graphics.scale.set(effect.scale ?? 1);
      graphics.alpha = alpha;
      const duration = playback.status === 'retained' ? playback.totalFrames : effect.duration;
      const age =
        playback.status === 'retained'
          ? playback.currentFrame - 1
          : effect.frame !== undefined
            ? effect.frame - 1
            : effect.age % duration;
      const progress = age / Math.max(1, duration - 1);
      const screenClip = Object.values(screenArt).find((clip) => clip.symbol === effect.symbol);
      if (effect.symbol === screenArt.collapse.symbol) {
        // Procedural substitute for the isolated erase/glow animation artwork.
        const radius = 423.75 * (0.35 + progress);
        if (look === 'new') {
          // Round 8: a pale stroke over a film-colour hint, so the ring is not a flat grey in light water.
          const stroke = collapseRingStroke(progress, light, this.ringStroke);
          if (stroke.paleAlpha > 0)
            graphics
              .circle(0, 0, radius)
              .stroke({ color: PALE_AQUA, alpha: stroke.paleAlpha, width: stroke.width });
          graphics
            .circle(0, 0, radius)
            .stroke({ color: hintColor(light), alpha: stroke.hintAlpha, width: stroke.width });
        } else
          graphics.circle(0, 0, radius).stroke({
            color: 0xe3fcff,
            alpha: (1 - progress) * 0.65,
            width: Math.max(1, 35 * (1 - progress)),
          });
      } else if (screenClip) {
        graphics.rect(this.cover.left, this.cover.top, this.cover.width, this.cover.height).fill({
          color: effect.symbol === screenArt.ink.symbol ? 0x101c36 : 0xffffff,
          alpha: screenClip.opacity[age] * (effect.symbol === screenArt.ink.symbol ? 0.85 : 1),
        });
      } else if (effect.symbol === 2175) {
        const placement =
          playback.status === 'retained'
            ? playback.pose.placements.find(
                (p) => playback.pose.children.get(p.depth)?.clip === playback.lineTarget,
              )
            : undefined;
        const lines =
          placement && playback.status === 'retained' ? (playback.lineTarget?.lines ?? []) : [];
        graphics.moveTo(0, 0);
        for (const line of lines)
          graphics.lineTo(line.x, line.y).stroke({
            color: line.color,
            width: line.width,
            alpha: line.alpha * (placement?.color?.mult[3] ?? 1),
          });
      } else {
        graphics.circle(0, 0, Math.max(0.1, effect.radius * progress)).stroke({
          color: effect.color,
          width: effect.symbol === 1723 ? 2 : 1.3,
          alpha: (1 - progress) * 0.7,
        });
      }
    }
    for (const [clip, graphics] of this.effectNodes)
      if (!activeEffects.has(clip)) {
        graphics.destroy();
        this.effectNodes.delete(clip);
      }
    // Reparent/prune effect nodes first; disposing a former field must not destroy
    // an active effect that moved to another physical layer this update.
    for (const [field, view] of this.lowerViews)
      if (!fields.has(field)) {
        view.destroy();
        this.lowerViews.delete(field);
      } else view.root.visible &&= view.content.children.length > 0;
  }
  destroy() {
    this.update([]);
    this.bottom.destroy({ children: true });
    this.top.destroy({ children: true });
    this.screen.destroy({ children: true });
  }
}
