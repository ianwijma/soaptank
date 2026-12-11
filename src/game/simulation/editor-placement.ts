import type { TankPart, Vec } from '../core/types';
import { displayPixel } from '../core/display-values';
import { MAX_RING } from '../core/constants';
import { canPlacePart } from './designer';
import { removeParts } from './editor-selection';
import {
  type MirrorMode,
  mirrorMode,
  modeAxes,
  placementGroup,
  roundPosition,
} from './editor-mirror';

/** Pixels from a mirror line within which a new part lands on the line. */
export const MIRROR_SNAP = 3;

/**
 * Every new object is snapped, even with the mirror off: to the centre line y = 0, as before.
 * With a mirror on, each active mirror line snaps. `mirror` is the old flag (true is
 * top-bottom) or a mode. The result is the part and its copies, linked as one cycle; a part on
 * a mirror line gets no copy across it. Old calls (a flag) round to twentieths; a mode rounds to
 * hundredths, the editor's count.
 */
export function placementParts(
  type: number,
  radius: number,
  point: Vec,
  mirror: MirrorMode | boolean,
  key: string,
): TankPart[] {
  const mode = mirrorMode(mirror),
    round = typeof mirror === 'boolean' ? displayPixel : roundPosition;
  const axes: readonly ('x' | 'y')[] = mode === 'off' ? ['y'] : modeAxes(mode);
  const snap = (axis: 'x' | 'y') =>
    axes.includes(axis) && Math.abs(point[axis]) <= MIRROR_SNAP ? 0 : round(point[axis]);
  const part: TankPart = {
    key,
    type,
    radius,
    x: snap('x'),
    y: snap('y'),
    rotation: 0,
    scale: 1,
    twin: '',
  };
  let copies = 0;
  return placementGroup(
    part,
    mode,
    (base) => `${base}-twin${++copies > 1 ? `-${copies}` : ''}`,
    round,
  );
}
/** Each new member is checked separately, breaking a rejected twin's link. */
export function acceptedPlacement(parts: TankPart[], currentClass: number, maxClass: number) {
  return removeParts(
    parts,
    parts.filter((p) => !validPlacement(p, currentClass, maxClass)).map((p) => p.key),
  );
}
export function validPlacement(part: TankPart, currentClass: number, maxClass: number) {
  return (
    Math.abs(part.x) <= MAX_RING &&
    Math.abs(part.y) <= MAX_RING &&
    canPlacePart(part, currentClass, maxClass)
  );
}
