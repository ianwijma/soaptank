import type { ArtMatrix } from './art/art-types';
import { MAIN_MENU } from './main-menu';
import type { Vec } from './types';

export type MenuTarget = { name: string };

export function sameMenuTarget(a?: MenuTarget, b?: MenuTarget) {
  return a?.name === b?.name;
}

export function menuLocal(point: Vec, matrix: ArtMatrix): Vec | undefined {
  const det = matrix.a * matrix.d - matrix.b * matrix.c;
  if (!Number.isFinite(det) || det === 0) return;
  const x = point.x - matrix.tx / 20,
    y = point.y - matrix.ty / 20;
  return { x: (matrix.d * x - matrix.c * y) / det, y: (-matrix.b * x + matrix.a * y) / det };
}

/** The controls of a menu that has a run to continue: New game stands beside Continue. */
export const SAVED_MENU_CONTROLS = [...MAIN_MENU.controls, MAIN_MENU.newGame];

/** Procedural UI input follows its painted ellipses. */
export function menuTarget(
  point: Vec,
  controls: typeof SAVED_MENU_CONTROLS = MAIN_MENU.controls,
): MenuTarget | undefined {
  for (const p of [...controls].reverse()) {
    const local = menuLocal(point, p.matrix)!,
      b = p.bounds;
    const x = (local.x - b.x - b.width / 2) / (b.width / 2),
      y = (local.y - b.y - b.height / 2) / (b.height / 2);
    if (x * x + y * y <= 1) return { name: p.name };
  }
}
