/**
 * The library sync (decision 168): when a player is logged in, the tanks of the profile and the
 * tanks of the account library are kept in step by themselves. This file is the pure part: what a
 * pass has to do, given what the two sides hold and what they held when they last agreed. Nothing
 * here reads a clock, the network or the screen, so every case is a test.
 *
 * The idea, in four rules:
 *
 * 1. **A link** joins a profile tank and an account tank once they have agreed. It remembers the
 *    name and the code of both sides as they were then (the two sides can write the same tank
 *    differently, for example a name the server cleaned), so "changed" always means "differs from
 *    what was agreed", never "differs from the other side".
 * 2. **One side changed** (or was deleted): the other side follows. A delete is a change.
 * 3. **Both sides changed**: `resolveConflict` decides. UNCONFIRMED (decision 168 asks for "the
 *    newest change of a tank wins"): the newest wins when it is clearly newer; when the two times
 *    are close (the clocks of two devices differ) or cannot be compared, both copies are kept.
 * 4. **A delete against a change** keeps the changed tank (a delete has no time to compare), and a
 *    tank is never dropped for lack of an answer: a pass that could not read the account does
 *    nothing at all.
 *
 * A tank on only one side that was never linked is new: it goes to the other side. Unlinked tanks
 * that are the same on both sides (the same name and code, for example after the import offer)
 * are linked, not copied.
 */

import type { KeptMark, RemixMark } from './types';

/** What one side held when the two last agreed. */
export interface Agreed {
  name: string;
  code: string;
}

export interface SyncLink {
  remoteId: string;
  /** The profile tank as it was when they agreed (its name, and its code as the game writes it). */
  local: Agreed;
  /** The account tank as it was then. */
  remote: Agreed;
}

/** A device's memory of one account's library: the links, by profile tank id. */
export interface SyncRecord {
  /** The account these links belong to: another login starts again from nothing. */
  account: string;
  links: Record<string, SyncLink>;
  /**
   * Profile tanks the player chose not to bring to the account (the import offer's "Not now"): they
   * are never sent, unless the account already holds the same tank. Tanks saved later are not held.
   */
  held?: string[];
}

export interface LocalTank {
  id: string;
  name: string;
  /** The code the game writes for it. */
  code: string;
  /** When it was last changed or added (milliseconds), from the profile's library stamps. */
  changedAt: number;
}

export interface RemoteTank {
  id: string;
  name: string;
  code: string;
  /** When it was added or last changed (the server's `createdAt`). */
  changedAt: number;
  /** The kept mark of a tank kept from a removed workshop tank (decisions 208, 210). */
  kept?: KeptMark;
  /** The remix mark (decisions 69 to 85). */
  remixOf?: RemixMark;
}

/** Two changes closer than this are not told apart: the clocks of two devices differ by more. */
export const SKEW_MS = 2 * 60 * 1000;

export type Winner = 'local' | 'remote' | 'both';

/**
 * UNCONFIRMED conflict rule (decision 168): a tank changed on both sides since the last agreement.
 * The newest change wins when it is newer by more than `SKEW_MS`; otherwise, or when a time is
 * missing (a tank from before the stamps has none), both are kept.
 */
export function resolveConflict(localChangedAt: number, remoteChangedAt: number): Winner {
  if (!(localChangedAt > 0) || !(remoteChangedAt > 0)) return 'both';
  const gap = localChangedAt - remoteChangedAt;
  if (Math.abs(gap) <= SKEW_MS) return 'both';
  return gap > 0 ? 'local' : 'remote';
}

export type SyncOp =
  /** The same on both sides: only the link is made (or made again). */
  | { kind: 'link'; localId: string; remoteId: string }
  /** The profile tank is new (or its account tank was deleted but it changed): add it. */
  | { kind: 'push-add'; localId: string }
  /** The profile tank changed: the account tank takes its name and code. */
  | { kind: 'push-replace'; localId: string; remoteId: string }
  /** The profile tank was deleted: delete the account tank. */
  | { kind: 'push-delete'; localId: string; remoteId: string }
  /** The account tank is new (or its profile tank was deleted but it changed): copy it down. */
  | { kind: 'pull-add'; remoteId: string; localId?: string }
  /** The account tank changed: the profile tank takes its name and code. */
  | { kind: 'pull-replace'; localId: string; remoteId: string }
  /** The account tank was deleted: delete the profile tank. */
  | { kind: 'pull-delete'; localId: string; remoteId: string }
  /** Both changed and neither wins: a copy of the account tank comes down and the profile tank goes up as a new one. */
  | { kind: 'keep-both'; localId: string; remoteId: string }
  /** Gone on both sides: the link is forgotten. */
  | { kind: 'unlink'; localId: string };

