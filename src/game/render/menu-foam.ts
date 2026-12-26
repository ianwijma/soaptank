import type { LooseBubbles } from './loose-bubbles';

/**
 * The foam of the home menu (decision 293): one lump of bubbles. Bubbles that press together share a
 * flat wall, as real foam does: each is a circle cut by the walls it shares, so growing or popping
 * one moves the walls of its neighbours. This moves them; `photoreal/menu-foam-view.ts` draws them.
 * All lengths are CSS pixels of the window, from the lump's own middle.
 */
export interface FoamSeat {
  id: string;
  /** Middle and radius at rest, before the lump is scaled. */
  x: number;
  y: number;
  r: number;
  /** A button lies on it; without one it is only there to pop. */
  button?: boolean;
  /** The main action: a warm rim. */
  warm?: boolean;
}
export interface FoamCell {
  seat: FoamSeat;
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  vr: number;
  /** Seconds until it grows back; 0 while it is there. */
  gone: number;
  /** Its own place in the slow sway. */
  beat: number;
  /** 0 to 1 while the pointer or the keyboard is on it. */
  lit: number;
}
/** What the pointer or the keyboard does to a button now. */
export type FoamTouch = 'lit' | 'pressed' | undefined;

/** The most bubbles a lump can have (the size of the shader's list). */
export const FOAM_MOST = 24;
const STEPS = 48;
const COS = Float32Array.from({ length: STEPS }, (_, i) => Math.cos((i / STEPS) * Math.PI * 2));
const SIN = Float32Array.from({ length: STEPS }, (_, i) => Math.sin((i / STEPS) * Math.PI * 2));
/** Below this (pixels, or a share of `lit`) a bubble counts as standing still. */
const STILL = 0.02;

export class Foam {
  cells: FoamCell[] = [];
  scale = 1;

