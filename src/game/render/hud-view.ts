import { CanvasTextMetrics, Container, Graphics, Text, TextStyle } from 'pixi.js';
import {
  HUD,
  fireLayout,
  firePanelHeight,
  waveCounterText,
  type HudReadout,
  type HudState,
} from '../core/hud';
import { DEFAULT_HUD_LAYOUT, barsSlideY, weaponsSlideY, type HudLayout } from '../core/hud-layout';
import { WEAPONS_PANEL, barsContent, clipName, nameRoom } from '../core/hud-panels';
import type { World } from '../simulation/world';
import { glassCapsule, rainbowFill, type HudSkin } from './hud-skin';

/** The classic panel's flat translucent plate. */
const CLASSIC_PLATE = { color: 0xffffff, alpha: 0.2 };

const LABEL_STYLE = {
  fontFamily: 'Arial, sans-serif',
  fontSize: 10,
  letterSpacing: 1,
  fill: 0xffffff,
};

/**
 * The life/fire widgets remain in stage coordinates, independently of camera zoom; a `HudLayout`
 * places them in the view.
 */
export class HudView {
  root = new Container();
  private lifeBar = new Container();
  private fireBar = new Container();
  private lifeBarArt = new Graphics();
  private fireBarArt = new Graphics();
  private labels = new Map<string, Text>();
  /** The runs whose weapon panel has been revealed at least once. */
  private revealed = new WeakSet<HudState>();
  private measureStyle = new TextStyle(LABEL_STYLE);
  /** The last name shown and what it was clipped for, so text is not measured every frame. */
  private clipped = { key: '', text: '' };
  /** The colour the labels are set to (`setInk`). */
  private ink = LABEL_STYLE.fill;
  /** The new look's glass plates: own layers under the bars, drawn only when they change. */
  private lifePlate = new Graphics();
  private firePlate = new Graphics();
  private plateKeys = new Map<Graphics, string>();
  private skin: HudSkin | null = null;
  constructor() {
    this.lifeBar.addChild(this.lifeBarArt);
    this.fireBar.addChild(this.fireBarArt);
    this.lifeBar.alpha = HUD.life.alpha;
    this.lifeBar.label = 'life-bar';
    this.fireBar.label = 'fire-bar';
    this.root.addChild(this.lifeBar, this.fireBar);
    // Sorted under the bars in paint (`children` is re-sorted: look the bars up by label).
    this.lifePlate.zIndex = this.firePlate.zIndex = -1;
    this.lifePlate.visible = this.firePlate.visible = false;
    this.root.sortableChildren = true;
    this.root.addChild(this.lifePlate, this.firePlate);
  }
  /** Where the two panels are painted, in canvas pixels (null while a panel is hidden). For tests. */
  paintedPanels() {
    const of = (bar: Container, art: Graphics, plate: Graphics) => {
      if (!bar.visible || art.destroyed) return null;
      // In the new look the capsule is the panel; its layer is the outermost paint.
      const b = (this.skin ? plate : art).getBounds();
      return b.width > 0 && b.height > 0
        ? { x: b.x, y: b.y, width: b.width, height: b.height }
        : null;
    };
    return {
      bars: of(this.lifeBar, this.lifeBarArt, this.lifePlate),
      weapons: of(this.fireBar, this.fireBarArt, this.firePlate),
    };
  }
  /** `skin` is the new look's glass capsules; without it the classic panels are drawn. */
  update(world: World, layout: HudLayout = DEFAULT_HUD_LAYOUT, skin: HudSkin | null = null) {
    this.draw(
      world,
      world.hud.readout(world.player, world.secondaryCounter, world.growth, world.growthLength),
      layout,
      skin,
    );
  }
  /** A bar filled to `fraction`: a rainbow on a track in the new look, one flat colour in classic. */
  private bar(
    g: Graphics,
    skin: HudSkin | null,
    rect: { x: number; y: number; width: number; height: number },
    fraction: number,
    classic: number,
    classicAlpha: number,
  ) {
    if (!skin) {
      g.rect(rect.x, rect.y, rect.width * fraction, rect.height).fill({
        color: classic,
        alpha: classicAlpha,
      });
      return;
    }
    g.rect(rect.x, rect.y, rect.width, rect.height).fill({ color: skin.ink, alpha: 0.16 });
    if (fraction > 0)
      g.rect(rect.x, rect.y, rect.width * fraction, rect.height).fill(rainbowFill(fraction));
  }
  /** A new look plate is drawn once into its own layer and again only when `key` changes. */
  private paintPlate(g: Graphics, key: string, draw: (g: Graphics) => void) {
    if (this.plateKeys.get(g) === key) return;
    this.plateKeys.set(g, key);
    g.clear();
    draw(g);
  }
  /** A different skin (or none) invalidates every plate. */
  private syncSkin(skin: HudSkin | null) {
    if (skin === this.skin) return;
    this.skin = skin;
    this.plateKeys.clear();
    this.lifePlate.clear();
    this.firePlate.clear();
  }
  /** Text and bars take the skin's ink on the dark plates; the classic look is white. */
  private setInk(ink: number) {
    if (ink === this.ink) return;
    this.ink = ink;
    for (const label of this.labels.values()) label.style.fill = ink;
  }
  private placeLabel(
    parent: Container,
    key: string,
    text: string,
    x: number,
    y: number,
    right = false,
  ) {
    let label = this.labels.get(key);
    if (!label) {
      label = new Text({ text, style: { ...LABEL_STYLE, fill: this.ink } });
      this.labels.set(key, label);
      parent.addChild(label);
    }
    label.visible = true;
    label.text = text;
    label.anchor.x = right ? 1 : 0;
    label.position.set(x, y);
  }
  /** The tank's name, ending before the count (`nameRoom`). */
  private shownName(name: string, count: string, barsWidth: number) {
    const key = JSON.stringify([name, count, barsWidth]);
    if (key !== this.clipped.key) {
      const measure = (text: string) =>
        CanvasTextMetrics.measureText(text, this.measureStyle).width;
      this.clipped = { key, text: clipName(name, nameRoom(barsWidth, measure(count)), measure) };
    }
    return this.clipped.text;
  }
  private draw(world: World, readout: HudReadout, layout: HudLayout, skin: HudSkin | null) {
    const { rows, rate, secondaryFill } = readout;
    const ink = skin?.ink ?? 0xffffff;
    this.setInk(ink);
    // The classic panel is see-through as a whole; a glass capsule carries its own alpha.
    this.lifeBar.alpha = skin ? 1 : HUD.life.alpha;
    for (const label of this.labels.values()) label.visible = false;
    const state = world.hud;
    this.lifeBar.position.set(HUD.life.x + layout.offsets.bars.x, barsSlideY(layout, state.lifeY));
    this.fireBar.position.set(
      HUD.fire.x + layout.offsets.weapons.x,
      weaponsSlideY(layout, state.fireY, firePanelHeight(world.player)),
    );
    // 75 is `HudState`'s idle count; `HUD.fire.y - 100` is where its `fireY` starts.
    if (state.fireIdle < 75 || state.fireY > HUD.fire.y - 100) this.revealed.add(state);
    const l = this.lifeBarArt.clear(),
      f = this.fireBarArt.clear();
    // One panel, two bars: health (what damage removes) above growth (what bubbles fill).
    const fraction = (value: number, max: number) =>
      max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
    const { panel, health, healthFrame, growth, growthFrame, name, count } = barsContent(
      layout.barsWidth,
    );
    this.syncSkin(skin);
    this.lifePlate.visible = skin !== null && this.lifeBar.visible;
    this.lifePlate.position.copyFrom(this.lifeBar.position);
    if (skin) {
      this.paintPlate(this.lifePlate, `${layout.barsWidth}`, (g) =>
        glassCapsule(g, skin, panel.x, panel.y, panel.width, panel.height, panel.radius),
      );
    } else
      l.roundRect(panel.x, panel.y, panel.width, panel.height, panel.radius).fill(CLASSIC_PLATE);
    this.bar(l, skin, health, fraction(readout.life, readout.maxLife), 0xffffff, 0.7);
    l.rect(healthFrame.x, healthFrame.y, healthFrame.width, healthFrame.height).stroke({
      color: ink,
      alpha: 0.8,
      width: 0.75,
    });
    this.bar(l, skin, growth, fraction(readout.growth, readout.growthLength), 0xffe680, 0.9);
    l.rect(growthFrame.x, growthFrame.y, growthFrame.width, growthFrame.height).stroke({
      color: ink,
      alpha: 0.6,
      width: 0.75,
    });
    // In a closed wave arena the bubble count carries the wave counter in front of it.
    const arena = world.waveArenaReadout();
    const left = `${arena ? `${waveCounterText(arena)} - ` : ''}${readout.bubblesLeft} Bubbles left`;
    const shownName = this.shownName(readout.name, left, layout.barsWidth);
    this.placeLabel(this.lifeBar, 'name', shownName, name.x, name.y);
    this.placeLabel(this.lifeBar, 'life', left, count.x, count.y, true);
    this.fireBar.visible = (rows.length > 0 || rate > 0) && this.revealed.has(state);
    const fire = fireLayout(rows.length);
    const shown = Math.max(1, Math.min(9, rows.length));
    const { x, y: top, width, radius } = WEAPONS_PANEL;
    const secondary = rows.length > 0 && rate > 0;
    const primaryHeight = 24 + 15 * (shown - 1);
    const secondaryY = 42.45 + 15.4 * (rows.length - 1);
    this.firePlate.visible = skin !== null && this.fireBar.visible;
    this.firePlate.position.copyFrom(this.fireBar.position);
    if (skin) {
      this.paintPlate(this.firePlate, `${shown}|${secondary ? rows.length : -1}`, (g) => {
        glassCapsule(g, skin, x, top, width, primaryHeight, radius);
        if (secondary) glassCapsule(g, skin, x, secondaryY - 12, width, 24, radius);
      });
    } else f.roundRect(x, top, width, primaryHeight, radius).fill(CLASSIC_PLATE);
    for (let i = 0; i < shown; i++) {
      const y = i ? 28.1 + 15 * (i - 1) : 12.85;
      f.rect(22, y - 5.5, 67.45 * (rows[i]?.fill ?? secondaryFill), 11).fill({
        color: ink,
        alpha: 0.7,
      });
      f.rect(21.65, y - 5.85, 67.65, 11.7).stroke({ color: ink, alpha: 0.8, width: 0.75 });
      const label = fire.labels[i];
      const textInfo = HUD.texts[String(label.id) as keyof typeof HUD.texts];
      this.placeLabel(
        this.fireBar,
        `primary${i}`,
        rows[i]?.label ?? '2nd',
        label.x + textInfo.bounds.xMax / 20 - 2,
        label.y,
        true,
      );
    }
    if (rows.length && rate) {
      const y = secondaryY;
      if (!skin) f.roundRect(x, y - 12, width, 24, radius).fill(CLASSIC_PLATE);
      f.rect(22, y - 6.1, 67.45 * secondaryFill, 11).fill({ color: ink, alpha: 0.7 });
      f.rect(22, y - 6.1, 66.95, 11).stroke({ color: ink, alpha: 0.8, width: 0.75 });
      this.placeLabel(this.fireBar, 'secondary', '2nd', 18, y - 6.5, true);
    }
  }
  destroy() {
    this.root.destroy({ children: true });
  }
}
