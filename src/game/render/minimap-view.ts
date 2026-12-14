import { Container, Graphics } from 'pixi.js';
import { MINIMAP, mapCenter, mapDotFrame } from '../core/minimap';
import type { Vec } from '../core/types';
import type { World } from '../simulation/world';
import { cornerBrackets, glassCapsule, type HudSkin } from './hud-skin';

/** The compact / large / hidden map, fixed in stage coordinates; `offset` is the HUD layout's. */
export class MinimapView {
  root = new Container();
  private paint = new Graphics();
  /** The new look's glass, under the marks. */
  private plate = new Graphics();
  private plateKey = '';
  private skin: HudSkin | null = null;
  constructor() {
    this.root.position.set(MINIMAP.origin.x, MINIMAP.origin.y);
    this.root.addChild(this.paint, this.plate);
    this.plate.zIndex = -1;
    this.plate.visible = false;
    this.root.sortableChildren = true;
  }
  /** `largeWidth` narrows the large map (the HUD layout's `largeMapWidth`). */
  update(
    world: World,
    offset: Vec = { x: 0, y: 0 },
    largeWidth?: number,
    skin: HudSkin | null = null,
  ) {
    this.root.position.set(MINIMAP.origin.x + offset.x, MINIMAP.origin.y + offset.y);
    this.draw(world, largeWidth, skin);
  }
  private draw(world: World, largeWidth: number | undefined, skin: HudSkin | null) {
    const ink = skin?.ink ?? 0xffffff;
    const g = this.paint,
      mode = world.mapMode,
      authored = MINIMAP.modes[mode - 1];
    // A narrower large map keeps its cells' size and stays centred on the same field.
    const cut =
      mode === 2 && authored.size && largeWidth !== undefined
        ? Math.max(0, authored.size.width - largeWidth)
        : 0;
    const layout = cut
      ? {
          scale: authored.scale,
          center: { x: authored.center.x - cut / 2, y: authored.center.y },
          size: { width: authored.size!.width - cut, height: authored.size!.height },
        }
      : authored;
    const center = mapCenter(world);
    g.clear();
    this.plate.visible = skin !== null;
    if (skin !== this.skin) {
      this.skin = skin;
      this.plateKey = '';
    }
    if (skin) {
      // The glass is drawn once into its own layer and again only when its shape changes.
      const key = `${layout.size?.width}x${layout.size?.height}`;
      if (key !== this.plateKey) {
        this.plateKey = key;
        const p = this.plate.clear();
        if (layout.size) {
          glassCapsule(p, skin, 0, 0, layout.size.width, layout.size.height, 8, skin.mapPlate);
          cornerBrackets(p, skin, layout.size.width, layout.size.height);
        }
        // The same corner radius as the map, so the button's corner sits in the map's.
        glassCapsule(p, skin, 0, 0, 24.5, 24, 8);
      }
    }
    if (layout.size) {
      if (!skin)
        g.roundRect(0, 0, layout.size.width, layout.size.height, 8)
          .fill({ color: 0xffffff, alpha: 0.05 })
          .stroke({ color: 0xffffff, alpha: 0.2, width: 5 });
      const x = (col: number) => layout.center.x + (col - center.col) * 25 * layout.scale;
      const y = (row: number) => layout.center.y + (row - center.row) * 25 * layout.scale;
      // The simple fallback uses the same viewport and cell spacing as the authored map.
      const inside = (col: number, row: number) =>
        x(col) > 8 &&
        y(row) > 8 &&
        x(col) < layout.size!.width - 8 &&
        y(row) < layout.size!.height - 8;
      for (const { from, to } of world.connections.values()) {
        if (inside(from.col, from.row) && inside(to.col, to.row))
          g.moveTo(x(from.col), y(from.row))
            .lineTo(x(to.col), y(to.row))
            .stroke({ color: ink, alpha: skin ? 0.55 : 1, width: 2 * layout.scale });
      }
      for (const field of world.fields.values()) {
        if (!inside(field.col, field.row)) continue;
        const cx = x(field.col),
          cy = y(field.row),
          r = 7.5 * layout.scale;
        g.circle(cx, cy, r)
          .fill({ color: ink, alpha: mapDotFrame(field) === 1 ? (skin ? 0.4 : 0.3) : 0 })
          .stroke({ color: ink, width: skin ? Math.max(1.2, layout.scale) : layout.scale });
        if (field.destroyed)
          g.moveTo(cx - r, cy - r)
            .lineTo(cx + r, cy + r)
            .moveTo(cx + r, cy - r)
            .lineTo(cx - r, cy + r)
            .stroke({ color: ink, width: 1.5 * layout.scale });
      }
      g.circle(layout.center.x, layout.center.y, 1.75).fill({ color: ink, alpha: 0.75 });
    }
    if (skin) {
      if (world.mapHovered) g.roundRect(0, 0, 24.5, 24, 8).fill({ color: ink, alpha: 0.3 });
    } else
      g.roundRect(0, 0, 24.5, 24, 6).fill({ color: 0xffffff, alpha: world.mapHovered ? 0.5 : 0.2 });
    if (mode === 2) g.moveTo(6, 6.5).lineTo(17.4, 6.5).stroke({ color: ink, width: 1 });
    else {
      g.rect(6, 6.5, 11.4, 11).stroke({ color: ink, width: 1 });
      if (mode === 1) g.circle(11.7, 11.75, 1.75).stroke({ color: ink, width: 1 });
      else
        g.moveTo(11.7, 6.5)
          .lineTo(11.7, 17.5)
          .moveTo(6, 12)
          .lineTo(17.4, 12)
          .stroke({ color: ink, width: 1 });
    }
  }
  destroy() {
    this.root.destroy({ children: true });
  }
}