  /** `sways`: it is never quite still; without it, it only moves when it is touched. */
  constructor(
    seats: readonly FoamSeat[],
    private readonly sways = true,
  ) {
    this.seat(seats);
  }
  /** Other seats: a bubble whose seat stays keeps its place, a new one grows. */
  seat(seats: readonly FoamSeat[]) {
    if (seats.length > FOAM_MOST) throw new Error(`foam: at most ${FOAM_MOST} bubbles`);
    this.cells = seats.map((seat, i) => {
      const known = this.cells.find((cell) => cell.seat.id === seat.id);
      if (known) return Object.assign(known, { seat });
      const at = { x: seat.x * this.scale, y: seat.y * this.scale, r: 0 };
      return { seat, ...at, vx: 0, vy: 0, vr: 0, gone: 0, beat: i * 1.7, lit: 0 };
    });
  }
  /** Puts every bubble at rest at once. */
  settle() {
    for (const cell of this.cells) {
      const { x, y, r } = cell.seat,
        k = this.scale;
      Object.assign(cell, { x: x * k, y: y * k, r: r * k, vx: 0, vy: 0, vr: 0, gone: 0 });
    }
  }
  /** Takes every bubble away; they come back one after the other when `grow` is called. */
  clear() {
    this.settle();
    for (const cell of this.cells) Object.assign(cell, { r: 0, gone: Infinity });
  }
  grow() {
    for (const [i, cell] of this.cells.entries()) if (cell.gone > 0) cell.gone = 0.05 + i * 0.03;
  }
  /**
   * `seconds` since the last step, `now` in seconds. `pointer` pulls at what is near it (null: none).
   * `calm`: no sway and no pull. Answers whether anything moved.
   */
  step(
    seconds: number,
    now: number,
    pointer: { x: number; y: number } | null,
    calm: boolean,
    touch: (id: string) => FoamTouch,
  ): boolean {
    const s = Math.min(Math.max(seconds, 0), 0.033);
    let moved = false;
    for (const cell of this.cells) {
      const { seat } = cell,
        sway = calm || !this.sways ? 0 : 3,
        before = [cell.x, cell.y, cell.r, cell.lit];
      let gx = seat.x * this.scale + Math.sin(now * 0.9 + cell.beat) * sway,
        gy = seat.y * this.scale + Math.cos(now * 1.1 + cell.beat * 1.4) * sway,
        gr = seat.r * this.scale;
      if (pointer && !calm) {
        const dx = pointer.x - gx,
          dy = pointer.y - gy;
        if (Math.hypot(dx, dy) < gr * 1.5) {
          gx += dx * 0.05;
          gy += dy * 0.05;
        }
      }
      const touched = seat.button ? touch(seat.id) : undefined;
      if (touched === 'pressed') gr *= 0.94;
      else if (touched === 'lit') gr *= 1.06;
      cell.lit += ((touched ? 1 : 0) - cell.lit) * (1 - Math.exp(-12 * s));
      if (cell.gone > 0) {
        cell.gone = Math.max(0, cell.gone - Math.max(seconds, 0));
        gr = 0;
        moved ||= Number.isFinite(cell.gone);
      }
      cell.vx = (cell.vx + (gx - cell.x) * 150 * s) * Math.exp(-9 * s);
      cell.vy = (cell.vy + (gy - cell.y) * 150 * s) * Math.exp(-9 * s);
      cell.vr = (cell.vr + (gr - cell.r) * 190 * s) * Math.exp(-16 * s);
      cell.x += cell.vx * s;
      cell.y += cell.vy * s;
      cell.r = Math.max(0, cell.r + cell.vr * s);
      const after = [cell.x, cell.y, cell.r, cell.lit];
      moved ||= after.some((value, i) => Math.abs(value - before[i]!) > STILL);
    }
    return moved;
  }
  /** Bursts one for `back` seconds; its neighbours fall into the hole. */
  pop(cell: FoamCell, back: number) {
    for (const other of this.cells) {
      const dx = cell.x - other.x,
        dy = cell.y - other.y,
        d = Math.hypot(dx, dy) || 1;
      if (other === cell || d > (cell.r + other.r) * 1.15) continue;
      other.vx += (dx / d) * cell.r * 3.4;
      other.vy += (dy / d) * cell.r * 3.4;
    }
    Object.assign(cell, { r: 0, vr: 0, gone: back });
  }
  /** The bubble that owns this place: the one it lies deepest in. */
  at(x: number, y: number): FoamCell | undefined {
    let best: FoamCell | undefined,
      least = 0;
    for (const cell of this.cells) {
      const power = (cell.x - x) ** 2 + (cell.y - y) ** 2 - cell.r ** 2;
      if (cell.r > 4 && power < least) {
        least = power;
        best = cell;
      }
    }
    return best;
  }
  /** The middle of what the walls leave of a bubble: where its words belong. */
  middle(cell: FoamCell) {
    const walls = this.cells.flatMap((other) => {
      const dx = other.x - cell.x,
        dy = other.y - cell.y,
        d = Math.hypot(dx, dy) || 1;
      if (other === cell || other.r < 1 || d >= cell.r + other.r) return [];
      return [[dx / d, dy / d, (d * d + cell.r ** 2 - other.r ** 2) / (2 * d)] as const];
    });
    let x = 0,
      y = 0;
    for (let i = 0; i < STEPS; i++) {
      let reach = cell.r;
      for (const [wx, wy, wall] of walls) {
        const along = COS[i]! * wx + SIN[i]! * wy;
        if (along > 0.01) reach = Math.min(reach, Math.max(wall, 0) / along);
      }
      x += (COS[i]! * reach) / STEPS;
      y += (SIN[i]! * reach) / STEPS;
    }
    return { x: cell.x + x, y: cell.y + y };
  }
}

