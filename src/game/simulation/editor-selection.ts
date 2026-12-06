import type { TankPart, Vec } from '../core/types';
import { displayRotation } from '../core/display-values';
import { type MirrorMode, groupKeys, mirrorMode, removeFromGroups } from './editor-mirror';

/** Transient creator state, never serialized into a tank code. */
export interface PartSelection {
  keys: string[];
  ghosts: string[];
}
export const emptySelection = (): PartSelection => ({ keys: [], ghosts: [] });

// Selecting a mirrored part also selects the rest of its group (its twin, or the
// whole cycle), moves those to the end of the selection, and fades them to 25%.
// `symmetric` is the old flag or a mirror mode; the mode `off` selects the part alone.
export function addSelection(
  parts: TankPart[],
  selection: PartSelection,
  key: string,
  symmetric: MirrorMode | boolean,
): PartSelection {
  const part = parts.find((p) => p.key === key);
  if (!part || selection.keys.includes(key)) return selection;
  const others = mirrorMode(symmetric) === 'off' ? [] : groupKeys(parts, key).slice(1);
  return {
    keys: [...selection.keys.filter((k) => !others.includes(k)), key, ...others],
    ghosts: [...selection.ghosts.filter((k) => k !== key && !others.includes(k)), ...others],
  };
}
export function toggleSelection(
  parts: TankPart[],
  selection: PartSelection,
  key: string | undefined,
  symmetric: MirrorMode | boolean,
): PartSelection {
  if (!key) return emptySelection();
  if (!selection.keys.includes(key)) return addSelection(parts, selection, key, symmetric);
  const group = groupKeys(parts, key);
  return {
    keys: selection.keys.filter((k) => k !== key),
    ghosts: selection.ghosts.filter((k) => !group.includes(k)),
  };
}

// The marquee samples center, cardinal radius and half-radius points, in addition to
// the release pointer's alpha hit. Retain its duplicated positive half-Y test.
export function marqueeSelection(
  parts: TankPart[],
  selection: PartSelection,
  from: Vec,
  to: Vec,
  symmetric: MirrorMode | boolean,
  hit: (part: TankPart, x: number, y: number) => boolean,
  {
    rectangle = true,
    release = to,
    saved = parts,
  }: { rectangle?: boolean; release?: Vec; saved?: TankPart[] } = {},
) {
  const inside = (x: number, y: number) =>
    rectangle &&
    x >= Math.min(from.x, to.x) &&
    x <= Math.max(from.x, to.x) &&
    y >= Math.min(from.y, to.y) &&
    y <= Math.max(from.y, to.y);
  let result = selection,
    found = false;
  for (const p of parts) {
    // Position comes from the clip, but sample distances from metadata.
    const data = saved.find((part) => part.key === p.key) ?? p,
      r = data.radius * data.scale;
    if (
      hit(p, release.x, release.y) ||
      [
        [0, 0],
        [r, 0],
        [-r, 0],
        [0, r],
        [0, -r],
        [r / 2, 0],
        [-r / 2, 0],
        [0, r / 2],
      ].some(([x, y]) => inside(p.x + x, p.y + y))
    ) {
      found = true;
      result = addSelection(parts, result, p.key, symmetric);
    }
  }
  return found ? result : emptySelection();
}

/** Every group that has a selected member loses its links: its members become single parts. */
export function unlinkSelection(parts: TankPart[], selection: PartSelection) {
  const affected = new Set(selection.keys.flatMap((key) => groupKeys(parts, key)));
  return parts.map((p) => (affected.has(p.key) ? { ...p, twin: '' } : p));
}
/** A group is broken when only some of its members remain selected after editing. */
export function unlinkPartialSelection(parts: TankPart[], selection: PartSelection) {
  const partial = selection.keys.filter(
    (key) => !groupKeys(parts, key).every((member) => selection.keys.includes(member)),
  );
  return unlinkSelection(parts, { keys: partial, ghosts: [] });
}
/** Remove parts; a group they were in closes up around the gap (a lone member is unlinked). */
export function removeParts(parts: TankPart[], keys: string[]) {
  return removeFromGroups(parts, keys);
}
export function transformSelection(
  parts: TankPart[],
  selection: PartSelection,
  change: { rotation?: number; scale?: number },
) {
  return parts.map((p) =>
    !selection.keys.includes(p.key)
      ? p
      : {
          ...p,
          ...(change.rotation === undefined
            ? {}
            : { rotation: displayRotation(p.y <= 0 ? change.rotation : 360 - change.rotation) }),
          ...(change.scale === undefined ? {} : { scale: change.scale }),
        },
  );
}
export function orderSelection(parts: TankPart[], selection: PartSelection, front: boolean) {
  const chosen = parts.filter((p) => selection.keys.includes(p.key)),
    other = parts.filter((p) => !selection.keys.includes(p.key));
  return front ? [...other, ...chosen] : [...chosen, ...other];
}

/** Left/Right controls change each selected X by one per frame, plus the release click. */
export function nudgeSelection(
  parts: TankPart[],
  selection: PartSelection,
  delta: number,
  frames = 1,
) {
  return parts.map((p) => {
    if (!selection.keys.includes(p.key)) return p;
    let x = p.x;
    for (let frame = 0; frame < frames; frame++) x += delta;
    return { ...p, x };
  });
}

/** Center selected objects and retain the opaque twin. */
export function centerSelection(parts: TankPart[], selection: PartSelection) {
  let result = parts.map((p) => ({ ...p })),
    keys = [...selection.keys];
  // The selected array is spliced during this index walk without rewinding.
  for (let i = 0; i < keys.length; i++) {
    const part = result.find((p) => p.key === keys[i]);
    if (!part) continue;
    part.y = 0;
    const twin = result.find((p) => p.key === part.twin && keys.includes(p.key));
    if (!twin) continue;
    const keep =
        selection.ghosts.includes(part.key) && !selection.ghosts.includes(twin.key) ? twin : part,
      remove = keep === part ? twin : part;
    keep.twin = '';
    result = result.filter((p) => p.key !== remove.key);
    keys = keys.filter((k) => k !== remove.key);
  }
  return {
    parts: result,
    selection: { keys, ghosts: selection.ghosts.filter((k) => keys.includes(k)) },
  };
}

/** Slider initialization averages every selected clip, including faded twins. */
export function selectedTransform(parts: TankPart[], selection: PartSelection) {
  const selected = parts.filter((p) => selection.keys.includes(p.key));
  return selected.length
    ? {
        scale: selected.reduce((n, p) => n + p.scale, 0) / selected.length,
        rotation:
          selected.reduce((n, p) => n + (((p.rotation % 360) + 360) % 360), 0) / selected.length,
      }
    : { scale: 1, rotation: 0 };
}
