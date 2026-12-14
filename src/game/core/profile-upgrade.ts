/**
 * Step-by-step upgrades of a stored profile. Pure: no storage, no browser code, so the
 * profile service and a later whole-profile import can share it.
 */

import { canonicalBuild, marksOfDesign } from './tank-build';
import { encodeBuildCode, isBuildCode } from './tank-code-v2';
import type { TankPart } from './types';

/** The profile version this game writes. The storage key keeps `.v1` whatever this is. */
export const PROFILE_VERSION = 13;

/** Turns a stored profile of version N into version N + 1. Never mutates its input. */
export type ProfileUpgradeStep = (stored: Record<string, unknown>) => Record<string, unknown>;

/** Upgrade steps in order: `PROFILE_UPGRADES[0]` is 1 -> 2, `[1]` is 2 -> 3, and so on. */
export const PROFILE_UPGRADES: readonly ProfileUpgradeStep[] = [
  // 1 -> 2: a profile gains a name, the time it was last played and an id. Pure code has no random
  // source, so the id is left empty here and the profile service assigns a fresh one.
  (stored) => ({ ...stored, name: 'Player', lastPlayed: null, id: '' }),
  // 2 -> 3: primary fire, secondary fire and map become bindings, with the defaults left button,
  // Space and M. A default that one of the player's own bindings already holds is not taken: the
  // old binding wins and the new action starts as not set (decided by the maintainer).
  (stored) => {
    const settings = { ...(stored.settings as Record<string, unknown> | null | undefined) };
    const own = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map((key) => settings[key]);
    for (const [key, code] of [
      ['h7', 'Mouse0'],
      ['h8', 'Space'],
      ['h9', 'KeyM'],
    ])
      settings[key] = own.includes(code) ? '' : code;
    return { ...stored, settings };
  },
  // 3 -> 4: the on/off switches for sound effects and music become volumes. A switch that was off
  // is volume 0; one that was on is full volume, which is how the game sounded before.
  (stored) => {
    const { sound, music, ...settings } = {
      ...(stored.settings as Record<string, unknown> | null | undefined),
    };
    return {
      ...stored,
      settings: {
        ...settings,
        soundVolume: sound === false ? 0 : 1,
        musicVolume: music === false ? 0 : 1,
      },
    };
  },
  // 4 -> 5: every action gets a gamepad button of its own binding, with the layout the pad had
  // when it was fixed. The four directions get none: the left stick moves. No older profile has a
  // pad binding that a default could clash with.
  (stored) => ({
    ...stored,
    settings: {
      ...(stored.settings as Record<string, unknown> | null | undefined),
      g1: '',
      g2: '',
      g3: '',
      g4: '',
      g5: 'Pad9',
      g6: 'Pad5',
      g7: 'Pad7',
      g8: 'Pad6',
      g9: 'Pad8',
    },
  }),
  // 5 -> 6: the touch sticks can be swapped. An older profile has them as they were: not swapped.
  (stored) => ({
    ...stored,
    settings: {
      ...(stored.settings as Record<string, unknown> | null | undefined),
      swapSticks: false,
    },
  }),
  // 6 -> 7: aim assist for touch and gamepad gets its off switch, and starts on.
  (stored) => ({
    ...stored,
    settings: {
      ...(stored.settings as Record<string, unknown> | null | undefined),
      aimAssist: true,
    },
  }),
  // 7 -> 8: the profile can mark favorite tanks for the upgrade screen. An older profile has none.
  (stored) => ({ ...stored, favoriteTanks: [] }),
  // 8 -> 9: a stored tank that came from a code holds the new code, not the old one. The new code
  // is made again from the tank's own parts (the profile keeps the parts as they are); a tank the
  // new code cannot hold keeps no code, and is known by its parts alone.
  (stored) => {
    const next = { ...stored };
    for (const key of ['tanks', 'progression'] as const)
      if (Array.isArray(stored[key])) next[key] = withNewCodes(stored[key]);
    return next;
  },
  // 9 -> 10: the profile can subscribe to workshop tanks, and keeps when each library entry was
  // last changed. An older profile has no subscriptions and no times: its tanks count as oldest.
  (stored) => ({ ...stored, subscriptions: [], libraryChanged: {} }),
  // 10 -> 11 (decision 176): the weekly pack became an enemy source of its own, apart from the
  // subscribed tanks (decision 173). A profile that had "Subscribed tanks" ticked gets "Weekly
  // pack" ticked too, once, so its fights do not change; the step never runs again, so a player who
  // unticks it keeps it unticked. A profile without the subscribed source is left as it is. The
  // ids are written out: a step keeps meaning what it meant on the day it was written.
  (stored) => {
    const choice = stored.enemySources as { sources?: unknown } | null | undefined;
    const sources = choice && typeof choice === 'object' ? choice.sources : undefined;
    if (
      !Array.isArray(sources) ||
      !sources.includes('subscribed') ||
      sources.includes('weekly-pack')
    )
      return stored;
    // Room is kept for it: a stored list never held more than 200 ids when this step was written.
    return {
      ...stored,
      enemySources: { ...choice, sources: [...sources.slice(0, 199), 'weekly-pack'] },
    };
  },
  // 11 -> 12: levels 7 and 8 exist: `highestLevel` may reach 8 and the progression holds up to 9
  // entries. Every stored value stays valid as it is, so nothing changes; the version is the mark
  // that keeps an older game from reading a profile that may hold levels it does not know.
  (stored) => stored,
  // 12 -> 13 (decision 171): the look can be chosen in the settings, and the new look is the default
  // (decision 153). A profile saved with the classic look before that choice existed is moved to the
  // new look, once; a classic chosen afterwards is saved at version 13 and kept. Nothing else changes.
  (stored) => {
    const settings = stored.settings as Record<string, unknown> | null | undefined;
    if (!settings || typeof settings !== 'object' || settings.look !== 'classic') return stored;
    return { ...stored, settings: { ...settings, look: 'new' } };
  },
];

