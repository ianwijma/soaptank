/**
 * The enemy sources of a run (plan, workstream H): which tanks may fill a wave besides the
 * built-in ones, and how they mix with them. A profile keeps the last choice, a run takes a copy
 * when it starts and keeps it for good, and the run save stores it.
 */
import type { TankDesign } from './types';

/** Built-in tanks only, built-in and community tanks together, or community tanks only. */
export const SOURCE_MIXES = ['builtin', 'mixed', 'community'] as const;
export type SourceMix = (typeof SOURCE_MIXES)[number];

/** The player's own saved enemy tanks. */
export const LIBRARY_SOURCE = 'library';
/**
 * The subscribed workshop tanks whose role is enemy (decision 151): in the pool only when this is
 * switched on, off until the player ticks it, like the other sources.
 */
export const SUBSCRIBED_SOURCE = 'subscribed';
/**
 * The weekly pack's tanks whose role is enemy (decision 173): the subscriptions that still carry
 * the pack mark, switched on apart from the subscribed tanks and off until ticked. A tank that
 * became a normal subscription (kept, or a version picked) counts under `SUBSCRIBED_SOURCE`.
 */
export const WEEKLY_PACK_SOURCE = 'weekly-pack';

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

/** The choice with one source switched on or off; other sources and the mix stay. */
function withSource(choice: EnemySources, source: string, on: boolean): EnemySources {
  const others = choice.sources.filter((id) => id !== source);
  // With no community source left there is nothing to mix in or to choose alone.
  if (!on) return { mix: others.length ? choice.mix : 'builtin', sources: others };
  return {
    mix: choice.mix === 'builtin' ? 'mixed' : choice.mix,
    // Room is kept for it: a stored list never holds more than `SOURCE_COUNT_MAX`.
    sources: [...others.slice(0, SOURCE_COUNT_MAX - 1), source],
  };
}

/** The choice with the player's library switched on or off; other sources and the mix stay. */
export function withLibrary(choice: EnemySources, on: boolean): EnemySources {
  return withSource(choice, LIBRARY_SOURCE, on);
}

/** The choice with the subscribed tanks switched on or off; other sources and the mix stay. */
export function withSubscribed(choice: EnemySources, on: boolean): EnemySources {
  return withSource(choice, SUBSCRIBED_SOURCE, on);
}

/** The choice with the weekly pack switched on or off; other sources and the mix stay. */
export function withWeeklyPack(choice: EnemySources, on: boolean): EnemySources {
  return withSource(choice, WEEKLY_PACK_SOURCE, on);
}

/**
 * The one-time carry-over of decision 176, for a choice saved before the weekly pack was a source
 * of its own: a choice with the subscribed tanks on also has the weekly pack on, so the fights of
 * an existing player do not change. A choice without the subscribed tanks, or with the pack on
 * already, is returned as it is. The profile does this once, in its upgrade (10 -> 11); a run's
 * save does it when the run is restarted after an update (decision 161).
 */
export function carryWeeklyPack(choice: EnemySources): EnemySources {
  if (!choice.sources.includes(SUBSCRIBED_SOURCE) || choice.sources.includes(WEEKLY_PACK_SOURCE))
    return choice;
  return {
    mix: choice.mix,
    sources: [...choice.sources.slice(0, SOURCE_COUNT_MAX - 1), WEEKLY_PACK_SOURCE],
  };
}

/**
 * The community tanks a choice puts in the pool: the player's library and, when that source is on,
 * the subscribed tanks (`subscribed`: their designs, each at the version the player holds) and the
 * weekly pack's tanks (`weekly`, each its own source). Only tanks the waves can use count: an
 * avatar is the player's, not an enemy. A choice of built-in only has none. The library's tanks
 * come first, then the subscribed ones, then the pack's.
 */
export function communityTanks(
  choice: EnemySources,
  library: readonly TankDesign[],
  subscribed: readonly TankDesign[] = [],
  weekly: readonly TankDesign[] = [],
): TankDesign[] {
  if (choice.mix === 'builtin') return [];
  const canFill = (tank: TankDesign) => !tank.avatar;
  return [
    ...(choice.sources.includes(LIBRARY_SOURCE) ? library.filter(canFill) : []),
    ...(choice.sources.includes(SUBSCRIBED_SOURCE) ? subscribed.filter(canFill) : []),
    ...(choice.sources.includes(WEEKLY_PACK_SOURCE) ? weekly.filter(canFill) : []),
  ];
}
