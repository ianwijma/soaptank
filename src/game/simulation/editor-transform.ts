import type { TankPart } from '../core/types';
import { displayRotation } from '../core/display-values';
import { type MirrorOp, groupKeys, mirrored } from './editor-mirror';
import { validPlacement } from './editor-placement';
import type { PartSelection } from './editor-selection';

/**
 * Moving, turning and sizing the selection (spec row E6). Positions are counts, whole hundredths
 * of a pixel: 12.35 is 1235. The editor keeps `counts / 100` in the same `x` and `y` numbers as
 * before, so no stored format changes. Every edit acts on whole mirror groups: the part that
 * leads the selection takes the typed or nudged value and the rest of its group follows as its
 * mirror image, and the part count and the part keys stay as they are.
 */

export const toCounts = (value: number) => Math.round(value * 100) || 0;
export const fromCounts = (counts: number) => counts / 100 || 0;

/** The nudge steps in counts: the arrows alone, with Ctrl, with Shift, with both. */
export const NUDGE_STEPS = [1, 10, 50, 100] as const;
export type NudgeStep = (typeof NUDGE_STEPS)[number];
export const nudgeStep = ({ ctrl = false, shift = false } = {}): NudgeStep =>
  ctrl && shift ? 100 : shift ? 50 : ctrl ? 10 : 1;
/** The phone's step button: 1, 10, 50, 100, then 1 again. Anything else starts at 1. */
export const nextNudgeStep = (step: number): NudgeStep =>
  NUDGE_STEPS[(NUDGE_STEPS.indexOf(step as NudgeStep) + 1) % NUDGE_STEPS.length];

/** Whole percent: 25 to 300 (the rules allow above 0 up to 300; built-in parts use 37 to 252). */
export const SCALE_MIN_PERCENT = 25;
export const SCALE_MAX_PERCENT = 300;
export const toPercent = (scale: number) => Math.round(scale * 100);
export const clampPercent = (percent: number) =>
  Math.max(SCALE_MIN_PERCENT, Math.min(SCALE_MAX_PERCENT, Math.round(percent)));

/** One mirror group of the selection: its leading part and how every member lies against it. */
interface Unit {
  driver: TankPart;
  /** Every member of the group; the driver lies against itself as `same`. */
  members: { part: TankPart; op: MirrorOp | 'same' }[];
}

/** How a member lies against the driver, by where it is. Nearest reading, so old pairs work. */
function relation(driver: TankPart, member: TankPart): MirrorOp {
  const flipX = Math.abs(driver.x + member.x) < Math.abs(driver.x - member.x),
    flipY = Math.abs(driver.y + member.y) < Math.abs(driver.y - member.y);
  return flipX && flipY ? 'xy' : flipX ? 'x' : 'y';
}

/**
 * The groups the selection touches, once each, in selection order. The driver is the first
 * selected member that is not a faded copy, else the first selected member.
 */
function unitsOf(parts: TankPart[], selection: PartSelection): Unit[] {
  const byKey = new Map(parts.map((p) => [p.key, p])),
    seen = new Set<string>(),
    units: Unit[] = [];
  for (const key of selection.keys) {
    if (seen.has(key) || !byKey.has(key)) continue;
    const keys = groupKeys(parts, key);
    keys.forEach((k) => seen.add(k));
    const chosen = keys.filter((k) => selection.keys.includes(k)),
      leader = chosen.find((k) => !selection.ghosts.includes(k)) ?? chosen[0],
      driver = byKey.get(leader);
    if (!driver) continue;
    units.push({
      driver,
      members: keys.flatMap((k) => {
        const part = byKey.get(k);
        return part
          ? [{ part, op: part === driver ? ('same' as const) : relation(driver, part) }]
          : [];
      }),
    });
  }
  return units;
}

const flips = (op: MirrorOp | 'same', axis: 'x' | 'y') =>
  axis === 'x' ? op === 'x' || op === 'xy' : op === 'y' || op === 'xy';

const apply = (parts: TankPart[], changed: Map<string, TankPart>) =>
  changed.size ? parts.map((p) => changed.get(p.key) ?? p) : parts;

/**
 * Move the selected groups by `dx` and `dy` counts. The driver moves by that amount, a copy
 * that flips a line moves the opposite way across it, so a group keeps its mirror. One call is
 * one undo step.
 */
