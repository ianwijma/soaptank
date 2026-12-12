import { isRemixMark } from './remix-mark';
import { MAX_CODE_LENGTH } from './tank-code-v2';
import { TIER_COUNT } from './tiers';

/**
 * What the workshop's public API says and how the game reads it (plan, workstream G; the server
 * side is `server/src/routes/tanks.ts`, its addresses are in `docs/deployment.md`, "Public
 * reads"). This file is pure: it builds the addresses, and reads an answer into these types or
 * refuses it. An answer from outside is never trusted by its shape; a part that is missing or of
 * the wrong kind makes the whole answer unusable (`WorkshopAnswerError`), never a half tank.
 */

export const WORKSHOP_SORTS = ['newest', 'updated', 'most-used', 'most-used-recent'] as const;
export type WorkshopSort = (typeof WORKSHOP_SORTS)[number];
export const DEFAULT_WORKSHOP_SORT: WorkshopSort = 'newest';
/** `both`: only tanks marked for both roles (decision 99). */
export type WorkshopType = 'player' | 'enemy' | 'both';
export const WORKSHOP_TYPES: readonly WorkshopType[] = ['player', 'enemy', 'both'];

/**
 * What a list asks for. No tier is every tier ("All", decision 107, which replaces the plan's
 * "required tier filter").
 */
export interface WorkshopQuery {
  tier?: number;
  type?: WorkshopType;
  /** The search box: a part of a tank's name or of a publisher's handle (decision 98). */
  q?: string;
  /** The publisher's id, for the publisher page (decision 122). */
  publisher?: string;
  sort?: WorkshopSort;
  /** From 1. */
  page?: number;
}

export interface WorkshopPublisher {
  /** The id the publisher's page is addressed by; `null` for a deleted account (no page). */
  id: string | null;
  /** `null`: the account was deleted, shown as "deleted user". */
  handle: string | null;
}

export interface WorkshopUses {
  /** Since publication, every version. */
  total: number;
  /** The past 30 days. */
  recent: number;
}

/**
 * The tank a Workshop tank was remixed from, as the server shows it (decisions 64, 73, 74, 76): a
 * built-in by its id (the name is the game's catalog), a Workshop tank with the exact version and its
 * name (names never change), `removed` when the original has been taken down (no link then).
 */
export type WorkshopRemixOf =
  | { kind: 'builtin'; id: string }
  | { kind: 'workshop'; id: string; version: number; name: string; removed?: true };

/** One card of a list: the latest version of a tank. */
export interface WorkshopCard {
  id: string;
  name: string;
  publisher: WorkshopPublisher;
  version: number;
  /** The full tank code, to draw the tank with. */
  code: string;
  tier: number;
  /** The level from which a player can use it; null for a tank only enemies use. */
  fromLevel: number | null;
  usableAsEnemy: boolean;
  usableByPlayer: boolean;
  uses: WorkshopUses;
  createdAt: number;
  updatedAt: number;
  /** Absent for a tank that is no remix (or a mark this game cannot read). */
  remixOf?: WorkshopRemixOf;
}

export interface WorkshopPage {
  page: number;
  pageSize: number;
  total: number;
  hasMore: boolean;
  items: WorkshopCard[];
}

/** A version in the list of versions: no code. */
export interface WorkshopVersionSummary {
  version: number;
  changeNote: string | null;
  publishedAt: number;
  tier: number;
  usableAsEnemy: boolean;
  usableByPlayer: boolean;
}

/** One version in full. `stats` is what the server stored for the marked roles. */
export interface WorkshopVersion extends WorkshopVersionSummary {
  code: string;
  fromLevel: number | null;
  stats: unknown;
  statsVersion: number;
}