/** The new code (`ST2.…`) of a stored design's parts and role, or null when they are no build. */
function newCodeOf(design: Record<string, unknown>): string | null {
  try {
    const parts = design.parts as TankPart[];
    return encodeBuildCode(canonicalBuild(parts, marksOfDesign(design.avatar === true)));
  } catch {
    return null;
  }
}
/** Each stored design that has an old code gets the new one (or none); other values stay as they are. */
function withNewCodes(designs: unknown[]): unknown[] {
  return designs.map((design: unknown) => {
    if (!design || typeof design !== 'object' || Array.isArray(design)) return design;
    const { sourceCode, ...rest } = design as Record<string, unknown>;
    if (typeof sourceCode !== 'string') return design;
    if (isBuildCode(sourceCode)) return design;
    const code = newCodeOf(rest);
    return code === null ? rest : { ...rest, sourceCode: code };
  });
}

export type ProfileUpgrade =
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; reason: 'unreadable' | 'newer' | 'failed'; error?: unknown };

/**
 * Applies every step from the stored version up to `current`, each once, in order. The runner
 * sets `version` after each step. The input is never changed; on any failure nothing is returned
 * but the reason, so the caller still holds the untouched stored data.
 */
export function upgradeProfile(
  stored: unknown,
  steps: readonly ProfileUpgradeStep[] = PROFILE_UPGRADES,
  current: number = PROFILE_VERSION,
): ProfileUpgrade {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored))
    return { ok: false, reason: 'unreadable' };
  // The steps work on a copy, so a step that changes its argument cannot reach the caller's data.
  // The clone throws on input it cannot copy (such as 10,000 nested arrays): that is unreadable.
  let value: Record<string, unknown>;
  try {
    value = structuredClone(stored) as Record<string, unknown>;
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
  const version = value.version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1)
    return { ok: false, reason: 'unreadable' };
  if (version > current) return { ok: false, reason: 'newer' };
  try {
    for (let from = version; from < current; from++) {
      const step = steps[from - 1];
      if (!step) throw new Error(`No profile upgrade from version ${from} to ${from + 1}.`);
      const next = step(value);
      if (!next || typeof next !== 'object' || Array.isArray(next))
        throw new Error(`Profile upgrade from version ${from} did not return an object.`);
      value = { ...next, version: from + 1 };
    }
  } catch (error) {
    return { ok: false, reason: 'failed', error };
  }
  return { ok: true, value };
}
