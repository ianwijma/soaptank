import { Container, Graphics } from 'pixi.js';
import { DEFAULT_HUD_LAYOUT, mapButtonRect, mapRect, type HudLayout } from '../core/hud-layout';
import { hudSizes, hudUnit } from '../core/hud-panels';
import { mapCenter, mapDotFrame } from '../core/minimap';
import type { World } from '../simulation/world';
import { HUD_GLASS, HudGlass } from './hud-glass';
import { HUD_INK, HUD_SUN } from './hud-skin';

/** Half the size of the button's sign, CSS pixels at the device's own draw size. */
const SIGN = 6.5;

/** The compact / large / hidden map; a `HudLayout` places it. */
export class MinimapView {
  root = new Container();
  private paint = new Graphics();
  private glass = new HudGlass(2.6);
  constructor() {
    this.root.addChild(this.glass.root, this.paint);
  }
  private size = { width: 0, height: 0 };
  /** Where it is painted, in canvas pixels; null while it is left out. For tests. */
  painted() {
    if (!this.root.visible || !this.size.width) return null;
    const { x, y } = this.root.getGlobalPosition();
    return { x, y, ...this.size };
  }
  /** `resolution`: canvas pixels to a stage pixel. */
  update(world: World, layout: HudLayout = DEFAULT_HUD_LAYOUT, resolution = 1) {
    const { kind } = layout,
      sizes = hudSizes(kind),
      unit = hudUnit(kind),
      mode = world.mapMode,
      rect = mapRect(layout, mode),
      button = mapButtonRect(layout),
      folded = mode === 3,
      // The middle of the button's sign: in the compact map close to the corner, clear of the fields.
      sign = mode === 1 ? 16 * unit : button.width / 2,
      g = this.paint.clear();
    let signed = true;
    this.root.position.set(rect.x, rect.y);
    this.size = { width: rect.width, height: rect.height };
    this.glass.update(
      { ...rect, x: 0, y: 0 },
      folded ? HUD_GLASS.button : HUD_GLASS.panel,
      folded ? rect.width / 2 : sizes.corner,
      unit,
      resolution,
      folded && world.mapHovered ? 1 : 0,
    );
    if (!folded) {
      // The large map keeps the size of its cells from the data.
      const large = mode === 2,
        cell = large ? 25 : sizes.map.cell,
        r = large ? 7.5 : sizes.map.dot,
        line = Math.max(unit * 1.6, r * 0.18),
        center = mapCenter(world),
        x = (col: number) => rect.width / 2 + (col - center.col) * cell,
        y = (row: number) => rect.height / 2 + (row - center.row) * cell,
        edge = r + 4 * unit;
      const inside = (col: number, row: number) =>
        x(col) >= edge &&
        y(row) >= edge &&
        x(col) <= rect.width - edge &&
        y(row) <= rect.height - edge;
      for (const { from, to } of world.connections.values())
        if (inside(from.col, from.row) && inside(to.col, to.row))
          g.moveTo(x(from.col), y(from.row))
            .lineTo(x(to.col), y(to.row))
            .stroke({ color: HUD_INK, alpha: 0.55, width: line * 1.25 });
      for (const field of world.fields.values()) {
        if (!inside(field.col, field.row)) continue;
        const cx = x(field.col),
          cy = y(field.row),
          near = SIGN * unit + r;
        // A visited field in the sign's place is shown instead of it; the button still works.
        if (Math.abs(cx - sign) < near && Math.abs(cy - sign) < near) signed = false;
        g.circle(cx, cy, r)
          .fill({ color: HUD_INK, alpha: mapDotFrame(field) === 1 ? 0.45 : 0 })
          .stroke({ color: HUD_INK, width: line });
        if (field.destroyed)
          g.moveTo(cx - r, cy - r)
            .lineTo(cx + r, cy + r)
            .moveTo(cx + r, cy - r)
            .lineTo(cx - r, cy + r)
            .stroke({ color: HUD_INK, width: line });
      }
      // Here.
      g.circle(rect.width / 2, rect.height / 2, r * 0.62).fill(HUD_SUN);
    }
    if (signed) this.icon(g, sign, unit, mode, world.mapHovered);
  }
  /** What the button does next: a larger map, none, or the compact one. */
  private icon(g: Graphics, middle: number, unit: number, mode: number, hovered: boolean) {
    const half = SIGN * unit,
      from = middle - half,
      to = middle + half,
      stroke = { color: hovered ? HUD_SUN : HUD_INK, width: 1.8 * unit, cap: 'round' as const };
    if (mode === 2) {
      g.moveTo(from, middle).lineTo(to, middle).stroke(stroke);
      return;
    }
    g.roundRect(from, from, 2 * half, 2 * half, 3 * unit).stroke(stroke);
    if (mode === 1) g.circle(middle, middle, 1.8 * unit).fill(stroke.color);
    else
      g.moveTo(middle, from)
        .lineTo(middle, to)
        .moveTo(from, middle)
        .lineTo(to, middle)
        .stroke(stroke);
  }
  destroy() {
    this.glass.destroy();
    this.root.destroy({ children: true });
  }
}
