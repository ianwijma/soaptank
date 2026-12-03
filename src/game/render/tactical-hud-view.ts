import { Container, Graphics } from 'pixi.js';
import { VISIBLE_AREA } from '../core/constants';
import { rotate } from '../core/math';
import type { TacticalHudState } from '../core/tactical-hud';
import type { HudShifts } from './motion-view';

/** Ally rings, radar arrows and readouts are siblings of the fixed-stage HUD. */
export class TacticalHudView {
  root = new Container();
  private paint = new Graphics();
  constructor() {
    this.root.addChild(this.paint);
  }
  /** `shifts` move rings and health bars with their tanks' drawn places (smooth motion). */
  update(state: TacticalHudState, shifts?: HudShifts) {
    this.draw(state, shifts);
  }
  private draw(state: TacticalHudState, shifts?: HudShifts) {
    const g = this.paint.clear();
    for (const ally of state.allies) {
      const radius = ally.width / 2,
        shift = shifts?.allies.get(ally.uid),
        x = ally.x + (shift?.x ?? 0),
        y = ally.y + (shift?.y ?? 0);
      g.circle(x, y, radius).stroke({ color: 0xffffff, alpha: 0.15, width: 2 });
      g.moveTo(x, y - radius);
      g.arc(
        x,
        y,
        radius,
        -Math.PI / 2,
        -Math.PI / 2 + ((101 - ally.frame) / 100) * Math.PI * 2,
      ).stroke({ color: 0xffffff, alpha: 0.8, width: 2 });
    }
    for (const indicator of state.passives) {
      if (indicator.kind === 'health') {
        const shift = shifts?.passives.get(indicator.uid),
          left = indicator.x + (shift?.x ?? 0) - indicator.width / 2,
          y = indicator.y + (shift?.y ?? 0);
        g.rect(left, y - 2.5, indicator.width, 5).fill({ color: 0xffffff, alpha: 0.2 });
        g.rect(left, y - 2, indicator.width * indicator.fill, 4).fill({
          color: 0xffffff,
          alpha: 0.8,
        });
      } else {
        const points = [
          { x: 200, y: -10 },
          { x: 220, y: 0 },
          { x: 200, y: 10 },
        ].flatMap((point) => {
          const p = rotate(point, indicator.angle);
          return [VISIBLE_AREA.cx + p.x, VISIBLE_AREA.cy + p.y];
        });
        g.poly(points).fill({ color: 0xffffff, alpha: 0.6 });
      }
    }
  }
  destroy() {
    this.root.destroy({ children: true });
  }
}