export interface PlanInput {
  record: SyncRecord;
  /** Every tank of the profile the sync takes in, as the game writes it. */
  locals: readonly LocalTank[];
  /** The ids of profile tanks the sync cannot write as a code now: neither pushed nor counted as deleted. */
  unreadable?: ReadonlySet<string>;
  remotes: readonly RemoteTank[];
}

const same = (a: Agreed, b: Agreed) => a.name === b.name && a.code === b.code;

/** What a pass has to do, in the order to do it: the links first, then the tanks that are new. */
export function planSync({ record, locals, unreadable, remotes }: PlanInput): SyncOp[] {
  const ops: SyncOp[] = [];
  const localById = new Map(locals.map((tank) => [tank.id, tank]));
  const remoteById = new Map(remotes.map((tank) => [tank.id, tank]));
  const linkedRemotes = new Set<string>();

  for (const [localId, link] of Object.entries(record.links)) {
    const local = localById.get(localId);
    const remote = remoteById.get(link.remoteId);
    const heldHere = local !== undefined || unreadable?.has(localId) === true;
    if (remote) linkedRemotes.add(remote.id);
    if (!heldHere && !remote) {
      ops.push({ kind: 'unlink', localId });
    } else if (heldHere && !remote) {
      // Deleted in the account. Unchanged here: the delete is followed. Changed here (or not
      // readable): the tank is kept and, if it can be written, added again.
      if (local && same(local, link.local))
        ops.push({ kind: 'pull-delete', localId, remoteId: link.remoteId });
      else if (local) ops.push({ kind: 'push-add', localId });
      else ops.push({ kind: 'unlink', localId });
    } else if (!heldHere && remote) {
      // Deleted here. Unchanged in the account: the delete is followed there. Changed: kept.
      if (same(remote, link.remote))
        ops.push({ kind: 'push-delete', localId, remoteId: remote.id });
      else ops.push({ kind: 'pull-add', remoteId: remote.id, localId });
    } else if (local && remote) {
      const localChanged = !same(local, link.local);
      const remoteChanged = !same(remote, link.remote);
      if (!localChanged && !remoteChanged) continue;
      if (localChanged && !remoteChanged)
        ops.push({ kind: 'push-replace', localId, remoteId: remote.id });
      else if (!localChanged) ops.push({ kind: 'pull-replace', localId, remoteId: remote.id });
      else if (same(local, remote)) ops.push({ kind: 'link', localId, remoteId: remote.id });
      else {
        const winner = resolveConflict(local.changedAt, remote.changedAt);
        if (winner === 'local') ops.push({ kind: 'push-replace', localId, remoteId: remote.id });
        else if (winner === 'remote')
          ops.push({ kind: 'pull-replace', localId, remoteId: remote.id });
        else ops.push({ kind: 'keep-both', localId, remoteId: remote.id });
      }
    }
  }

  // An account that answers with no tank at all, while this device had tanks linked to it, is more
  // likely an account that lost its library (or one that was made again) than a player who deleted
  // every tank on another device. In doubt nothing here is deleted: the tanks go up again.
  // (A single linked tank is the player deleting their last one: that delete is followed.)
  if (remotes.length === 0 && Object.keys(record.links).length > 1)
    for (const [at, op] of ops.entries())
      if (op.kind === 'pull-delete') ops[at] = { kind: 'push-add', localId: op.localId };

  // Tanks never linked: the same on both sides are linked, the rest go to the other side.
  const freeRemotes = remotes.filter((tank) => !linkedRemotes.has(tank.id));
  const taken = new Set<string>();
  const held = new Set(record.held ?? []);
  // The same name and code first, then the same code under another name (the import offer gives
  // a tank a placeholder name in the account): either way it is one tank, not two.
  const pairs = new Map<string, string>();
  const unlinked = locals.filter((local) => !record.links[local.id]);
  for (const sameName of [true, false])
    for (const local of unlinked) {
      if (pairs.has(local.id)) continue;
      const match = freeRemotes.find(
        (remote) =>
          !taken.has(remote.id) &&
          remote.code === local.code &&
          (!sameName || remote.name === local.name),
      );
      if (match) {
        taken.add(match.id);
        pairs.set(local.id, match.id);
      }
    }
  for (const local of unlinked) {
    const matched = pairs.get(local.id);
    if (matched !== undefined) ops.push({ kind: 'link', localId: local.id, remoteId: matched });
    // A tank the player chose not to bring to the account (the import offer's "Not now") stays here.
    else if (!held.has(local.id)) ops.push({ kind: 'push-add', localId: local.id });
  }
  for (const remote of freeRemotes)
    if (!taken.has(remote.id)) ops.push({ kind: 'pull-add', remoteId: remote.id });
  return ops;
}
