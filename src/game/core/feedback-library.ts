/**
 * The library part of a feedback report's details (docs/feedback-plan.md, section 5): counts of the
 * player's own tanks, their subscriptions, the enemy roster and the upgrade pool, and where a tank
 * comes from. Pure: it reads the lists the caller hands in and draws nothing from a random
 * generator, so building it can never change a run.
 */
import { AVATARS, BOSSES, ENEMIES } from '../data/catalog';
import { usability } from '../simulation/usable-tanks';
import { WEEKLY_PACK_SOURCE, type EnemySources } from './enemy-sources';
import type { FeedbackLibrary, TankSource } from './feedback-details';
import { libraryEnemies } from './library-enemy';
import type { Subscription } from './subscriptions';
import type { TankDesign } from './types';

const BUILTIN_IDS = new Set([...AVATARS, ...ENEMIES, ...BOSSES].map((tank) => tank.id));
const WORKSHOP_PREFIX = 'workshop:';

/**
 * Where the tank with this id comes from: the catalog, the player's own library, or a
 * subscription (a pack one while it still carries the pack mark). Null when none of them has it.
 */
export function tankSourceOf(
  id: string,
  own: readonly Pick<TankDesign, 'id'>[],
  subscriptions: readonly Pick<Subscription, 'id' | 'pack'>[],
): TankSource | null {
  if (id.startsWith(WORKSHOP_PREFIX)) {
    const held = subscriptions.find((sub) => sub.id === id.slice(WORKSHOP_PREFIX.length));
    return held ? (held.pack !== undefined ? 'pack' : 'subscribed') : null;
  }
  if (own.some((tank) => tank.id === id)) return 'own';
  return BUILTIN_IDS.has(id) ? 'builtin' : null;
}

export interface LibraryReadInput {
  own: readonly TankDesign[];
  subscriptions: readonly Subscription[];
  /** The subscriptions whose code decodes, as designs (`subscribedDesigns`). */
  subscribedDesigns: readonly TankDesign[];
  /** The subscribed tanks that fight as enemies (`subscribedEnemyDesigns`, every scope). */
  subscribedEnemies: readonly TankDesign[];
  enemySources: EnemySources;
  favorites: readonly string[];
  /** The tanks a run draws its upgrade offers from besides the built-in ones (`avatarLibrary`). */
  avatarLibrary: readonly TankDesign[];
  /** The run's enemy roster, when a run is on. */
  roster?: ReadonlyMap<string, readonly TankDesign[]>;
  /** How many roster keys fell back to a stand-in (`UnitRoster.standIns`). */
  rosterFallbacks?: number;
}

/** The report's library group, minus `sync` (which only the shell knows). */
export function summarizeLibrary(input: LibraryReadInput): FeedbackLibrary {
  const { own, subscriptions, enemySources } = input;
  const packs = subscriptions.filter((sub) => sub.pack !== undefined);
  const library: FeedbackLibrary = {
    own: own.length,
    ownAvatars: own.filter((tank) => tank.avatar).length,
    ownEnemies: libraryEnemies(own).length,
    subscribed: subscriptions.length,
    subscribedEnemies: input.subscribedEnemies.length,
    subscribedDeleted: subscriptions.filter((sub) => sub.handle === null).length,
    undecodable: subscriptions.length - input.subscribedDesigns.length,
    packOn: enemySources.sources.includes(WEEKLY_PACK_SOURCE),
    packTanks: packs.length > 0 ? packs.length : null,
    enemyMix: enemySources.mix,
    enemySources: [...enemySources.sources],
    favorites: input.favorites.length,
  };
  if (input.roster) {
    library.roster = rosterSummary(input.roster, own, subscriptions);
    if (input.rosterFallbacks !== undefined) library.roster.fallbacks = input.rosterFallbacks;
  }
  library.upgradePool = upgradePoolSummary(input.avatarLibrary, own, subscriptions);
  return library;
}

function rosterSummary(
  roster: ReadonlyMap<string, readonly TankDesign[]>,
  own: readonly TankDesign[],
  subscriptions: readonly Subscription[],
) {
  const distinct = new Map<string, TankSource | null>();
  for (const tanks of roster.values())
    for (const tank of tanks)
      if (!distinct.has(tank.id)) distinct.set(tank.id, tankSourceOf(tank.id, own, subscriptions));
  const count = (...sources: (TankSource | null)[]) =>
    [...distinct.values()].filter((source) => sources.includes(source)).length;
  return {
    units: roster.size,
    distinctTanks: distinct.size,
    builtin: count('builtin'),
    own: count('own'),
    subscribed: count('subscribed', 'pack'),
  };
}

/** The tanks the upgrade screen can ever offer: the built-in avatars and the library's, by tier. */
function upgradePoolSummary(
  avatarLibrary: readonly TankDesign[],
  own: readonly TankDesign[],
  subscriptions: readonly Subscription[],
) {
  const pool = { builtin: 0, own: 0, subscribed: 0, byTier: {} as Record<string, number> };
  const seen = new Set<string>();
  for (const tank of [...AVATARS, ...avatarLibrary]) {
    if (seen.has(tank.id)) continue;
    const found = usability(tank);
    if (!found) continue;
    seen.add(tank.id);
    const source = tankSourceOf(tank.id, own, subscriptions);
    if (source === 'builtin') pool.builtin += 1;
    else if (source === 'own') pool.own += 1;
    else pool.subscribed += 1;
    const tier = String(found.tier);
    pool.byTier[tier] = (pool.byTier[tier] ?? 0) + 1;
  }
  return pool;
}
