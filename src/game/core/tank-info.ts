import { CLASS_ARMOR, CLASS_SPEED, SIMULATION_BOX, VISIBLE_AREA } from './constants';
import type { TankDesign } from './types';
import { partById } from '../data/catalog';
import { HUD } from './hud';
import { displayPixel } from './display-values';

export const TANK_INFO = HUD.tankInfo;

/** Sort IDs, then abbreviate each category independently. */
export function infoWeapons(tank: TankDesign, category: 2 | 3 | 4 | 5 | 6) {
  const counts = new Map<number, number>();
  for (const part of tank.parts)
    if (Math.floor(part.type / 1000) === category)
      counts.set(part.type, (counts.get(part.type) ?? 0) + 1);
  return (
    [...counts]
      .sort(([a], [b]) => a - b)
      .map(([id, count]) => {
        const part = partById(id);
        if (!part) return String(id);
        if (counts.size > 2)
          return count === 1 ? `1 ${part.shortName.slice(0, -2)}` : `${count} ${part.shortName}`;
        return count === 1 ? part.name : `${count} ${part.pluralName}`;
      })
      .join(', ') || 'N/A'
  );
}

export function tankInfoFields(tank: TankDesign): Record<string, string> {
  const index = tank.classId - 1;
  return {
    txtClass_txt: String(tank.classId),
    txtSpeed_txt: String(CLASS_SPEED[index]),
    txtArmor_txt: `${Math.round(CLASS_ARMOR[index] * 100)}%`,
    txtPrimaryWeapons_txt: infoWeapons(tank, 2),
    txtSecondaryWeapons_txt: infoWeapons(tank, 3),
    txtPassiveWeapons_txt: infoWeapons(tank, 5),
  };
}

/** Authored 50fps-frame easing, with the sequential entrance gates. */
export class TankInfoMotion {
  positions = Object.fromEntries(TANK_INFO.pieces.map((p) => [p.name, { x: p.x, y: p.y }]));
  exiting = false;
  /**
   * `visible` is the size of the view the 550x450 panel is centred in; it may be changed while the
   * panel is up. Drawing state only: no rule reads it.
   */
  constructor(public visible: { readonly width: number; readonly height: number } = VISIBLE_AREA) {
    const p = this.positions,
      out = this.out;
    p.Title_mc.y = p.ClassHealth_mc.y = out.top;
    for (const name of [
      'PrimaryWeapons_mc',
      'SecondaryWeapons_mc',
      'PassiveWeapons_mc',
      'btnBack_mc',
    ])
      p[name].x = out.left;
    p.TankImage_mc.x = out.right;
  }
  /** How far the view reaches past the panel's layout on each side; negative in a smaller view. */
  private get margin() {
    return {
      x: (this.visible.width - SIMULATION_BOX.width) / 2,
      y: (this.visible.height - SIMULATION_BOX.height) / 2,
    };
  }
  /** Where the pieces wait off the view: the authored places, further out in a larger view. */
  private get out() {
    const out = TANK_INFO.out,
      x = Math.max(0, this.margin.x),
      y = Math.max(0, this.margin.y);
    return {
      left: out.ButtonLeftOut_mc.x - x,
      right: out.ButtonTankOut_mc.x + x,
      top: out.ButtonTopOut_mc.y - y,
    };
  }
  private approach(name: string, axis: 'x' | 'y', target?: number, rate: 0.1 | 0.07 = 0.1) {
    const pos = this.positions[name];
    pos[axis] = displayPixel(
      pos[axis] * (rate === 0.07 ? 0.93 : 0.9) +
        (target ?? TANK_INFO.pieces.find((p) => p.name === name)![axis]) * rate,
    );
  }
  advance() {
    const p = this.positions,
      out = this.out;
    if (this.exiting) {
      for (const name of ['Title_mc', 'ClassHealth_mc']) this.approach(name, 'y', out.top, 0.07);
      this.approach('TankImage_mc', 'x', out.right, 0.07);
      for (const name of [
        'PrimaryWeapons_mc',
        'SecondaryWeapons_mc',
        'PassiveWeapons_mc',
        'btnBack_mc',
      ])
        this.approach(name, 'x', out.left, 0.07);
      return;
    }
    this.approach('Title_mc', 'y');
    if (p.Title_mc.y > 10) this.approach('ClassHealth_mc', 'y');
    if (p.ClassHealth_mc.y > 10) this.approach('TankImage_mc', 'x');
    if (p.TankImage_mc.x < 500) this.approach('PrimaryWeapons_mc', 'x');
    if (p.PrimaryWeapons_mc.x > 30) this.approach('SecondaryWeapons_mc', 'x');
    if (p.SecondaryWeapons_mc.x > 30) this.approach('PassiveWeapons_mc', 'x');
    if (p.PassiveWeapons_mc.x > 30) this.approach('btnBack_mc', 'x');
  }
  get finished() {
    const { x, y } = this.margin;
    return (
      this.exiting &&
      TANK_INFO.pieces.every((piece) => {
        if (piece.name === 'TankImage_mc') return true; // Avatar returns to the world immediately.
        const p = this.positions[piece.name],
          b = piece.bounds;
        return (
          p.x + x + b.x + b.width <= 0 ||
          p.y + y + b.y + b.height <= 0 ||
          p.x + x + b.x >= this.visible.width ||
          p.y + y + b.y >= this.visible.height
        );
      })
    );
  }
}
