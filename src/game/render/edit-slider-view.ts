import { Container, Text } from 'pixi.js';
import type { EditSliderState } from '../core/edit-slider';
import { DEFAULT_HUD_LAYOUT, editButtonRect, type HudLayout } from '../core/hud-layout';
import { hudSizes, hudUnit } from '../core/hud-panels';
import { HUD_GLASS, HudGlass } from './hud-glass';
import { HUD_INK, HUD_SUN } from './hud-skin';

/** The edit button under the map. */
export class EditSliderView {
  root = new Container();
  private glass = new HudGlass(5.2);
  private text = new Text({
    text: '',
    style: { fontFamily: 'Arial, sans-serif', fontWeight: 'bold', fontSize: 12, fill: HUD_INK },
  });
  constructor() {
    this.text.anchor.set(0.5);
    this.root.addChild(this.glass.root, this.text);
  }
  /** `resolution`: canvas pixels to a stage pixel. */
  update(state: EditSliderState, layout: HudLayout = DEFAULT_HUD_LAYOUT, resolution = 1) {
    const rect = editButtonRect(layout, state),
      hovered = state.hovered && state.enabled,
      size = hudSizes(layout.kind).weapons.text;
    this.root.visible = rect.x + rect.width > 0;
    this.root.position.set(rect.x, rect.y);
    this.glass.update(
      { ...rect, x: 0, y: 0 },
      HUD_GLASS.button,
      rect.height / 2,
      hudUnit(layout.kind),
      resolution,
      hovered ? 1 : 0,
    );
    // Beside a hidden map there is only room for a letter.
    this.text.text = state.mapMode === 3 ? 'E' : 'Edit your tank';
    if (this.text.style.fontSize !== size) this.text.style.fontSize = size;
    this.text.tint = hovered ? HUD_SUN : 0xffffff;
    this.text.position.set(rect.width / 2, rect.height / 2);
  }
  destroy() {
    this.glass.destroy();
    this.root.destroy({ children: true });
  }
}
