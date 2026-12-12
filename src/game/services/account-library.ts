import type { LibraryTank } from '../core/account-api';
import { takeLibraryId } from '../core/library-id';
import { ownKey, stampLibrary } from '../core/library-order';
import { OWN_NAME_MAX, OWN_TANKS_MAX } from '../core/profile-validation';
import { decodeBuildCode } from '../core/tank-code-v2';
import type { Profile, TankDesign } from '../core/types';
import { difficulty } from '../data/catalog';
import { savedTankName } from '../simulation/editor-save';
import { AccountError, type AccountClient } from './account-client';
import { designFromBuild } from './tank-code-build';
import { encodeTankCode } from './tank-code';

/**
 * The account library in the game (plan, workstream G, "Library"; decisions 14, 81): private tanks
 * that follow the account to other devices. The game keeps no second copy of them: this is what
 * moves a tank between a profile slot and the account, in both directions, and only when the
 * player asks. Nothing here runs by itself, and a failure never touches what the device holds.
 */

export interface UploadItem {
  /** The name it gets in the account (the placeholder name the player may have changed). */
  name: string;
  tank: TankDesign;
}

export interface UploadResult {
  /** How many tanks the account holds now from this call. */
  done: number;
  /** The tanks that did not go, each with the reason in words. */
  failed: { name: string; message: string; index: number }[];
  /** True when the call stopped early (the workshop could not be reached, the account is full). */
  stopped: boolean;
}

/** What a failed upload says, for the player. */
function reasonOf(error: unknown): { message: string; stop: boolean } {
  if (error instanceof AccountError) {
    if (error.code === 'library_full')
      return { message: 'Your account library is full.', stop: true };
    if (error.kind === 'unreachable' || error.kind === 'off' || error.kind === 'server')
      return { message: 'The workshop cannot be reached right now.', stop: true };
    if (error.kind === 'not-logged-in')
      return { message: 'You are not logged in any more.', stop: true };
    // A limit on how fast tanks may be sent: the next ones would be turned away the same way.
    if (error.status === 429) return { message: error.message, stop: true };
    return { message: error.message, stop: false };
  }
  return {
    message: error instanceof Error ? error.message : 'This tank cannot be sent.',
    stop: false,
  };
}

/**
 * Sends the tanks to the account library one after the other, in order. A tank that cannot be
 * encoded or is refused is listed and the rest go on; when the workshop cannot be reached, the
 * account is full or the login ended, the call stops, and everything not yet sent is listed as
 * not sent with that reason.
 */
export async function uploadTanks(
  client: Pick<AccountClient, 'library'>,
  items: readonly UploadItem[],
  onProgress?: (sent: number, total: number) => void,
): Promise<UploadResult> {
  const result: UploadResult = { done: 0, failed: [], stopped: false };
  for (const [index, item] of items.entries()) {
    const name = item.name.trim() || item.tank.name;
    try {
      const code = await encodeTankCode(item.tank);
      await client.library.add({
        name,
        code,
        ...(item.tank.keptFrom ? { kept: item.tank.keptFrom } : {}),
        ...(item.tank.remixOf ? { remixOf: item.tank.remixOf } : {}),
      });
      result.done += 1;
    } catch (error) {
      const { message, stop } = reasonOf(error);
      result.failed.push({ name, message, index });
      if (stop) {
        result.stopped = true;
        for (const [at, rest] of items.slice(index + 1).entries())
          result.failed.push({
            name: rest.name.trim() || rest.tank.name,
            message,
            index: index + 1 + at,
          });
        onProgress?.(items.length, items.length);
        return result;
      }
    }
    onProgress?.(index + 1, items.length);
  }
  return result;
}

/** An account tank as a design to draw (null when this version of the game cannot read it). */
export function accountTankDesign(held: LibraryTank): TankDesign | null {
  try {
    const design = designFromBuild(decodeBuildCode(held.code), held.code);
    return {
      ...design,
      name: held.name,
      id: `account-${held.id}`,
      // A tank kept from a removed workshop tank keeps its maker as its author (decision 208).
      ...(held.kept ? { keptFrom: held.kept, author: held.kept.maker } : {}),
      ...(held.remixOf ? { remixOf: held.remixOf } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * The name a tank coming into the library is given (decision 224: trimmed, however it arrives):
 * the spaces at its start and end removed, cut to what a tank of the profile may be called, never
 * in the middle of a character, and trimmed again where the cut left a space at the end.
 */
export function cutName(name: string): string {
  const text = savedTankName(name);
  let cut = text.slice(0, OWN_NAME_MAX);
  // A pair of UTF-16 units that was cut in half leaves a lone first half at the end.
  const last = cut.charCodeAt(cut.length - 1);
  if (cut.length < text.length && last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1);
  return savedTankName(cut);
}

export type CopyAccountTank =
  /** An own tank now in the profile's library; the account keeps its own. */
  | { status: 'copied'; profile: Profile; tank: TankDesign }
  /** The profile holds as many own tanks as it keeps. */
  | { status: 'full'; profile: Profile }
  /** The code cannot be read by this version of the game. */
  | { status: 'unreadable'; profile: Profile };

/**
 * "Copy to this device": an own, editable tank of the profile made from an account tank, with a
 * new library id and the profile's name as author (decision 157). The account keeps its own
 * tank; each press makes one more copy. The code stays on it, so a copy that is not changed keeps
 * its role marks.
 */
export function copyAccountTank(profile: Profile, held: LibraryTank, now: number): CopyAccountTank {
  if (profile.tanks.length >= OWN_TANKS_MAX) return { status: 'full', profile };
  const design = accountTankDesign(held);
  if (!design) return { status: 'unreadable', profile };
  const taken = takeLibraryId(profile);
  const tank: TankDesign = {
    ...design,
    name: cutName(held.name),
    // The player's name, but never for a tank kept from a removed workshop tank: its maker stays
    // its author (decision 208).
    author: design.keptFrom ? design.author : profile.name,
    id: taken.id,
    difficulty: difficulty(design),
  };
  return {
    status: 'copied',
    tank,
    profile: stampLibrary(
      { ...profile, tanks: [...profile.tanks, tank], nextTankId: taken.nextTankId },
      ownKey(tank.id),
      now,
    ),
  };
}
