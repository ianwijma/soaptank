// What the special-shots picture shows and how it is laid out; shared by the Pixi page
// (`special_shots_lab.ts`) and the capture script (`capture_special_shots.ts`). No DOM here.
import type { ProjectileKind, Status } from '../../../src/game/core/types';

export const COLS = 6;
export const CELL_W = 84;
export const CELL_H = 66;

export interface Item {
  name: string;
  kind: ProjectileKind;
  enemy?: boolean;
  status?: Status;
}

/** Row by row: the 14 special kinds, then a rocket and the three banded slugs. */
export const ITEMS: Item[] = [
  { name: 'mine', kind: 'mine' },
  { name: 'seekerMine', kind: 'seekerMine' },
  { name: 'sapper', kind: 'sapper' },
  { name: 'grow', kind: 'grow' },
  { name: 'push', kind: 'push' },
  { name: 'buster', kind: 'buster' },
  { name: 'beam', kind: 'beam' },
  { name: 'healBeam', kind: 'healBeam' },
  { name: 'whip', kind: 'whip' },
  { name: 'turret', kind: 'turret' },
  { name: 'builder', kind: 'builder' },
  { name: 'flak', kind: 'flak' },
  { name: 'apocalypse', kind: 'apocalypse' },
  { name: 'singularity', kind: 'singularity' },
  { name: 'rocket', kind: 'rocket' },
  { name: 'sticky', kind: 'shell', status: 'sticky' },
  { name: 'ink (enemy)', kind: 'shell', status: 'ink', enemy: true },
  { name: 'jam', kind: 'shell', status: 'jam' },
];

export const ROWS = Math.ceil(ITEMS.length / COLS);