/** A tank page: the tank, the version asked for (the latest by default) and every version. */
export interface WorkshopTank {
  id: string;
  name: string;
  publisher: WorkshopPublisher;
  latestVersion: number;
  uses: WorkshopUses;
  createdAt: number;
  updatedAt: number;
  version: WorkshopVersion;
  versions: WorkshopVersionSummary[];
  /** Absent for a tank that is no remix (or a mark this game cannot read). */
  remixOf?: WorkshopRemixOf;
}

/** A weekly pack in the list of packs: no tanks, only what is needed to find it (`GET /packs`). */
export interface WorkshopPackSummary {
  /** The date of the pack's Friday, `2026-12-04` (decision 111). */
  week: string;
  /** The tanks per tier the pack was built with (a server setting, decision 112). */
  perTier: number;
  /** When the server built it, in milliseconds since 1970. */
  builtAt: number;
  /** The tanks in it now (a removed tank is not counted). */
  tanks: number;
}

/** One tank of a pack, as the pack froze it: this version, this name, this code. */
export interface WorkshopPackTank {
  /** The place in its tier, from 1. A gap is a tank that was removed after the pack was built. */
  rank: number;
  id: string;
  version: number;
  name: string;
  publisher: WorkshopPublisher;
  code: string;
}

export interface WorkshopPackTier {
  tier: number;
  tanks: WorkshopPackTank[];
}

/** One weekly pack (`GET /packs/<week>`): only the tiers that have a tank are listed. */
export interface WorkshopPack {
  week: string;
  perTier: number;
  builtAt: number;
  tiers: WorkshopPackTier[];
}

/**
 * A publisher's page (decisions 107, 108, 122): who, and how many tanks and uses their page counts.
 * The totals are of the tanks the page lists (a hidden or removed tank is in neither).
 */
export interface WorkshopPublisherPage {
  id: string;
  handle: string;
  totals: { tanks: number; uses: number };
}

/** An answer that does not say what the API says: the game treats the workshop as unusable. */
export class WorkshopAnswerError extends Error {
  constructor(what: string) {
    super(`The workshop's answer is not usable: ${what}.`);
    this.name = 'WorkshopAnswerError';
  }
}

// ---- Addresses -------------------------------------------------------------------------------

/**
 * The longest search text the list address takes (a tank name is at most 24 characters and a handle
 * 32, so a longer text could never match one). UNCONFIRMED starting value.
 */
export const MAX_SEARCH_LENGTH = 64;

/**
 * A search in its one spelling: runs of white space are one space, no space at either end, and the
 * letters A to Z in lower case. The server's list folds case with SQLite's `lower`, which knows
 * only A to Z, so no other letter is folded here (an "É" matches "É", not "é"). The client sends
 * this form and the server refuses any other, so one search is one cached address.
 */
export function normalSearch(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[A-Z]/g, (letter) => letter.toLowerCase());
}
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export function isWorkshopId(id: unknown): id is string {
  return typeof id === 'string' && ID.test(id);
}