export function nudgeParts(
  parts: TankPart[],
  selection: PartSelection,
  dx: number,
  dy: number,
): TankPart[] {
  dx = Math.round(dx) || 0;
  dy = Math.round(dy) || 0;
  if (!dx && !dy) return parts;
  const changed = new Map<string, TankPart>();
  for (const unit of unitsOf(parts, selection))
    for (const { part, op } of unit.members)
      changed.set(part.key, {
        ...part,
        x: fromCounts(toCounts(part.x) + (flips(op, 'x') ? -dx : dx)),
        y: fromCounts(toCounts(part.y) + (flips(op, 'y') ? -dy : dy)),
      });
  return apply(parts, changed);
}

/** The centre of the selected groups in counts: the mean of their leading parts, rounded. */
export function selectionCentre(
  parts: TankPart[],
  selection: PartSelection,
): { x: number; y: number } | undefined {
  const units = unitsOf(parts, selection);
  if (!units.length) return undefined;
  const mean = (axis: 'x' | 'y') =>
    Math.round(units.reduce((sum, u) => sum + toCounts(u.driver[axis]), 0) / units.length) || 0;
  return { x: mean('x'), y: mean('y') };
}

/**
 * Typed X and Y, in counts. One group: its leading part lands on the number. Several: their
 * centre does, and they keep their distances. An axis left out does not move.
 */
export function moveSelectionTo(
  parts: TankPart[],
  selection: PartSelection,
  target: { x?: number; y?: number },
): TankPart[] {
  const centre = selectionCentre(parts, selection);
  if (!centre) return parts;
  const at = (value: number | undefined, from: number) =>
    value === undefined || !Number.isFinite(value) ? 0 : Math.round(value) - from;
  return nudgeParts(parts, selection, at(target.x, centre.x), at(target.y, centre.y));
}

/** Turn every selected group to `degrees` (whole): the driver takes it, copies turn as mirror images. */
export function setRotation(parts: TankPart[], selection: PartSelection, degrees: number) {
  if (!Number.isFinite(degrees)) return parts;
  const changed = new Map<string, TankPart>(),
    turn = displayRotation(Math.round(degrees)) || 0;
  for (const unit of unitsOf(parts, selection)) {
    const lead = { ...unit.driver, rotation: turn };
    for (const { part, op } of unit.members) {
      const rotation = op === 'same' ? turn : mirrored(lead, op).rotation;
      if (rotation !== part.rotation) changed.set(part.key, { ...part, rotation });
    }
  }
  return apply(parts, changed);
}

/** Give every selected group one size, in whole percent within the limits; copies get the same. */
export function setScale(parts: TankPart[], selection: PartSelection, percent: number) {
  if (!Number.isFinite(percent)) return parts;
  const scale = clampPercent(percent) / 100,
    changed = new Map<string, TankPart>();
  for (const unit of unitsOf(parts, selection))
    for (const { part } of unit.members)
      if (part.scale !== scale) changed.set(part.key, { ...part, scale });
  return apply(parts, changed);
}

/**
 * What the right dock shows for the selection. `x`, `y` (counts), `rotation` (whole degrees) and
 * `scale` (whole percent) are the shared value, or undefined when the groups differ ("mixed").
 * One group always has all four. `centre` is where typed X and Y move the selection to.
 */
export interface TransformReadout {
  /** Selected groups. */
  groups: number;
  /** Selected parts, copies included. */
  parts: number;
  x: number | undefined;
  y: number | undefined;
  rotation: number | undefined;
  scale: number | undefined;
  centre: { x: number; y: number };
}
export function transformReadout(
  parts: TankPart[],
  selection: PartSelection,
): TransformReadout | undefined {
  const units = unitsOf(parts, selection),
    centre = selectionCentre(parts, selection);
  if (!units.length || !centre) return undefined;
  const shared = (read: (part: TankPart) => number) => {
    const values = units.map((u) => read(u.driver));
    return values.every((v) => v === values[0]) ? values[0] : undefined;
  };
  return {
    groups: units.length,
    parts: units.reduce((n, u) => n + u.members.length, 0),
    x: shared((p) => toCounts(p.x)),
    y: shared((p) => toCounts(p.y)),
    rotation: shared((p) => Math.round(displayRotation(p.rotation)) || 0),
    scale: shared((p) => toPercent(p.scale)),
    centre,
  };
}

/**
 * Parts that fail `validPlacement`: past the edge of the placement area, or outside the ring of
 * the tier. They stay where they are (row 50); the save check names them and the canvas marks them.
 */
export const invalidParts = (parts: TankPart[], tier: number, maxTier: number): TankPart[] =>
  parts.filter((p) => !validPlacement(p, tier, maxTier));
