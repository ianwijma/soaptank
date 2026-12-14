/**
 * What a stored profile record must look like, field by field. Pure: the profile service and
 * the `.soapprofile` import share this one validation.
 */
import { DEFAULT_SETTINGS, VOLUME_STEPS } from './constants';
import { DEFAULT_ENEMY_SOURCES, validEnemySources } from './enemy-sources';
import { clampDrawSize } from './draw-size';
import { LEVEL_COUNT, MAX_LEVEL, TIER_COUNT } from './tiers';
import { PROFILE_VERSION } from './profile-upgrade';
import { validLibraryChanged } from './library-order';
import { stripBadRemixMark } from './remix-mark';
import { validPublished } from './published';
import { validSubscriptions } from './subscriptions';
import { MAX_CODE_LENGTH, isBuildCode } from './tank-code-v2';
import { validHotkey, canonicalHotkey, validPadCode } from './hotkeys';
import { HOTKEYS, padSetting, unsetKeysNotice } from './settings-screen';
import type { Profile, Settings, TankDesign, TankPart } from './types';
import { PART_BY_ID, AVATARS, ENEMIES, BOSSES } from '../data/catalog';
import { normalizeDesign } from '../simulation/design-stats';

/** IDs of the built-in tanks; a saved tank with another ID is the player's own. */
export const BUILTIN_TANK_IDS: ReadonlySet<string> = new Set(
  [...AVATARS, ...ENEMIES, ...BOSSES].map((tank) => tank.id),
);

/** The most own tanks a profile keeps: a stored library is cut to this many when it is read. */
export const OWN_TANKS_MAX = 200;

/** The longest name a stored tank design has. */
export const OWN_NAME_MAX = 100;

/** The name of a new profile and of an upgraded one that had none. */
export const DEFAULT_PROFILE_NAME = 'Player';
export const PROFILE_NAME_MAX = 40;

export function defaultProfile(): Profile {
  return {
    version: PROFILE_VERSION,
    id: '',
    name: DEFAULT_PROFILE_NAME,
    lastPlayed: null,
    highestLevel: 0,
    secondaryHelpSeen: false,
    tankViewerHelpSeen: false,
    creatorHelpSeen: false,
    unsetKeysNoticeDismissed: false,
    progression: [],
    tanks: [],
    enemySources: { ...DEFAULT_ENEMY_SOURCES, sources: [] },
    settings: { ...DEFAULT_SETTINGS },
    achievements: [],
    favoriteTanks: [],
    subscriptions: [],
    libraryChanged: {},
    published: [],
    nextTankId: 10000001,
  };
}

/** The most favorites a profile keeps; more than a profile holds tanks, built-in ones included. */
export const FAVORITE_TANKS_MAX = 300;

/**
 * A stored list of favorite tank ids: non-empty strings, once each, at most 300. A tank's id has
 * no length limit in `validateDesign`, so none is put on a favorite (a valid tank can be marked).
 */
export function validFavorites(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  for (const id of value) if (typeof id === 'string' && id.length >= 1) seen.add(id);
  return [...seen].slice(0, FAVORITE_TANKS_MAX);
}

/**
 * The profile with a tank marked or unmarked as a favorite. A new favorite goes last; at the limit
 * it is refused (the profile comes back unchanged).
 */
export function setFavorite(profile: Profile, tankId: string, favorite: boolean): Profile {
  const has = profile.favoriteTanks.includes(tankId);
  if (favorite === has) return profile;
  if (!favorite)
    return { ...profile, favoriteTanks: profile.favoriteTanks.filter((id) => id !== tankId) };
  if (!tankId || profile.favoriteTanks.length >= FAVORITE_TANKS_MAX) return profile;
  return { ...profile, favoriteTanks: [...profile.favoriteTanks, tankId] };
}

/**
 * The code a design came from: the new code (its shape only; a stored design keeps its own parts),
 * or, from a design file of an older version, the old hex text. The profile upgrade turns every
 * old one in a stored profile into the new code.
 */
function validSourceCode(code: unknown): boolean {
  if (typeof code !== 'string') return false;
  if (isBuildCode(code)) return code.length <= MAX_CODE_LENGTH;
  return code.length <= 200000 && /^([a-f0-9]{3})(?:[a-f0-9]{32})+([a-f0-9]{3})$/i.test(code);
}

/** The kept mark of a tank (decisions 208, 210): a maker's name and a build identity. */
function validKeptMark(mark: unknown): boolean {
  if (!mark || typeof mark !== 'object') return false;
  const { maker, build } = mark as Record<string, unknown>;
  return (
    typeof maker === 'string' &&
    maker !== '' &&
    maker.length <= 400 &&
    typeof build === 'string' &&
    /^[0-9a-f]{32}$/.test(build)
  );
}

