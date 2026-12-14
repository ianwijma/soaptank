import { Container, Graphics } from 'pixi.js';
import { rotate } from '../core/math';
import type { TacticalHudState } from '../core/tactical-hud';
import { radarRing, viewGeometry, type ViewGeometry } from '../core/view-geometry';
import type { HudSkin } from './hud-skin';
import type { HudShifts } from './motion-view';

/**
 * Ally rings, radar arrows and readouts are siblings of the fixed-stage HUD. The state's positions
 * are in visible-area pixels of the view, so whoever places `root` puts its origin at the visible
 * area's top left; the radar arrows sit on `radarRing(view)` around the view's centre.
 */
export class TacticalHudView {
  root = new Container();
  private paint = new Graphics();
  constructor() {
    this.root.addChild(this.paint);
  }
  /**
   * `shifts` move rings and health bars with their tanks' drawn places (smooth motion). Without a
   * `view` it is the 550x450 one (the fixtures').
   */
  update(
    state: TacticalHudState,
    shifts?: HudShifts,
    view: ViewGeometry = viewGeometry(),
    skin: HudSkin | null = null,
  ) {
    this.draw(state, shifts, view, skin);
  }
  private draw(
    state: TacticalHudState,
    shifts: HudShifts | undefined,
    view: ViewGeometry,
    skin: HudSkin | null,
  ) {
    // No plate here: the marks sit on the bare water, so in the new look the ink follows its light.
    const ink = skin?.waterInk ?? 0xffffff;
    const ring = radarRing(view);
    const g = this.paint.clear();
    for (const ally of state.allies) {
      const radius = ally.width / 2,
        shift = shifts?.allies.get(ally.uid),
        x = ally.x + (shift?.x ?? 0),
        y = ally.y + (shift?.y ?? 0);
      g.circle(x, y, radius).stroke({ color: ink, alpha: 0.15, width: 2 });
      g.moveTo(x, y - radius);
      g.arc(
        x,
        y,
        radius,
        -Math.PI / 2,
        -Math.PI / 2 + ((101 - ally.frame) / 100) * Math.PI * 2,
      ).stroke({ color: ink, alpha: 0.8, width: 2 });
    }
    for (const indicator of state.passives) {
      if (indicator.kind === 'health') {
        const shift = shifts?.passives.get(indicator.uid),
          left = indicator.x + (shift?.x ?? 0) - indicator.width / 2,
          y = indicator.y + (shift?.y ?? 0);
        g.rect(left, y - 2.5, indicator.width, 5).fill({ color: ink, alpha: 0.2 });
        g.rect(left, y - 2, indicator.width * indicator.fill, 4).fill({
          color: ink,
          alpha: 0.8,
        });
      } else {
        const points = [
          { x: ring.inner, y: -10 },
          { x: ring.outer, y: 0 },
          { x: ring.inner, y: 10 },
        ].flatMap((point) => {
          const p = rotate(point, indicator.angle);
          return [view.visible.cx + p.x, view.visible.cy + p.y];
        });
        g.poly(points).fill({ color: ink, alpha: 0.6 });
      }
    }
  }
  destroy() {
    this.root.destroy({ children: true });
  }
}
