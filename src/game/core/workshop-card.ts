import type { TankDesign } from './types';
import { upgradeWeaponLine } from './upgrade-screen';
import type { WorkshopCard } from './workshop-api';

/**
 * What a workshop tank card says (plan, workstream G; mockup `browse.png` variant A; decisions 24,
 * 27, 73, 91, 119): a name, who published it, its tier, the level from which a player can use it,
 * its role marks, its version, overall and recent use, and the three weapon lines in full. Pure
 * data, no browser. The library's cards use the same facts (decision 119), so there is one card.
 */

/** What a card says for the publisher of a deleted account (decision 73). */
export const DELETED_USER = 'deleted user';

/** One weapon line: its label and what the tank carries there, named in full. */
export interface CardWeaponLine {
  label: 'Primary' | 'Secondary' | 'Passive';
  text: string;
}

export interface TankCardFacts {
  name: string;
  /** The publisher's handle, or null for a deleted account (shown as `DELETED_USER`, no link). */
  publisher: string | null;
  tier: number;
  /** "Tier 3". The word is "Tier", never "Class" (decision 27). */
  tierLabel: string;
  /** "from level 4", or null for a tank only enemies use. */
  fromLevel: string | null;
  /** "Player", "Enemy": the marks the tank carries, in that order. */
  roles: ('Player' | 'Enemy' | 'Boss')[];
  /** "v3". */
  version: string;
  usesTotal: string;
  /**
   * The "last 30 days" figure, or null for a card that leaves it out altogether (the cards of the
   * library: the device does not hold the figure, and a dash is no answer; decision 203).
   */
  usesRecent: string | null;
}

/**
 * A count as a card prints it: whole numbers with a separator up to 9,999, then thousands with
 * one decimal ("18.2k"), then millions ("1.4M") and billions ("2B"). A figure never reads as more than it is: it is
 * cut, not rounded up.
 */
export function usesText(count: number): string {
  if (!Number.isFinite(count) || count < 0) return '0';
  const whole = Math.floor(count);
  const short = (value: number, unit: string) => {
    const tenths = Math.floor(value * 10) / 10;
    return `${Number.isInteger(tenths) ? tenths : tenths.toFixed(1)}${unit}`;
  };
  if (whole >= 1_000_000_000) return short(whole / 1_000_000_000, 'B');
  if (whole >= 1_000_000) return short(whole / 1_000_000, 'M');
  if (whole >= 10_000) return short(whole / 1000, 'k');
  return whole.toLocaleString('en-US');
}

export function tankCardFacts(card: WorkshopCard): TankCardFacts {
  const roles: TankCardFacts['roles'] = [];
  if (card.usableByPlayer) roles.push('Player');
  if (card.usableAsEnemy) roles.push('Enemy');
  return {
    name: card.name,
    publisher: card.publisher.handle,
    tier: card.tier,
    tierLabel: `Tier ${card.tier}`,
    fromLevel: card.fromLevel === null ? null : `from level ${card.fromLevel}`,
    roles,
    version: `v${card.version}`,
    usesTotal: usesText(card.uses.total),
    usesRecent: usesText(card.uses.recent),
  };
}

/** The three weapon lines of a tank, named in full: primary, secondary and passive. */
export function cardWeaponLines(design: TankDesign): CardWeaponLine[] {
  return [
    { label: 'Primary', text: upgradeWeaponLine(design, 2) },
    { label: 'Secondary', text: upgradeWeaponLine(design, 3) },
    { label: 'Passive', text: upgradeWeaponLine(design, 5) },
  ];
}
