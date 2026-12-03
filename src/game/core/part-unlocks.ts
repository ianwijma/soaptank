import { PARTS, partById } from '../data/catalog';

/** Use the stored profile list when supplied; tier fallback supports legacy profiles. */
export function partUnlocked(
  id: number,
  level: number,
  unlockedParts?: readonly number[],
  tier = partById(id)?.tier ?? Infinity,
) {
  return unlockedParts ? unlockedParts.includes(id) : tier <= level;
}

/** New worlds reset the unlocks; downgrades do not. */
export class RunPartUnlocks {
  private snapshot: readonly number[] = PARTS.filter(
    (p) =>
      p.id < 2000 ||
      p.id === 2001 ||
      Math.floor(p.id / 1000) === 4 ||
      Math.floor(p.id / 1000) === 6,
  ).map((p) => p.id);
  get parts() {
    return this.snapshot;
  }
  /** Puts back an earlier `parts` (the list is never changed in place, so it is the same list). */
  restore(parts: readonly number[]) {
    this.snapshot = parts;
  }
  unlockThrough(level: number) {
    const additions = PARTS.filter(
      (p) => p.tier > 0 && p.tier <= level && !this.snapshot.includes(p.id),
    )
      .sort((a, b) => a.tier - b.tier || a.id - b.id)
      .map((p) => p.id);
    if (additions.length) this.snapshot = [...this.snapshot, ...additions];
  }
}
