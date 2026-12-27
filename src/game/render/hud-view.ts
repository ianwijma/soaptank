import { CanvasTextMetrics, Container, Graphics, Text, TextStyle, type FillInput } from 'pixi.js';
import { HUD, firePanelHeight, waveCounterText, type HudState } from '../core/hud';
import {
  DEFAULT_HUD_LAYOUT,
  barsSlideY,
  weaponsSlideY,
  type HudLayout,
  type HudLayoutKind,
  type Rect,
} from '../core/hud-layout';
import {
  MOST_WEAPON_ROWS,
  clipName,
  fittingText,
  hudSizes,
  hudUnit,
  nameRoom,
  weaponsHeight,
} from '../core/hud-panels';
import type { World } from '../simulation/world';
import { HUD_GLASS, HudGlass } from './hud-glass';
import { GROWTH_FILL, HEALTH_FILL, HUD_INK, HUD_SOFT, HUD_SUN, HUD_TRACK } from './hud-skin';

const LABEL_STYLE = { fontFamily: 'Arial, sans-serif', fontWeight: 'bold' as const };

/** A bar filled to `fraction`, with round ends. */
function bar(g: Graphics, { x, y, width, height }: Rect, fraction: number, fill: FillInput) {
  const r = height / 2,
    full = Math.max(0, Math.min(1, fraction));
  g.roundRect(x, y, width, height, r).fill(HUD_TRACK);
  // Never narrower than its two round ends.
  if (full > 0) g.roundRect(x, y, Math.max(height, width * full), height, r).fill(fill);
}

/** One panel: its glass, and the bars and words on it. */
class Panel {
  readonly glass: HudGlass;
  readonly bar = new Container();
  readonly art = new Graphics();
  private readonly labels = new Map<string, Text>();
  rect: Rect = { x: 0, y: 0, width: 0, height: 0 };
  constructor(name: string, seed: number, root: Container) {
    this.glass = new HudGlass(seed);
    this.bar.label = name;
    this.bar.addChild(this.art);
    // Sorted under the bars in paint (`children` is re-sorted: look the bars up by label).
    this.glass.root.zIndex = -1;
    root.addChild(this.bar, this.glass.root);
  }
  begin(rect: Rect, kind: HudLayoutKind, resolution: number, visible: boolean) {
    this.rect = rect;
    this.bar.visible = this.glass.root.visible = visible;
    this.bar.position.set(rect.x, rect.y);
    this.glass.update(rect, HUD_GLASS.panel, hudSizes(kind).corner, hudUnit(kind), resolution);
    this.art.clear();
    for (const label of this.labels.values()) label.visible = false;
  }
  /** `y` is the middle of the line. */
  write(
    key: string,
    text: string,
    size: number,
    x: number,
    y: number,
    { right = false, ink = HUD_INK } = {},
  ) {
    let label = this.labels.get(key);
    if (!label) {
      label = new Text({ text, style: { ...LABEL_STYLE, fontSize: size, fill: ink } });
      this.labels.set(key, label);
      this.bar.addChild(label);
    }
    label.visible = true;
    label.text = text;
    if (label.style.fontSize !== size) label.style.fontSize = size;
    label.anchor.set(right ? 1 : 0, 0.5);
    label.position.set(x, y);
  }
}

/**
 * The bars of the tank and the panel of its weapons, in the view's own pixels, independently of camera
 * zoom; a `HudLayout` places them.
 */
