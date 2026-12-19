// What the shot-glow picture shows (decision 226); shared by the Pixi page (`shot_glow_lab.ts`) and
// the capture script (`capture_shot_glow.ts`). No DOM here.
import type { ProjectileKind, Status } from '../../../src/game/core/types';

export const COLS = 4;
export const ROWS = 1;
export const CELL_W = 84;
export const CELL_H = 50;

export interface Item {
  name: string;
  kind: ProjectileKind;
  enemy?: boolean;
  status?: Status;
  /** The art symbol the real shot carries (`projectile-art.json`); it sizes the New-look shot. */
  symbol: number;
}

// Real fields: Machine Gun 2003 (symbol 1721), Rocket Launcher 3015 (2176), Sticky Gun 4011 (1793).
export const ITEMS: Item[] = [
  { name: 'blue slug', kind: 'shell', symbol: 1721 },
  { name: 'pink slug', kind: 'shell', enemy: true, symbol: 1721 },
  { name: 'torpedo', kind: 'rocket', symbol: 2176 },
  { name: 'banded slug', kind: 'shell', status: 'sticky', symbol: 1793 },
];
