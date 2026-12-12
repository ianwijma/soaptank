import { tankStats, usableFromLevel } from '../simulation/tank-stats';
import { rolesOf as marksOf, type PublishedLink } from './published';
import { ownKey, type LibraryEntry } from './library-order';
import { tankCardFacts, type TankCardFacts } from './workshop-card';
import type { WorkshopCard } from './workshop-api';
import { decodeBuildCode } from './tank-code-v2';
import type { RemixMark, TankDesign } from './types';
import { AVATARS, BOSSES, ENEMIES } from '../data/catalog';

/**
 * What a card of My tanks says (plan, workstream G, "Library"; mockup `library.png`; decisions 119,
 * 130, 140): the Browse card's facts for a tank of the library, so there is one card. Pure data;
 * the screen draws it with the workshop's card.
 *
 * The workshop's uses are not held on the device, so a tank of the library shows a dash for the
 * overall figure it has not got (UNCONFIRMED: the mockup draws numbers for published and
 * subscribed tanks; the game keeps only the subscription's uses overall, and the player's own
 * published tank none). The "last 30 days" figure is left out of the card altogether, no dash and
 * no call to the workshop (decision 203, maintainer, 2026-12-09). A tank that was never published
 * has no version mark.
 */

/** What a card shows where it has no figure. */
export const NO_FIGURE = '–';

/** The word on the mark of a subscribed tank. */
export const SUBSCRIBED_MARK = 'Subscribed';

export interface LibraryCard {
  /** The card's facts, as the Browse card has them. */
  facts: TankCardFacts;
  /** The workshop card the facts come from (also what the card's tests read). */
  card: WorkshopCard;
  /** Whether the tank is a subscribed workshop tank (read-only), not one of the player's own. */
  subscribed: boolean;
  /** The tank an own tank was remixed from (decisions 65, 76); the card says "Remix of". */
  remixOf?: RemixMark;
}

/** What the card of a built-in says for its author (the Remix picker; decision 67). */
export const BUILTIN_AUTHOR = 'Soap Tank';
/** The chip on a built-in's card. */
export const BUILTIN_MARK = 'Built-in';
/** What the Remix picker says in place of the button for a boss (decision 70). */
export const BOSS_LOCKED_TEXT = 'Bosses cannot be edited yet.';

/** The three groups of the Remix picker, in order (decision 67). */
export const BUILTIN_GROUPS = ['player', 'enemy', 'boss'] as const;
export type BuiltInGroup = (typeof BUILTIN_GROUPS)[number];

/** The built-ins of a group, in catalog order. */
export function builtInsOf(group: BuiltInGroup): readonly TankDesign[] {
  return group === 'player' ? AVATARS : group === 'enemy' ? ENEMIES : BOSSES;
}

/**
 * The card of a built-in tank in the Remix picker: the card of an own tank (the same facts), by
 * "Soap Tank", without a version or a figure of use.
 */
export function builtInCardOf(design: TankDesign): LibraryCard {
  const shown = libraryCardOf({ kind: 'own', key: ownKey(design.id), tank: design }, design, []);
  const boss = BOSSES.some((held) => held.id === design.id);
  return {
    ...shown,
    card: { ...shown.card, publisher: { id: null, handle: BUILTIN_AUTHOR } },
    facts: {
      ...shown.facts,
      publisher: BUILTIN_AUTHOR,
      version: '',
      // A boss is marked as one, not as an enemy.
      ...(boss ? { roles: ['Boss' as const] } : {}),
    },
  };
}

/** Whether a card is shown under the tier row's choice ("All" shows every card). */
export function inTier(shown: Pick<LibraryCard, 'facts'>, tier: number | 'all'): boolean {
  return tier === 'all' || shown.facts.tier === tier;
}

/** The roles a tank carries: a subscribed tank by the marks of its code, an own tank by its role. */
function rolesOf(design: TankDesign, code: string | null): { player: boolean; enemy: boolean } {
  if (code) {
    try {
      const build = decodeBuildCode(code);
      return { player: build.player, enemy: build.enemy };
    } catch {
      // Falls through to the design's own role.
    }
  }
  return { player: design.avatar, enemy: !design.avatar };
}

/**
 * The roles of a tank of the player's own: the marks of its saved code (a tank for both roles holds
 * both, decision 183; a design holds one role), else its one role, as a subscribed card reads them.
 */
function ownRolesOf(tank: TankDesign): { player: boolean; enemy: boolean } {
  const named = marksOf(tank);
  if (named === undefined) return rolesOf(tank, null);
  return { player: named !== 'enemy', enemy: named !== 'player' };
}

/**
 * The card of a library entry. `design` is the tank drawn: an own tank's, or a subscription's read
 * from its code (null when it cannot be read: the card still says what it can). `published` is the
 * player's own links to the workshop, for the version mark of an own published tank.
 */
export function libraryCardOf(
  entry: LibraryEntry,
  design: TankDesign | null,
  published: readonly PublishedLink[],
): LibraryCard {
  if (entry.kind === 'subscribed') {
    const held = entry.subscription;
    const roles = design ? rolesOf(design, held.code) : { player: false, enemy: false };
    const stats = design
      ? tankStats({ parts: design.parts, role: roles.player ? 'player' : 'enemy' })
      : null;
    const tier = stats?.tier ?? 1;
    const card: WorkshopCard = {
      id: held.id,
      name: held.name,
      // The id a subscription keeps lets the author's name link to the publisher's page; an older
      // subscription has none until a version is picked or the tank is subscribed to again.
      publisher: { id: held.publisherId ?? null, handle: held.handle },
      version: held.version,
      code: held.code,
      tier,
      fromLevel: design && roles.player ? usableFromLevel(tier, design.parts) : null,
      usableAsEnemy: roles.enemy,
      usableByPlayer: roles.player,
      uses: { total: held.uses, recent: 0 },
      createdAt: 0,
      updatedAt: 0,
    };
    return {
      card,
      subscribed: true,
      facts: {
        ...tankCardFacts(card),
        // A code that cannot be read has no tier to name.
        ...(design ? {} : { tierLabel: NO_FIGURE }),
        // The 30 days are not kept with a subscription: the card leaves the figure out (decision 203).
        usesRecent: null,
      },
    };
  }
  const tank = entry.tank;
  const roles = ownRolesOf(tank);
  const tier = tankStats({ parts: tank.parts, role: roles.player ? 'player' : 'enemy' }).tier;
  const link = published.find((held) => held.localId === tank.id);
  const card: WorkshopCard = {
    id: tank.id,
    name: tank.name,
    publisher: { id: null, handle: null },
    version: link?.version ?? 0,
    code: '',
    tier,
    fromLevel: roles.player ? usableFromLevel(tier, tank.parts) : null,
    usableAsEnemy: roles.enemy,
    usableByPlayer: roles.player,
    uses: { total: 0, recent: 0 },
    createdAt: 0,
    updatedAt: 0,
  };
  return {
    card,
    subscribed: false,
    ...(tank.remixOf ? { remixOf: tank.remixOf } : {}),
    facts: {
      ...tankCardFacts(card),
      // A tank kept from a removed workshop tank keeps its maker, as plain text with no link: the
      // player is not shown as its author (decision 208).
      publisher: tank.keptFrom?.maker ?? 'you',
      // Not published: no version mark. Published: the figures are the workshop's, not held here.
      version: link ? `v${link.version}` : '',
      usesTotal: NO_FIGURE,
      // No "last 30 days" at all, as on a subscribed card (decision 203).
      usesRecent: null,
    },
  };
}