export class HudView {
  root = new Container();
  private life: Panel;
  private fire: Panel;
  /** The runs whose weapon panel has been revealed at least once. */
  private revealed = new WeakSet<HudState>();
  private measureStyle = new TextStyle(LABEL_STYLE);
  /** What the names were last clipped for, so text is not measured every frame. */
  private clipped = new Map<string, { key: string; text: string; size: number }>();
  constructor() {
    this.root.sortableChildren = true;
    this.life = new Panel('life-bar', 1.3, this.root);
    this.fire = new Panel('fire-bar', 4.1, this.root);
  }
  /** Where the two panels are painted, in canvas pixels (null while a panel is hidden). For tests. */
  paintedPanels() {
    const of = ({ bar, rect }: Panel) => {
      if (!bar.visible || bar.destroyed) return null;
      const { x, y } = bar.getGlobalPosition();
      return { x, y, width: rect.width, height: rect.height };
    };
    return { bars: of(this.life), weapons: of(this.fire) };
  }
  private measure(text: string, size: number) {
    this.measureStyle.fontSize = size;
    return CanvasTextMetrics.measureText(text, this.measureStyle).width;
  }
  /**
   * A name that fits in `room`: a little smaller when it `shrinks` (`fittingText`), and what is still too
   * long is cut short (`clipName`). Worked out again only when something changed.
   */
  private shown(
    slot: string,
    name: string,
    textSize: number,
    room: () => number,
    { asked = '', shrinks = false } = {},
  ) {
    const key = JSON.stringify([name, textSize, asked]);
    let kept = this.clipped.get(slot);
    if (kept?.key !== key) {
      const width = room(),
        size = shrinks ? fittingText(textSize, this.measure(name, textSize), width) : textSize,
        // (Half a percent: a size just made to fit is not cut for a rounding.)
        text = clipName(name, width * 1.005, (part) => this.measure(part, size));
      kept = { key, text, size };
      this.clipped.set(slot, kept);
    }
    return kept;
  }
  /** `resolution`: canvas pixels to a stage pixel. */
  update(world: World, layout: HudLayout = DEFAULT_HUD_LAYOUT, resolution = 1) {
    this.drawBars(world, layout, resolution);
    this.drawWeapons(world, layout, resolution);
  }
  private readout(world: World) {
    return world.hud.readout(
      world.player,
      world.secondaryCounter,
      world.growth,
      world.growthLength,
    );
  }
  /** Health (what damage removes) above growth (what bubbles fill). */
  private drawBars(world: World, layout: HudLayout, resolution: number) {
    const { kind, rects } = layout,
      { bars } = hudSizes(kind),
      { width } = rects.bars,
      readout = this.readout(world),
      fraction = (value: number, max: number) => (max > 0 ? value / max : 0),
      inner = { x: bars.side, width: width - 2 * bars.side };
    this.life.begin(
      { ...rects.bars, y: barsSlideY(layout, world.hud.lifeY) },
      kind,
      resolution,
      true,
    );
    bar(
      this.life.art,
      { ...inner, ...bars.health },
      fraction(readout.life, readout.maxLife),
      HEALTH_FILL,
    );
    bar(
      this.life.art,
      { ...inner, ...bars.growth },
      fraction(readout.growth, readout.growthLength),
      GROWTH_FILL,
    );
    // In a closed wave arena the bubble count carries the wave counter in front of it.
    const arena = world.waveArenaReadout(),
      left = `${arena ? `${waveCounterText(arena)} - ` : ''}${readout.bubblesLeft} Bubbles left`,
      name = this.shown(
        'name',
        readout.name,
        bars.text,
        () => nameRoom(kind, width, this.measure(left, bars.text)),
        { asked: `${left} ${width}` },
      ).text;
    this.life.write('name', name, bars.text, bars.side, bars.name);
    this.life.write('life', left, bars.text, width - bars.side, bars.name, {
      right: true,
      ink: HUD_SOFT,
    });
  }
  /** A row for each kind of weapon, and one for all secondary weapons: how far each is loaded. */
  private drawWeapons(world: World, layout: HudLayout, resolution: number) {
    const { kind, rects } = layout,
      { weapons } = hudSizes(kind),
      state = world.hud,
      { rows, rate, secondaryFill } = this.readout(world),
      shown = rows.slice(0, MOST_WEAPON_ROWS).map(({ label, fill }) => ({ label, fill }));
    if (rate > 0) shown.push({ label: 'Secondary', fill: secondaryFill });
    // 75 is `HudState`'s idle count; `HUD.fire.y - 100` is where its `fireY` starts.
    if (state.fireIdle < 75 || state.fireY > HUD.fire.y - 100) this.revealed.add(state);
    const height = weaponsHeight(kind, shown.length),
      y = weaponsSlideY(layout, state.fireY, firePanelHeight(world.player), height);
    this.fire.begin(
      { ...rects.weapons, y, height },
      kind,
      resolution,
      shown.length > 0 && this.revealed.has(state),
    );
    const width = weapons.width - 2 * weapons.side,
      pitch = weapons.line + weapons.space + weapons.bar + weapons.between;
    for (const [i, { label, fill }] of shown.entries()) {
      const top = weapons.top + i * pitch,
        { text, size } = this.shown(`weapon${i}`, label, weapons.text, () => width, {
          shrinks: true,
        });
      this.fire.write(`weapon${i}`, text, size, weapons.side, top + weapons.line / 2);
      bar(
        this.fire.art,
        {
          x: weapons.side,
          y: top + weapons.line + weapons.space,
          width,
          height: weapons.bar,
        },
        fill,
        HUD_SUN,
      );
    }
  }
  destroy() {
    this.life.glass.destroy();
    this.fire.glass.destroy();
    this.root.destroy({ children: true });
  }
}