const round = (turn: number, reach: number, r: number) => ({
  x: Math.cos((turn * Math.PI) / 180) * reach,
  y: Math.sin((turn * Math.PI) / 180) * reach,
  r,
});
/** Where each button lies round Play: degrees, distance, radius. */
const BUTTONS = {
  play_btn: [0, 0, 132],
  partsPacks_btn: [180, 192, 86],
  enemyCreator_btn: [135, 188, 80],
  sources_btn: [90, 190, 80],
  arena_btn: [45, 188, 80],
  workshop_btn: [0, 192, 86],
  settings_btn: [-45, 170, 62],
} as const;
/** Beside Continue, across from Settings; the small foam there makes room. */
const NEW_GAME = [-135, 170, 62] as const;
/** Small foam that fills the gaps, only there to pop. The first four lie where New game comes. */
const SUDS = [
  [-152, 158, 42],
  [-124, 156, 34],
  [-141, 199, 22],
  [-110, 176, 14],
  [-101, 152, 26],
  [-81, 148, 18],
  [-27, 246, 21],
  [203, 224, 22],
  [158, 252, 24],
  [112, 250, 22],
  [68, 252, 26],
  [22, 250, 22],
] as const;
const SUDS_FOR_NEW_GAME = 4;

/** The seats of the home menu; with `newGame` a bubble for New game stands among them. */
export function homeSeats(newGame: boolean): FoamSeat[] {
  const buttons = Object.entries(BUTTONS).map(([id, [turn, reach, r]]): FoamSeat => ({
    id,
    ...round(turn, reach, r),
    button: true,
    warm: id === 'play_btn',
  }));
  if (newGame) buttons.push({ id: 'newGame_btn', ...round(...NEW_GAME), button: true });
  const suds = SUDS.map(([turn, reach, r], i) => ({ id: `suds-${i}`, ...round(turn, reach, r) }));
  return [...buttons, ...suds.slice(newGame ? SUDS_FOR_NEW_GAME : 0)];
}

/** The lump at rest. */
function resting(seats: readonly FoamSeat[], scale: number) {
  const foam = new Foam(seats);
  foam.scale = scale;
  foam.settle();
  return foam;
}
/** Where the middle of every bubble lies while the lump is at rest, by seat. */
export function restingPlaces(seats: readonly FoamSeat[], scale: number) {
  const foam = resting(seats, scale);
  return new Map(foam.cells.map((cell) => [cell.seat.id, foam.middle(cell)]));
}
/** Whose place this is while the lump is at rest. */
export const restingAt = (seats: readonly FoamSeat[], scale: number, x: number, y: number) =>
  resting(seats, scale).at(x, y)?.seat;

/** Where the name and the lump lie in a window, CSS pixels. */
export function homeLayout(width: number, height: number) {
  const scale = Math.min(1.6, Math.max(0.45, Math.min((width - 22) / 560, height / 710))),
    tall = height > width;
  return {
    scale,
    x: width / 2,
    y: height / 2 + height * 0.097 - 58 * scale,
    title: {
      width: tall ? width * 0.88 : Math.min(720, width * 0.46, height * 0.78),
      y: height / 2 - height * (tall ? 0.33 : 0.36),
    },
  };
}

/** The foam that is on the screen, for who draws it (`MenuReef`): one at a time. */
export interface ShownFoam {
  foam: Foam;
  /** The lump's middle in the window, CSS pixels. */
  x: number;
  y: number;
  /** How much of it shows, 0 to 1. */
  alpha: number;
  /** What drifts and bursts round it. */
  loose: LooseBubbles;
  /** Another screen is on already: home is only seen going (`homeAway`). */
  left: boolean;
}
export const foamLayer: {
  shown: ShownFoam | null;
  /** Counts what changed about it, so that a picture that stands still is drawn only then. */
  version: number;
  /** It is drawn as foam; if not, the buttons bring a plain bubble of their own. */
  painted: boolean;
  /** The reef under it stands still (a slow device, say): the foam then does not sway either. */
  still: boolean;
} = { shown: null, version: 0, painted: false, still: false };
