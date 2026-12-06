/**
 * The enemy sources of a run (plan, workstream H): which tanks may fill a wave besides the
 * built-in ones, and how they mix with them. A profile keeps the last choice, a run takes a copy
 * when it starts and keeps it for good, and the run save stores it.
 */
import type { TankDesign } from './types';

/** Built-in tanks only, built-in and community tanks together, or community tanks only. */
export const SOURCE_MIXES = ['builtin', 'mixed', 'community'] as const;
export type SourceMix = (typeof SOURCE_MIXES)[number];

/** The player's own saved enemy tanks. Packs and subscribed tanks get their own ids later. */
export const LIBRARY_SOURCE = 'library';

export interface EnemySources {
  mix: SourceMix;
  /** The ids of the community sources switched on, each once. The built-in roster is the mix. */
  sources: string[];
}

/** The limits of a stored list of source ids (a pack or a tank gets one id each). */
export const SOURCE_ID_MAX = 64;
export const SOURCE_COUNT_MAX = 200;

export const DEFAULT_ENEMY_SOURCES: Readonly<EnemySources> = { mix: 'builtin', sources: [] };

/** What a run without a stored choice had: the player's tanks in the pool meant mixed odds. */
export function enemySourcesOf(hasLibraryTanks: boolean): EnemySources {
  return hasLibraryTanks
    ? { mix: 'mixed', sources: [LIBRARY_SOURCE] }
    : { mix: 'builtin', sources: [] };
}

/** A stored choice read field by field; anything missing or wrong falls back to the default. */
export function validEnemySources(value: unknown): EnemySources {
  const stored = (value ?? {}) as Partial<EnemySources>;
  const mix = SOURCE_MIXES.find((m) => m === stored.mix) ?? DEFAULT_ENEMY_SOURCES.mix;
  const sources = Array.isArray(stored.sources)
    ? [
        ...new Set(
          stored.sources.filter(
            (id): id is string =>
              typeof id === 'string' && id.length >= 1 && id.length <= SOURCE_ID_MAX,
          ),
        ),
      ].slice(0, SOURCE_COUNT_MAX)
    : [];
  return { mix, sources };
}

/** The choice with the player's library switched on or off; other sources and the mix stay. */
export function withLibrary(choice: EnemySources, on: boolean): EnemySources {
  const others = choice.sources.filter((id) => id !== LIBRARY_SOURCE);
  // With no community source left there is nothing to mix in or to choose alone.
  if (!on) return { mix: others.length ? choice.mix : 'builtin', sources: others };
  return {
    mix: choice.mix === 'builtin' ? 'mixed' : choice.mix,
    // Room is kept for it: a stored list never holds more than `SOURCE_COUNT_MAX`.
    sources: [...others.slice(0, SOURCE_COUNT_MAX - 1), LIBRARY_SOURCE],
  };
}

/**
 * The community tanks a choice puts in the pool, out of the player's library. Only tanks the
 * waves can use count: an avatar is the player's, not an enemy. A choice of built-in only has none.
 */
export function communityTanks(choice: EnemySources, library: readonly TankDesign[]): TankDesign[] {
  if (choice.mix === 'builtin' || !choice.sources.includes(LIBRARY_SOURCE)) return [];
  return library.filter((tank) => !tank.avatar);
}