export function validateDesign(value: unknown): value is TankDesign {
  if (!value || typeof value !== 'object') return false;
  const t = value as TankDesign;
  return (
    (t.sourceCode === undefined || validSourceCode(t.sourceCode)) &&
    (t.keptFrom === undefined || validKeptMark(t.keptFrom)) &&
    typeof t.name === 'string' &&
    t.name.length <= OWN_NAME_MAX &&
    typeof t.id === 'string' &&
    typeof t.author === 'string' &&
    typeof t.avatar === 'boolean' &&
    Number.isInteger(t.classId) &&
    t.classId >= 1 &&
    t.classId <= TIER_COUNT &&
    Number.isFinite(t.life) &&
    t.life > 0 &&
    t.life <= 100000 &&
    Number.isFinite(t.speed) &&
    t.speed >= 0 &&
    t.speed <= 4 &&
    Number.isFinite(t.reward) &&
    t.reward >= 0 &&
    t.reward <= 10000 &&
    Array.isArray(t.parts) &&
    t.parts.length > 0 &&
    t.parts.length <= 400 &&
    t.parts.every(
      (p: TankPart) =>
        p &&
        typeof p.key === 'string' &&
        PART_BY_ID.has(p.type) &&
        [p.x, p.y, p.rotation, p.scale, p.radius].every(Number.isFinite) &&
        Math.abs(p.x) <= 2000 &&
        Math.abs(p.y) <= 2000 &&
        p.scale > 0 &&
        p.scale <= 3 &&
        p.radius > 0 &&
        // A hit size is 100 to 500 % of the art, so the hit circle may be five times the old limit.
        (p.hit === undefined
          ? p.radius <= 200
          : Number.isFinite(p.hit) && p.hit >= 1 && p.hit <= 5 && p.radius <= 200 * p.hit),
    )
  );
}

export function validateSettings(value: unknown): Settings {
  const d = { ...DEFAULT_SETTINGS } as Settings;
  if (!value || typeof value !== 'object') return d;
  const s = value as Settings;
  if (Number.isFinite(s.drawSize)) d.drawSize = clampDrawSize(s.drawSize!);
  for (const key of ['shake', 'efficient', 'swapSticks', 'aimAssist'] as const)
    if (typeof s[key] === 'boolean') d[key] = s[key];
  // Missing or unknown (a profile from before the setting): the default look. A stored look is kept.
  if (s.look === 'classic' || s.look === 'new') d.look = s.look;
  // Not a boolean: null, follow the device.
  d.reducedMotion = typeof s.reducedMotion === 'boolean' ? s.reducedMotion : null;
  for (const key of ['soundVolume', 'musicVolume'] as const)
    if (Number.isFinite(s[key]))
      d[key] = Math.round(Math.min(1, Math.max(0, s[key])) * VOLUME_STEPS) / VOLUME_STEPS;
  // The empty string is an action with no key ("not set").
  for (const [key] of HOTKEYS) {
    if (s[key] === '') d[key] = '';
    else if (validHotkey(s[key])) d[key] = canonicalHotkey(s[key]);
  }
  // A stored or imported profile may hold what the settings screen refuses. Escape is taken off
  // its action, and of two actions on one key the one listed first keeps it.
  const taken = new Set<string>();
  for (const [key] of HOTKEYS) {
    if (d[key] === 'Escape' || taken.has(d[key])) d[key] = '';
    else taken.add(d[key]);
  }
  // The pad's buttons clash only among themselves, by the same rule.
  const held = new Set<string>();
  for (const [action] of HOTKEYS) {
    const key = padSetting(action);
    if (s[key] === '' || validPadCode(s[key])) d[key] = s[key];
    if (held.has(d[key])) d[key] = '';
    else if (d[key]) held.add(d[key]);
  }
  return d;
}

export function restoreSettings(value: unknown): Settings {
  return { ...validateSettings(value), efficient: false };
}

/** A name is trimmed and 1 to 40 characters; anything else is the default name. */
export function validName(value: unknown): string {
  if (typeof value !== 'string') return DEFAULT_PROFILE_NAME;
  const name = value.trim();
  return name.length >= 1 && name.length <= PROFILE_NAME_MAX ? name : DEFAULT_PROFILE_NAME;
}

/**
 * A name the player typed (the account window's "Your name"): trimmed, 1 to 40 characters. Null
 * when it is not one, so the caller can say so instead of storing the default name (`validName`).
 */
