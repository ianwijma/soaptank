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
  constructor() {
    this.lifeBar.addChild(this.lifeBarArt);
    this.fireBar.addChild(this.fireBarArt);
    this.lifeBar.alpha = HUD.life.alpha;
    this.root.addChild(this.lifeBar, this.fireBar);
  }
  /** Where the two panels are painted, in canvas pixels (null while a panel is hidden). For tests. */
  paintedPanels() {
    const of = (bar: Container, art: Graphics) => {
      if (!bar.visible || art.destroyed) return null;
      const b = art.getBounds();
      return b.width > 0 && b.height > 0
        ? { x: b.x, y: b.y, width: b.width, height: b.height }
        : null;
    };
    return { bars: of(this.lifeBar, this.lifeBarArt), weapons: of(this.fireBar, this.fireBarArt) };
  }
  update(world: World, layout: HudLayout = DEFAULT_HUD_LAYOUT) {
    this.draw(
      world,
      world.hud.readout(world.player, world.secondaryCounter, world.growth, world.growthLength),
      layout,
    );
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
      label = new Text({ text, style: { ...LABEL_STYLE } });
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
  private draw(world: World, readout: HudReadout, layout: HudLayout) {
    const { rows, rate, secondaryFill } = readout;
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
    l.roundRect(panel.x, panel.y, panel.width, panel.height, panel.radius).fill({
      color: 0xffffff,
      alpha: 0.2,
    });
    l.rect(
      health.x,
      health.y,
      health.width * fraction(readout.life, readout.maxLife),
      health.height,
    ).fill({ color: 0xffffff, alpha: 0.7 });
    l.rect(healthFrame.x, healthFrame.y, healthFrame.width, healthFrame.height).stroke({
      color: 0xffffff,
      alpha: 0.8,
      width: 0.75,
    });
    l.rect(
      growth.x,
      growth.y,
      growth.width * fraction(readout.growth, readout.growthLength),
      growth.height,
    ).fill({ color: 0xffe680, alpha: 0.9 });
    l.rect(growthFrame.x, growthFrame.y, growthFrame.width, growthFrame.height).stroke({
      color: 0xffffff,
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
    f.roundRect(x, top, width, 24 + 15 * (shown - 1), radius).fill({
      color: 0xffffff,
      alpha: 0.2,
    });
    for (let i = 0; i < shown; i++) {
      const y = i ? 28.1 + 15 * (i - 1) : 12.85;
      f.rect(22, y - 5.5, 67.45 * (rows[i]?.fill ?? secondaryFill), 11).fill({
        color: 0xffffff,
        alpha: 0.7,
      });
      f.rect(21.65, y - 5.85, 67.65, 11.7).stroke({ color: 0xffffff, alpha: 0.8, width: 0.75 });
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
      const y = 42.45 + 15.4 * (rows.length - 1);
      f.roundRect(x, y - 12, width, 24, radius).fill({ color: 0xffffff, alpha: 0.2 });
      f.rect(22, y - 6.1, 67.45 * secondaryFill, 11).fill({ color: 0xffffff, alpha: 0.7 });
      f.rect(22, y - 6.1, 66.95, 11).stroke({ color: 0xffffff, alpha: 0.8, width: 0.75 });
      this.placeLabel(this.fireBar, 'secondary', '2nd', 18, y - 6.5, true);
    }
  }
  destroy() {
    this.root.destroy({ children: true });
  }
}
