import geometry from '../data/hud-geometry.json';
import type { GunState, Tank } from './types';
import { partById } from '../data/catalog';
import { WEAPONS } from '../data/weapons';

export const HUD = geometry;
/** Where the health and growth panel rests once it has slid in. */
export const LIFE_REST_Y = HUD.life.y + 0.2;
export function weaponRows(tank: Pick<Tank, 'guns'>) {
  const rows = new Map<number, { gun: GunState; count: number; label: string; fill: number }>();
  for (const gun of tank.guns) {
    if (Math.floor(gun.part.type / 1000) !== 2) continue;
    const old = rows.get(gun.part.type);
    if (old) old.count++;
    else rows.set(gun.part.type, { gun, count: 1, label: '', fill: 0 });
  }
  for (const row of rows.values()) {
    const part = partById(row.gun.part.type);
    // ("2× 3 Parallels": a name may start with a number of its own.)
    row.label = row.count === 1 ? (part?.name ?? '') : `${row.count}× ${part?.pluralName ?? ''}`;
    const rate = WEAPONS[row.gun.part.type]?.rate ?? 1;
    row.fill = Math.max(0, Math.min(1, (rate - row.gun.counter) / rate));
  }
  return [...rows.values()];
}
export const secondaryRate = (tank: Pick<Tank, 'guns'>) =>
  Math.max(
    0,
    ...tank.guns
      .filter((g) => Math.floor(g.part.type / 1000) === 3)
      .map((g) => WEAPONS[g.part.type]?.rate ?? 40),
  );
/** The heights `HudState` moves the weapon panel by; what is drawn is `hud-panels`' own. */
export const fireLayout = (count: number) => HUD.fire.layouts[Math.max(0, Math.min(8, count - 1))];
export function firePanelHeight(tank: Pick<Tank, 'guns'>) {
  const layout = fireLayout(weaponRows(tank).length);
  return secondaryRate(tank) ? layout.secondaryHeight : layout.height;
}

/**
 * What the bottom-left panel and the screen-reader text show: the health bar (`life` of
 * `maxLife`) and the growth bar (`growth` of `growthLength`); `bubblesLeft` is what the growth bar
 * still needs.
 */
export function hudReadout(tank: Tank, counter: number, growth: number, growthLength: number) {
  const rate = secondaryRate(tank);
  return {
    uid: tank.uid,
    life: tank.life,
    maxLife: tank.maxLife,
    growth,
    growthLength,
    bubblesLeft: Math.max(0, growthLength - growth),
    name: tank.design.name,
    rows: weaponRows(tank),
    rate,
    secondaryFill: rate ? Math.max(0, Math.min(1, (rate - counter) / rate)) : 0,
  };
}
export type HudReadout = ReturnType<typeof hudReadout>;

/** The wave arena's counter, shown with the bubble count and read out for screen readers. */
export const waveCounterText = (arena: { wave: number; waves: number }) =>
  `Wave ${arena.wave} of ${arena.waves}`;

/** Interface motion, measured in game frames, including crossings. */
export class HudState {
  lifeIdle = 75;
  fireIdle = 75;
  lifeY = HUD.life.y + 100;
  fireY = HUD.fire.y - 100;
  private last = '';
  private snapshot?: HudReadout;
  capture(tank: Tank, secondaryCounter: number, growth: number, growthLength: number) {
    this.snapshot = hudReadout(tank, secondaryCounter, growth, growthLength);
  }
  readout(tank: Tank, secondaryCounter: number, growth: number, growthLength: number) {
    return this.snapshot?.uid === tank.uid
      ? this.snapshot
      : hudReadout(tank, secondaryCounter, growth, growthLength);
  }
  revealFire() {
    this.fireIdle = 0;
  }
  /**
   * The health and growth bars share one panel, which slides in when any of the four numbers it
   * shows changes: health, its maximum, growth or its length (an edit can change only the maximum).
   */
  advance(
    bars: { life: number; maxLife: number; growth: number; growthLength: number },
    fireHeight: number,
  ) {
    this.lifeY = 0.8 * this.lifeY + 0.2 * (LIFE_REST_Y + (this.lifeIdle < 75 ? 0 : 100));
    this.fireY =
      0.8 * this.fireY + 0.2 * (HUD.fire.y - (this.fireIdle < 75 ? 0 : 100 + fireHeight));
    if (this.lifeIdle < 75) this.lifeIdle++;
    if (this.fireIdle < 75) this.fireIdle++;
    // A changed value reveals the following frame.
    const shown = `${bars.life}/${bars.maxLife}/${bars.growth}/${bars.growthLength}`;
    if (this.last !== shown) this.lifeIdle = 0;
    this.last = shown;
  }
}