function wholeNumber(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

/**
 * The path and query of a list, in the one spelling the server and its cache know: the parts in a
 * fixed order, a default (`sort=newest`, `page=1`) left out, a number plain. Throws on a query the
 * API would refuse, so a bad call never leaves the game.
 */
export function workshopListPath(query: WorkshopQuery): string {
  const parts: string[] = [];
  if (query.tier !== undefined) {
    if (!wholeNumber(query.tier, 1, TIER_COUNT))
      throw new WorkshopAnswerError(`the tier must be a whole number from 1 to ${TIER_COUNT}`);
    parts.push(`tier=${query.tier}`);
  }
  if (query.type !== undefined) {
    if (!WORKSHOP_TYPES.includes(query.type))
      throw new WorkshopAnswerError('the type must be "player", "enemy" or "both"');
    parts.push(`type=${query.type}`);
  }
  if (query.q !== undefined) {
    const q = normalSearch(query.q);
    if (q === '' || q.length > MAX_SEARCH_LENGTH)
      throw new WorkshopAnswerError(`the search must be 1 to ${MAX_SEARCH_LENGTH} characters`);
    parts.push(`q=${encodeURIComponent(q)}`);
  }
  if (query.publisher !== undefined) {
    if (!isWorkshopId(query.publisher)) throw new WorkshopAnswerError('not a publisher id');
    parts.push(`publisher=${query.publisher}`);
  }
  if (query.sort !== undefined && query.sort !== DEFAULT_WORKSHOP_SORT) {
    if (!WORKSHOP_SORTS.includes(query.sort)) throw new WorkshopAnswerError('unknown sort');
    parts.push(`sort=${query.sort}`);
  }
  if (query.page !== undefined && query.page !== 1) {
    if (!wholeNumber(query.page, 1, 1000))
      throw new WorkshopAnswerError('the page must be a whole number from 1 to 1000');
    parts.push(`page=${query.page}`);
  }
  return parts.length > 0 ? `/tanks?${parts.join('&')}` : '/tanks';
}

/** The path of a tank, or of one of its versions. */
export function workshopTankPath(id: string, version?: number): string {
  if (!isWorkshopId(id)) throw new WorkshopAnswerError('not a tank id');
  if (version === undefined) return `/tanks/${id}`;
  if (!wholeNumber(version, 1, 999_999_999)) throw new WorkshopAnswerError('not a version number');
  return `/tanks/${id}/versions/${version}`;
}

const PACK_WEEK = /^\d{4}-\d{2}-\d{2}$/;

/** Whether the text is a real calendar date in the form a pack is addressed by (`2026-12-04`). */
export function isPackWeek(week: unknown): week is string {
  if (typeof week !== 'string' || !PACK_WEEK.test(week)) return false;
  const date = new Date(`${week}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === week;
}

/** The path of the list of weekly packs, the newest first. */
export const WORKSHOP_PACKS_PATH = '/packs';

/** The path of one weekly pack, by its date. */
export function workshopPackPath(week: string): string {
  if (!isPackWeek(week)) throw new WorkshopAnswerError('a pack is addressed by a date');
  return `/packs/${week}`;
}

/** The path of a publisher's page data (`GET /publishers/<id>`; the name part is ignored there). */
export function workshopPublisherPath(id: string): string {
  if (!isWorkshopId(id)) throw new WorkshopAnswerError('not a publisher id');
  return `/publishers/${id}`;
}

/**
 * The most tanks one "which still exist" request names (UNCONFIRMED: the server's own limit, which
 * refuses more). A longer list is asked in several requests.
 */
export const EXISTS_MAX_IDS = 100;

/** The path that asks which of these tanks still exist (once each, at most `EXISTS_MAX_IDS`). */
export function workshopExistsPath(ids: readonly string[]): string {
  const unique = [...new Set(ids)];
  if (unique.length === 0 || unique.length > EXISTS_MAX_IDS)
    throw new WorkshopAnswerError(`ask about 1 to ${EXISTS_MAX_IDS} tanks`);
  if (!unique.every(isWorkshopId)) throw new WorkshopAnswerError('not a tank id');
  return `/exists?tanks=${unique.join(',')}`;
}

// ---- Reading answers -------------------------------------------------------------------------

type Json = Record<string, unknown>;

/** What the workshop says of the tanks asked about: which are there, and their newest versions. */
export interface WorkshopExistence {
  /** The asked ids that name a published tank that is not removed. */
  exist: string[];
  /**
   * The newest version of each of those tanks. A server that does not give it yet (an older one)
   * gives none: nothing is then noted, and nothing else changes.
   */
  latest: ReadonlyMap<string, number>;
  /**
   * The publisher's id of each of those tanks that has a publisher page (a tank of a deleted
   * account has none). A server that does not give it yet gives none: nothing is then filled in.
   */
  publisher: ReadonlyMap<string, string>;
}

/**
 * The answer of "which still exist": the asked ids that do, with the newest version and the
 * publisher's id of each. An answer that names an id that was not asked, or is not a list of ids,
 * or gives a newest version or a publisher for a tank that does not exist, or one that is not a
 * version number or an id, is refused whole: the game drops tanks on this answer, so it must not
 * guess from a half-read one.
 */
export function readWorkshopExists(value: unknown, asked: readonly string[]): WorkshopExistence {
  const answer = record(value, 'the answer');
  const exist = answer.exist;
  if (!Array.isArray(exist)) throw new WorkshopAnswerError('the answer has no list');
  const wanted = new Set(asked);
  const found = new Set<string>();
  for (const id of exist) {
    if (typeof id !== 'string' || !wanted.has(id))
      throw new WorkshopAnswerError('the answer names a tank that was not asked about');
    found.add(id);
  }
  const latest = new Map<string, number>();
  if (answer.latest !== undefined) {
    for (const [id, version] of Object.entries(record(answer.latest, 'the newest versions'))) {
      if (!found.has(id))
        throw new WorkshopAnswerError('the answer gives a newest version for a tank not named');
      if (!wholeNumber(version, 1, 999_999_999))
        throw new WorkshopAnswerError('a newest version is not a version number');
      latest.set(id, version);
    }
  }
  const publisher = new Map<string, string>();
  if (answer.publisher !== undefined) {
    for (const [id, owner] of Object.entries(record(answer.publisher, 'the publishers'))) {
      if (!found.has(id))
        throw new WorkshopAnswerError('the answer gives a publisher for a tank not named');
      if (typeof owner !== 'string' || !isWorkshopId(owner))
        throw new WorkshopAnswerError('a publisher is not an id');
      publisher.set(id, owner);
    }
  }
  return { exist: [...found], latest, publisher };
}
const record = (value: unknown, what: string): Json => {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new WorkshopAnswerError(`${what} is not an object`);
  return value as Json;
};
const text = (value: unknown, what: string, max = 100_000): string => {
  if (typeof value !== 'string' || value.length > max)
    throw new WorkshopAnswerError(`${what} is not text`);
  return value;
};
const count = (value: unknown, what: string, min = 0): number => {
  if (!wholeNumber(value, min, Number.MAX_SAFE_INTEGER))
    throw new WorkshopAnswerError(`${what} is not a whole number`);
  return value;
};
const flag = (value: unknown, what: string): boolean => {
  if (typeof value !== 'boolean') throw new WorkshopAnswerError(`${what} is not true or false`);
  return value;
};
const orNull = <T>(value: unknown, read: (v: unknown) => T): T | null =>
  value === null ? null : read(value);

function readPublisher(value: unknown): WorkshopPublisher {
  const o = record(value, 'the publisher');
  // No handle limit of its own: a long handle must not make every page that shows it unusable.
  const handle = orNull(o.handle, (h) => text(h, 'the handle', 1000)),
    id = orNull(o.id, (v) => {
      if (!isWorkshopId(v)) throw new WorkshopAnswerError('a publisher id is not an id');
      return v;
    });
  // A deleted account has neither: a page needs both, and a half publisher is no publisher.
  if ((handle === null) !== (id === null))
    throw new WorkshopAnswerError('the publisher has a handle or an id, not one of them');
  return { id, handle };
}
function readUses(value: unknown): WorkshopUses {
  const o = record(value, 'the uses');
  return { total: count(o.total, 'the total uses'), recent: count(o.recent, 'the recent uses') };
}
const readId = (value: unknown): string => {
  if (!isWorkshopId(value)) throw new WorkshopAnswerError('a tank id is not an id');
  return value;
};
const readCode = (value: unknown): string => text(value, 'a tank code', MAX_CODE_LENGTH);
const readTier = (value: unknown): number => {
  if (!wholeNumber(value, 1, TIER_COUNT)) throw new WorkshopAnswerError('a tier is out of range');
  return value;
};

/**
 * The remix mark of a tank. Like the kept mark, a mark this game cannot read is taken as none: the
 * tank itself is not in doubt, so one odd field never makes a page unusable.
 */
export function readWorkshopRemixOf(value: unknown): WorkshopRemixOf | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const { removed, ...mark } = value as Record<string, unknown>;
  if (!isRemixMark(mark)) return undefined;
  if (mark.kind === 'builtin') return removed === undefined ? mark : undefined;
  if (removed === undefined) return mark;
  return removed === true ? { ...mark, removed: true } : undefined;
}

function readCard(value: unknown): WorkshopCard {
  const o = record(value, 'a card');
  const remixOf = readWorkshopRemixOf(o.remixOf);
  return {
    id: readId(o.id),
    name: text(o.name, 'a name'),
    publisher: readPublisher(o.publisher),
    version: count(o.version, 'a version', 1),
    code: readCode(o.code),
    tier: readTier(o.tier),
    fromLevel: orNull(o.fromLevel, (v) => count(v, 'a level')),
    usableAsEnemy: flag(o.usableAsEnemy, 'the enemy mark'),
    usableByPlayer: flag(o.usableByPlayer, 'the player mark'),
    uses: readUses(o.uses),
    createdAt: count(o.createdAt, 'a time'),
    updatedAt: count(o.updatedAt, 'a time'),
    ...(remixOf ? { remixOf } : {}),
  };
}

/** A page is at most this many cards, whatever the server says: the game never holds more. */
const MAX_CARDS = 100;

export function readWorkshopPage(value: unknown): WorkshopPage {
  const o = record(value, 'the list');
  if (!Array.isArray(o.items) || o.items.length > MAX_CARDS)
    throw new WorkshopAnswerError('the cards are not a list of a usable length');
  return {
    page: count(o.page, 'the page', 1),
    pageSize: count(o.pageSize, 'the page size', 1),
    total: count(o.total, 'the total'),
    hasMore: flag(o.hasMore, 'hasMore'),
    items: o.items.map(readCard),
  };
}

export function readWorkshopPublisher(value: unknown): WorkshopPublisherPage {
  const o = record(value, 'the publisher');
  const totals = record(o.totals, 'the totals');
  const id = o.id;
  if (!isWorkshopId(id)) throw new WorkshopAnswerError('a publisher id is not an id');
  return {
    id,
    handle: text(o.handle, 'the handle', 1000),
    totals: {
      tanks: count(totals.tanks, 'the tank total'),
      uses: count(totals.uses, 'the use total'),
    },
  };
}

function readSummary(value: unknown): WorkshopVersionSummary {
  const o = record(value, 'a version');
  return {
    version: count(o.version, 'a version', 1),
    changeNote: orNull(o.changeNote, (v) => text(v, 'a change note')),
    publishedAt: count(o.publishedAt, 'a time'),
    tier: readTier(o.tier),
    usableAsEnemy: flag(o.usableAsEnemy, 'the enemy mark'),
    usableByPlayer: flag(o.usableByPlayer, 'the player mark'),
  };
}

/** A tank has few versions in practice; this only stops an answer that is absurdly long. */
const MAX_VERSIONS = 10_000;

export function readWorkshopTank(value: unknown): WorkshopTank {
  const o = record(value, 'the tank');
  const version = record(o.version, 'the version');
  if (!Array.isArray(o.versions) || o.versions.length > MAX_VERSIONS)
    throw new WorkshopAnswerError('the versions are not a list of a usable length');
  const remixOf = readWorkshopRemixOf(o.remixOf);
  return {
    id: readId(o.id),
    name: text(o.name, 'a name'),
    publisher: readPublisher(o.publisher),
    latestVersion: count(o.latestVersion, 'the latest version', 1),
    uses: readUses(o.uses),
    createdAt: count(o.createdAt, 'a time'),
    updatedAt: count(o.updatedAt, 'a time'),
    version: {
      ...readSummary(version),
      code: readCode(version.code),
      fromLevel: orNull(version.fromLevel, (v) => count(v, 'a level')),
      stats: version.stats ?? null,
      statsVersion: count(version.statsVersion, 'the stats version'),
    },
    versions: o.versions.map(readSummary),
    ...(remixOf ? { remixOf } : {}),
  };
}

/** The most packs a list is read for, and the most tanks one pack is read with (an absurd answer stops). */
const MAX_PACKS = 5000;
const MAX_PACK_TANKS = 1000;
const readWeek = (value: unknown): string => {
  if (!isPackWeek(value)) throw new WorkshopAnswerError('a pack week is not a date');
  return value;
};

/** The list of packs, the newest first as the server sends it; one week once. */
export function readWorkshopPackList(value: unknown): WorkshopPackSummary[] {
  const o = record(value, 'the list of packs');
  if (!Array.isArray(o.items) || o.items.length > MAX_PACKS)
    throw new WorkshopAnswerError('the packs are not a list of a usable length');
  const seen = new Set<string>();
  const packs: WorkshopPackSummary[] = [];
  for (const entry of o.items) {
    const item = record(entry, 'a pack');
    const week = readWeek(item.week);
    if (seen.has(week)) continue;
    seen.add(week);
    packs.push({
      week,
      perTier: count(item.perTier, 'the tanks per tier', 1),
      builtAt: count(item.builtAt, 'a time'),
      tanks: count(item.tanks, 'the tank count'),
    });
  }
  return packs;
}

/** The largest time a Date can hold; a build time past it cannot be written out. */
const MAX_DATE_MS = 8.64e15;
const readBuiltAt = (value: unknown): number => {
  const at = count(value, 'a time');
  if (at > MAX_DATE_MS) throw new WorkshopAnswerError('a time is out of range');
  return at;
};

/** One pack. The tiers come in order and once each, their tanks by rank; any other shape is refused. */
export function readWorkshopPack(value: unknown): WorkshopPack {
  const o = record(value, 'the pack');
  if (!Array.isArray(o.tiers) || o.tiers.length > TIER_COUNT)
    throw new WorkshopAnswerError('the tiers are not a list of a usable length');
  let total = 0;
  let lastTier = 0;
  const seen = new Set<string>();
  const tiers = o.tiers.map((entry): WorkshopPackTier => {
    const tier = record(entry, 'a tier');
    const number = readTier(tier.tier);
    if (number <= lastTier) throw new WorkshopAnswerError('the tiers are not in order');
    lastTier = number;
    if (!Array.isArray(tier.tanks)) throw new WorkshopAnswerError('a tier has no list of tanks');
    total += tier.tanks.length;
    if (total > MAX_PACK_TANKS) throw new WorkshopAnswerError('the pack holds too many tanks');
    let lastRank = 0;
    return {
      tier: number,
      tanks: tier.tanks.map((raw): WorkshopPackTank => {
        const tank = record(raw, 'a pack tank');
        const rank = count(tank.rank, 'a rank', 1);
        if (rank <= lastRank) throw new WorkshopAnswerError('the ranks are not in order');
        lastRank = rank;
        const id = readId(tank.id);
        // A tank is in a pack once: a second place for it would be a pack the page cannot draw.
        if (seen.has(id)) throw new WorkshopAnswerError('a tank is in the pack twice');
        seen.add(id);
        return {
          rank,
          id,
          version: count(tank.version, 'a version', 1),
          name: text(tank.name, 'a name'),
          publisher: readPublisher(tank.publisher),
          code: readCode(tank.code),
        };
      }),
    };
  });
  return {
    week: readWeek(o.week),
    perTier: count(o.perTier, 'the tanks per tier', 1),
    builtAt: readBuiltAt(o.builtAt),
    tiers,
  };
}