export function typedProfileName(value: string): string | null {
  const name = value.trim();
  return name.length >= 1 && name.length <= PROFILE_NAME_MAX ? name : null;
}

/** The level a progression history has reached: its length minus 1, between 0 and `MAX_LEVEL`. */
export function levelOfProgression(progression: readonly unknown[]): number {
  return Math.min(MAX_LEVEL, Math.max(0, progression.length - 1));
}

/**
 * The highest level of a stored record: the stored number if it is an integer from 0 to
 * `MAX_LEVEL`, else (a record from before the field existed) what the progression shows. Never
 * lower than the progression shows, so the number can only be at least what is known to be true.
 */
export function validHighestLevel(value: unknown, progression: readonly unknown[]): number {
  const reached = levelOfProgression(progression);
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_LEVEL
    ? Math.max(value as number, reached)
    : reached;
}

/**
 * The profile after its progression history changed (a level was reached, or a fresh run began):
 * the history is replaced, `highestLevel` is raised to what it shows and is never lowered.
 */
export function recordProgression(profile: Profile, progression: TankDesign[]): Profile {
  return {
    ...profile,
    progression,
    highestLevel: Math.max(profile.highestLevel, levelOfProgression(progression)),
  };
}

/**
 * The profile once a run's level goes up to `level` (before its tank is chosen): `highestLevel` is
 * raised to it (capped at `MAX_LEVEL`) and never lowered; nothing else changes.
 */
export function recordLevelReached(profile: Profile, level: number): Profile {
  const reached = Math.min(MAX_LEVEL, Math.max(0, Math.floor(level)));
  return reached > profile.highestLevel ? { ...profile, highestLevel: reached } : profile;
}

export const PROFILE_ID_MAX = 64;

/** An id is a string of 1 to 64 characters; anything else counts as missing (the empty string). */
export function validId(value: unknown): string {
  return typeof value === 'string' && value.length >= 1 && value.length <= PROFILE_ID_MAX
    ? value
    : '';
}

/**
 * Turns an upgraded stored record into a `Profile`, field by field. Every field that is missing
 * or wrong falls back to its default. `version` is the version the record was upgraded to. Every
 * saved tank and progression entry comes out normalised (`normalizeDesign`): the stored tier and
 * speed of a tank that never passed through the creator are replaced by the calculated ones.
 */
export function validateProfile(record: Record<string, unknown>, version: number): Profile {
  const p = record as Partial<Profile>;
  const progression = Array.isArray(p.progression)
    ? p.progression
        .map(stripBadRemixMark)
        .filter(validateDesign)
        .slice(0, LEVEL_COUNT)
        .map(normalizeDesign)
    : [];
  const settings = restoreSettings(p.settings);
  const tanks = Array.isArray(p.tanks)
    ? p.tanks
        .map(stripBadRemixMark)
        .filter(validateDesign)
        .slice(0, OWN_TANKS_MAX)
        .map(normalizeDesign)
    : [];
  const subscriptions = validSubscriptions(p.subscriptions);
  return {
    ...defaultProfile(),
    // The version the record was upgraded to, so a save does not write an older number.
    version,
    id: validId(p.id),
    name: validName(p.name),
    lastPlayed:
      typeof p.lastPlayed === 'number' && Number.isFinite(p.lastPlayed) ? p.lastPlayed : null,
    highestLevel: validHighestLevel(p.highestLevel, progression),
    secondaryHelpSeen: p.secondaryHelpSeen === true,
    tankViewerHelpSeen: p.tankViewerHelpSeen === true,
    creatorHelpSeen: p.creatorHelpSeen === true,
    // With every action on a key there is nothing a dismissal could still be about.
    unsetKeysNoticeDismissed: p.unsetKeysNoticeDismissed === true && !!unsetKeysNotice(settings),
    settings,
    tanks,
    progression,
    enemySources: validEnemySources(p.enemySources),
    achievements: Array.isArray(p.achievements)
      ? p.achievements.filter((n) => typeof n === 'string').slice(0, 30)
      : [],
    favoriteTanks: validFavorites(p.favoriteTanks),
    subscriptions,
    // Only the times of entries the library still has: a tank deleted since leaves none behind.
    libraryChanged: validLibraryChanged(p.libraryChanged, tanks, subscriptions),
    published: validPublished(p.published, tanks),
    nextTankId: Number.isSafeInteger(p.nextTankId) ? p.nextTankId! : 10000001,
  };
}

/** The record that is stored and exported. The efficiency flag is session-only. */
export function profileRecord(profile: Profile): Profile {
  return { ...profile, settings: { ...profile.settings, efficient: false } };
}
