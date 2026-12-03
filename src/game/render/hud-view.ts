import { Container, Graphics, Text } from 'pixi.js';
import { HUD, fireLayout, type HudReadout } from '../core/hud';
import type { World } from '../simulation/world';

/** The life/fire widgets remain in stage coordinates, independently of camera zoom. */
export class HudView {
  root = new Container();
  private lifeBar = new Container();
  private fireBar = new Container();
  private lifeBarArt = new Graphics();
  private fireBarArt = new Graphics();
  private labels = new Map<string, Text>();
  constructor() {
    this.lifeBar.addChild(this.lifeBarArt);
    this.fireBar.addChild(this.fireBarArt);
    this.lifeBar.alpha = HUD.life.alpha;
    this.root.addChild(this.lifeBar, this.fireBar);
  }
  update(world: World) {
    this.draw(
      world,
      world.hud.readout(world.player, world.secondaryCounter, world.growth, world.growthLength),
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
      label = new Text({
        text,
        style: { fontFamily: 'Arial, sans-serif', fontSize: 10, letterSpacing: 1, fill: 0xffffff },
      });
      this.labels.set(key, label);
      parent.addChild(label);
    }
    label.visible = true;
    label.text = text;
    label.anchor.x = right ? 1 : 0;
    label.position.set(x, y);
  }
  private draw(world: World, readout: HudReadout) {
    const { rows, rate, secondaryFill } = readout;
    for (const label of this.labels.values()) label.visible = false;
    this.lifeBar.position.set(HUD.life.x, world.hud.lifeY);
    this.fireBar.position.set(HUD.fire.x, world.hud.fireY);
    const l = this.lifeBarArt.clear(),
      f = this.fireBarArt.clear();
    // One panel, two bars: health (what damage removes) above growth (what bubbles fill).
    const fraction = (value: number, max: number) =>
      max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
    l.roundRect(-17.7, 0, 524.2, 43, 7).fill({ color: 0xffffff, alpha: 0.2 });
    l.rect(-7.5, 20, 501.5 * fraction(readout.life, readout.maxLife), 10).fill({
      color: 0xffffff,
      alpha: 0.7,
    });
    l.rect(-7.85, 19.65, 502.2, 10.7).stroke({ color: 0xffffff, alpha: 0.8, width: 0.75 });
    l.rect(-7.5, 33, 501.5 * fraction(readout.growth, readout.growthLength), 5).fill({
      color: 0xffe680,
      alpha: 0.9,
    });
    l.rect(-7.85, 32.65, 502.2, 5.7).stroke({ color: 0xffffff, alpha: 0.6, width: 0.75 });
    this.placeLabel(this.lifeBar, 'name', readout.name, -5.5, 5.45);
    this.placeLabel(
      this.lifeBar,
      'life',
      `${readout.bubblesLeft} Bubbles left`,
      492.95,
      5.45,
      true,
    );
    this.fireBar.visible = rows.length > 0 || rate > 0;
    const layout = fireLayout(rows.length);
    const count = Math.max(1, Math.min(9, rows.length));
    f.roundRect(-26.05, 0.45, 122.45, 24 + 15 * (count - 1), 7).fill({
      color: 0xffffff,
      alpha: 0.2,
    });
    for (let i = 0; i < count; i++) {
      const y = i ? 28.1 + 15 * (i - 1) : 12.85;
      f.rect(22, y - 5.5, 67.45 * (rows[i]?.fill ?? secondaryFill), 11).fill({
        color: 0xffffff,
        alpha: 0.7,
      });
      f.rect(21.65, y - 5.85, 67.65, 11.7).stroke({ color: 0xffffff, alpha: 0.8, width: 0.75 });
      const label = layout.labels[i];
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
      f.roundRect(-26.05, y - 12, 122.45, 24, 7).fill({ color: 0xffffff, alpha: 0.2 });
      f.rect(22, y - 6.1, 67.45 * secondaryFill, 11).fill({ color: 0xffffff, alpha: 0.7 });
      f.rect(22, y - 6.1, 66.95, 11).stroke({ color: 0xffffff, alpha: 0.8, width: 0.75 });
      this.placeLabel(this.fireBar, 'secondary', '2nd', 18, y - 6.5, true);
    }
  }
  destroy() {
    this.root.destroy({ children: true });
  }
}
