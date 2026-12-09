import { resolveConflict } from './library-sync';

/**
 * The subscription sync (decision 185): when a player is logged in, the subscriptions of the
 * profile and the subscriptions of the account are kept in step by themselves, at the same moments
 * and by the same rules as the own tanks (`library-sync.ts`, decision 168). This file is the pure
 * part: what a pass has to do, given what the two sides hold and what they held when they last
 * agreed. Nothing here reads a clock, the network or the screen.
 *
 * The rules are the own tanks' rules, with the tank's id for its identity (a subscription is a
 * workshop tank, so no tank is matched by its code, and a tank is on a device once):
 *
 * 1. **A link** remembers what both sides held when they last agreed, so "changed" always means
 *    "differs from what was agreed".
 * 2. **One side changed** (or deleted the tank): the other side follows.
 * 3. **Both sides changed**: `resolveConflict` decides (the same UNCONFIRMED rule: the newest
 *    change wins when it is clearly newer than the other). UNCONFIRMED adaptation: where own tanks
 *    keep both copies, a subscription has no second copy to keep (the tank is held once), so a
 *    change that cannot be told from the other by its time goes to the account's side. Nothing is
 *    lost for good by it: the version and the "newer version seen" mark are picked again with one
 *    press.
 * 4. **A delete against a change** keeps the changed one, and a pass that could not read the
 *    account does nothing at all. UNCONFIRMED adaptation: own tanks do not follow the delete of
 *    every tank at once (an account that answers with nothing may have lost them); subscriptions
 *    do, because leaving a pack with nothing kept is exactly that, and a subscription is one press
 *    away.
 *
 * What a subscription holds that is worth syncing is the version held, the newest version seen and
 * the weekly pack's date (the held pack is the subscriptions that carry one; the "keep" ticks are
 * not stored, only their effect on these). The code, the name and the figures come from the
 * workshop, so they are never synced.
 */

/** What a subscription holds that the account keeps. */
export interface SubState {
  version: number;
  seenVersion: number;
  /** The date of the weekly pack the tank came in with, or null for a tank the player chose. */
  pack: string | null;
}

/** A device's memory of one account's subscriptions: what both sides held, by workshop tank id. */
export interface SubRecord {
  /** The account these belong to: another login starts again from nothing. */
  account: string;
  agreed: Record<string, SubState>;
}

export interface LocalSub {
  id: string;
  state: SubState;
  /** When it was last changed or added (milliseconds), from the profile's library stamps; 0 when unknown. */
  changedAt: number;
}

export interface RemoteSub {
  id: string;
  state: SubState;
  /** When it was last changed (the server's `changedAt`). */
  changedAt: number;
}

export const sameState = (a: SubState, b: SubState): boolean =>
  a.version === b.version && a.seenVersion === b.seenVersion && a.pack === b.pack;

export type SubOp =
  /** The same on both sides: only the memory is made (or made again). */
  | { kind: 'link'; id: string }
  /** The device's subscription is new or changed: the account takes it. */
  | { kind: 'push'; id: string }
  /** The device's subscription was deleted: the account's goes. */
  | { kind: 'push-delete'; id: string }
  /** The account's subscription is new or changed: the device takes it (it is added when it has none). */
  | { kind: 'pull'; id: string }
  /** The account's subscription was deleted: the device's goes. */
  | { kind: 'pull-delete'; id: string }
  /** Gone on both sides: the memory is forgotten. */
  | { kind: 'unlink'; id: string };

export interface SubPlanInput {
  record: SubRecord;
  locals: readonly LocalSub[];
  remotes: readonly RemoteSub[];
}

/** What a pass has to do, in the order to do it. */
export function planSubscriptionSync({ record, locals, remotes }: SubPlanInput): SubOp[] {
  const ops: SubOp[] = [];
  const localById = new Map(locals.map((held) => [held.id, held]));
  const remoteById = new Map(remotes.map((held) => [held.id, held]));

  /** Both sides hold it and they differ: the newer change wins, a tie goes to the account. */
  const conflict = (local: LocalSub, remote: RemoteSub): SubOp => {
    const winner = resolveConflict(local.changedAt, remote.changedAt);
    return { kind: winner === 'local' ? 'push' : 'pull', id: local.id };
  };

  for (const [id, agreed] of Object.entries(record.agreed)) {
    const local = localById.get(id);
    const remote = remoteById.get(id);
    if (!local && !remote) {
      ops.push({ kind: 'unlink', id });
    } else if (local && !remote) {
      // Deleted in the account. Unchanged here: the delete is followed. Changed here: kept, and
      // put in the account again.
      if (sameState(local.state, agreed)) ops.push({ kind: 'pull-delete', id });
      else ops.push({ kind: 'push', id });
    } else if (!local && remote) {
      // Deleted here. Unchanged in the account: the delete is followed there. Changed: kept.
      if (sameState(remote.state, agreed)) ops.push({ kind: 'push-delete', id });
      else ops.push({ kind: 'pull', id });
    } else if (local && remote) {
      const localChanged = !sameState(local.state, agreed);
      const remoteChanged = !sameState(remote.state, agreed);
      if (!localChanged && !remoteChanged) continue;
      if (localChanged && !remoteChanged) ops.push({ kind: 'push', id });
      else if (!localChanged) ops.push({ kind: 'pull', id });
      else if (sameState(local.state, remote.state)) ops.push({ kind: 'link', id });
      else ops.push(conflict(local, remote));
    }
  }

  // UNCONFIRMED adaptation: the own tanks do not follow a delete of every tank (an account that
  // answers with nothing is more likely one that lost them), and a subscription sync that did the
  // same would undo leaving a pack with nothing kept: the other device would put every tank back.
  // A subscription is a reference to a public tank, one press to subscribe to again, so here the
  // account's word is followed, an empty list too.

  // Never agreed: the same on both sides are linked, a different pair is a conflict, the rest are
  // new to the other side.
  for (const local of locals) {
    if (record.agreed[local.id]) continue;
    const remote = remoteById.get(local.id);
    if (!remote) ops.push({ kind: 'push', id: local.id });
    else if (sameState(local.state, remote.state)) ops.push({ kind: 'link', id: local.id });
    else ops.push(conflict(local, remote));
  }
  for (const remote of remotes)
    if (!record.agreed[remote.id] && !localById.has(remote.id))
      ops.push({ kind: 'pull', id: remote.id });
  return ops;
}
