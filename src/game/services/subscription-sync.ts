import type { AccountSubscription } from '../core/account-api';
import { stampLibrary, subscribedKey } from '../core/library-order';
import {
  planSubscriptionSync,
  sameState,
  type LocalSub,
  type RemoteSub,
  type SubOp,
  type SubRecord,
  type SubState,
} from '../core/subscription-sync';
import {
  SUBSCRIPTIONS_MAX,
  subscribe,
  subscriptionOf,
  unsubscribe,
  type Subscription,
} from '../core/subscriptions';
import type { Profile } from '../core/types';
import { AccountError, type AccountClient } from './account-client';
import type { SyncHost, SyncOutcome, SyncStatus } from './library-sync';
import { WorkshopError, workshop, type WorkshopClient } from './workshop-client';
import { holdKeptNotes } from './kept-notes';
import { checkSubscriptions, keepAndTell } from './workshop-removed';

/**
 * The subscription sync (decision 185), the part that talks: one pass reads the account's
 * subscriptions, asks `planSubscriptionSync` what to do, and does it one step at a time, writing
 * what it learned after every step. It is the own-tank sync's twin (`library-sync.ts`, decision
 * 168) and runs at the same moments: a pass that stops half way loses nothing, a pass that could
 * not read the account changes nothing, and a pass never throws.
 *
 * An account's subscription is a reference (tank, version, newest version seen, pack date), so a
 * tank that comes down is read from the workshop's own answer for that version, the way the
 * version picker reads it. A tank the workshop does not know (it was removed, or the version is
 * gone) is not taken down and not deleted from the account: it is left for a device that holds it
 * to turn into the player's own tank at start-up (`workshop-removed.ts`, decision 199): the row
 * leaves the account when that device's subscription goes (a delete like any other), and the tank
 * reaches the other devices through the library sync. Nothing
 * here is ever worse than offline: no call at all is made for a player who is logged out.
 *
 * The device remembers what both sides agreed on in its own storage, by profile id (never in the
 * profile file, which can be exported and imported).
 */

export interface SubSyncStore {
  read(profileId: string): SubRecord | null;
  write(profileId: string, record: SubRecord): void;
}

export interface SubSyncOptions {
  client: Pick<AccountClient, 'subscriptions'>;
  store: SubSyncStore;
  accountId: string;
  host: SyncHost;
  now: () => number;
  /** The workshop's tank at a version; the shared client unless a test brings its own. */
  workshop?: () => WorkshopClient;
}

const outcome = (status: SyncStatus): SyncOutcome => ({
  status,
  pushed: 0,
  pulled: 0,
  deleted: 0,
  both: 0,
  notes: [],
});

/** Whether a failed call means the account or the workshop cannot be reached for now, so the pass stops. */
function stops(error: unknown): SyncStatus | null {
  if (error instanceof AccountError) {
    if (error.kind === 'not-logged-in') return 'logged-out';
    if (error.kind === 'unreachable' || error.kind === 'off' || error.kind === 'server')
      return 'offline';
    if (error.status === 429) return 'offline';
    return null;
  }
  if (error instanceof WorkshopError)
    return error.kind === 'unreachable' || error.kind === 'off' || error.kind === 'server'
      ? 'offline'
      : null;
  return null;
}

class ProfileChanged extends Error {}

/** What the sync reads of a subscription. */
export const stateOf = (held: Subscription): SubState => ({
  version: held.version,
  seenVersion: held.seenVersion,
  pack: held.pack ?? null,
});

const remoteOf = (held: AccountSubscription): RemoteSub => ({
  id: held.id,
  state: { version: held.version, seenVersion: held.seenVersion, pack: held.pack },
  changedAt: held.changedAt,
});

/**
 * What a pass could not do for a tank, by the tank and the state: the account said no such tank on
 * a put, or the workshop said so on a pull. A pass of this page load does not ask again until the
 * state changes (the start-up check drops the tank where it is held).
 */
const refused = new Set<string>();
const refusedKey = (accountId: string, id: string, state: SubState) =>
  `${accountId}:${id}:${state.version}:${state.seenVersion}:${state.pack ?? ''}`;

export async function syncSubscriptions(options: SubSyncOptions): Promise<SyncOutcome> {
  // The tanks this pass keeps as the player's own are one note, told when the pass ends.
  const release = holdKeptNotes();
  try {
    return await pass(options);
  } catch (error) {
    if (error instanceof ProfileChanged) return outcome('skipped');
    throw error;
  } finally {
    release();
  }
}

async function pass(options: SubSyncOptions): Promise<SyncOutcome> {
  const { client, store, accountId, now } = options;
  const workshopClient = options.workshop ?? workshop;
  const result = outcome('done');
  const first = options.host.profile();
  if (!first.id) return outcome('skipped');
  const profileId = first.id;
  // Every read and change of the profile checks that it is still the one this pass began with.
  const host: SyncHost = {
    profile: () => {
      const live = options.host.profile();
      if (live.id !== profileId) throw new ProfileChanged();
      return live;
    },
    apply: (change) => {
      if (options.host.profile().id !== profileId) throw new ProfileChanged();
      options.host.apply(change);
    },
  };

  let held: AccountSubscription[];
  try {
    held = await client.subscriptions.list();
  } catch (error) {
    return outcome(stops(error) ?? 'offline');
  }
  const remotes = held.map(remoteOf);
  const remoteById = new Map(remotes.map((remote) => [remote.id, remote]));

  let record: SubRecord = store.read(profileId) ?? { account: accountId, agreed: {} };
  // Another login on this device: what was agreed with the other account means nothing here.
  // Tanks that are the same on both sides are linked again, the rest are new to the other side.
  if (record.account !== accountId) record = { account: accountId, agreed: {} };
  const save = () => store.write(profileId, record);

  const base = host.profile();
  const locals: LocalSub[] = base.subscriptions.map((sub) => ({
    id: sub.id,
    state: stateOf(sub),
    changedAt: base.libraryChanged[subscribedKey(sub.id)] ?? 0,
  }));
  const localById = new Map(locals.map((local) => [local.id, local]));
  const current = (id: string) => host.profile().subscriptions.find((sub) => sub.id === id);
  let accountFull = false;
  let deviceFull = false;

  /** Whether the device's subscription is still what it was when the pass planned. */
  const stillPlanned = (id: string): boolean => {
    const planned = localById.get(id);
    const live = current(id);
    if (!planned) return live === undefined;
    return live !== undefined && sameState(stateOf(live), planned.state);
  };

  async function push(id: string) {
    const sub = current(id);
    // A full account still takes a change of a tank it holds.
    if (!sub || (accountFull && !remoteById.has(id))) return;
    const state = stateOf(sub);
    const key = refusedKey(accountId, id, state);
    if (refused.has(key)) return;
    try {
      const kept = await client.subscriptions.put(id, state);
      record.agreed[id] = { version: kept.version, seenVersion: kept.seenVersion, pack: kept.pack };
      result.pushed += 1;
      save();
    } catch (error) {
      // Not a public tank any more, or no such version: the start-up check drops it where it is held.
      if (error instanceof AccountError && error.status === 404) {
        refused.add(key);
        return;
      }
      throw error;
    }
  }

  /** The profile with `next` in place of the tank's subscription (or added at the end). */
  const withSubscription = (profile: Profile, next: Subscription): Profile => {
    const there = profile.subscriptions.some((sub) => sub.id === next.id);
    return {
      ...profile,
      subscriptions: there
        ? profile.subscriptions.map((sub) => (sub.id === next.id ? next : sub))
        : [...profile.subscriptions, next],
    };
  };

  /** The state the account holds, as a subscription the device can keep, from the tank at that version. */
  function fromAccount(
    remote: RemoteSub,
    tank: Parameters<typeof subscriptionOf>[0],
  ): Subscription {
    const base = subscriptionOf(tank);
    // A version the account has seen is a version that exists: the newest known is at least that
    // (the workshop's answer may be a cached one a minute old). The state is then the account's,
    // exactly, so the next pass finds nothing to do.
    const seen = Math.max(remote.state.seenVersion, base.version);
    const next: Subscription = {
      ...base,
      seenVersion: seen,
      latestVersion: Math.max(base.latestVersion, seen),
    };
    if (remote.state.pack !== null) next.pack = remote.state.pack;
    return next;
  }

  /**
   * Deletes the account's row of a removed tank this device does not hold (decision 216, the
   * maintainer's word of 2026-12-10). Only the workshop's clear "no such tank" for the tank itself
   * (its newest version, not the version the row names: a missing version of a tank that exists is
   * no removal) does it; an unreachable workshop, any other answer, and a tank its publisher only
   * hid (the page is still served: subscribers keep it, decision 110) change nothing. The device
   * shows no note: the player never had the tank here. A device that holds the tank turns it into
   * the player's own tank at start-up without the row (`keepAndTell`), and when its own pass
   * finds the row gone (`pull-delete`) the same look keeps it; so the deletion loses nothing a
   * holder still has.
   */
  async function dropGhostRow(id: string) {
    try {
      await workshopClient().tank(id);
      return;
    } catch (error) {
      if (!(error instanceof WorkshopError && error.kind === 'not-found')) return;
    }
    // The deletion cannot be undone, so the tank's own address is not trusted alone (a fault that
    // answered 404 for every tank page would take every row): the workshop's list must leave the
    // tank out too, the same two answers as the start-up check (`checkSubscriptions`). A list that
    // cannot be had, or that has the tank, changes nothing.
    try {
      const answer = await workshopClient().exists([id]);
      if (answer.exist.includes(id)) return;
    } catch {
      return;
    }
    // The player may have subscribed to it here while the workshop was answering: the device then
    // holds it, and turns it into its own tank itself.
    if (current(id)) return;
    try {
      await client.subscriptions.remove(id);
    } catch (error) {
      // Already gone from the account: that is what was wanted.
      if (!(error instanceof AccountError && error.status === 404)) throw error;
    }
    delete record.agreed[id];
    result.deleted += 1;
    save();
  }

  async function pull(id: string) {
    const remote = remoteById.get(id);
    if (!remote) return;
    const key = refusedKey(accountId, id, remote.state);
    if (refused.has(key)) return;
    const mine = current(id);
    if (mine && !stillPlanned(id)) return;
    let next: Subscription;
    if (mine && mine.version === remote.state.version) {
      // Only the newest version seen or the pack date moved: no need to read the tank again. A
      // version the account has seen exists, so the newest known is at least that.
      const seen = Math.max(remote.state.seenVersion, mine.version);
      next = { ...mine, seenVersion: seen, latestVersion: Math.max(mine.latestVersion, seen) };
      if (remote.state.pack === null) delete next.pack;
      else next.pack = remote.state.pack;
    } else {
      let tank;
      try {
        tank = await workshopClient().tank(id, remote.state.version);
      } catch (error) {
        if (error instanceof WorkshopError && error.kind === 'not-found') {
          refused.add(key);
          // A row this device does not hold, whose tank the workshop has removed, is a ghost: no
          // device can make the tank its own any more unless it holds the build itself, and a
          // device that does needs no row for that (decision 216).
          if (!mine) await dropGhostRow(id);
          return;
        }
        throw error;
      }
      next = fromAccount(remote, tank);
      if (mine) next.latestVersion = Math.max(next.latestVersion, mine.latestVersion);
      // The player may have changed the tank while the workshop was answering (an unsubscribe, a
      // picked version, a subscribe): then nothing is changed here, and the next pass rules on it.
      if (!stillPlanned(id)) return;
    }
    if (!mine) {
      const room = subscribe(host.profile().subscriptions, next);
      if (room.status === 'full') {
        deviceFull = true;
        result.notes.push(
          'This device holds as many subscriptions as it can, so some stay in your account.',
        );
        return;
      }
      if (room.status === 'unreadable') {
        refused.add(key);
        return;
      }
      if (room.status === 'already') return;
    }
    host.apply((profile) => {
      if (!mine && profile.subscriptions.length >= SUBSCRIPTIONS_MAX) return profile;
      const changed = withSubscription(profile, next);
      // A tank that came down is the library's newest entry (decision 140); one that took a
      // newer version is as new as the change was.
      return mine && mine.version === next.version
        ? changed
        : stampLibrary(
            changed,
            subscribedKey(id),
            mine ? Math.min(remote.changedAt, now()) : now(),
          );
    });
    record.agreed[id] = stateOf(next);
    result.pulled += 1;
    save();
  }

  async function run(op: SubOp) {
    switch (op.kind) {
      case 'link': {
        const local = localById.get(op.id);
        if (local) {
          record.agreed[op.id] = local.state;
          save();
        }
        return;
      }
      case 'unlink':
        delete record.agreed[op.id];
        save();
        return;
      case 'push':
        await push(op.id);
        return;
      case 'push-delete':
        try {
          await client.subscriptions.remove(op.id);
        } catch (error) {
          // Already gone from the account: that is what was wanted.
          if (!(error instanceof AccountError && error.status === 404)) throw error;
        }
        delete record.agreed[op.id];
        result.deleted += 1;
        save();
        return;
      case 'pull':
        if (deviceFull && !current(op.id)) return;
        await pull(op.id);
        return;
      case 'pull-delete': {
        // Changed by the player since the plan: kept (the next pass sees a change against a delete).
        if (!stillPlanned(op.id)) return;
        const mine = current(op.id);
        if (mine) {
          // The row left the account because another device unsubscribed, or because it turned the
          // removed tank into its own (decision 199). In the second case the tank must not be lost
          // here: when the workshop says it is gone, this device keeps it as its own as well (the
          // same tank if the library sync brought it down already). An answer that the tank
          // exists: an unsubscribe, as before. **No clear answer: nothing is done** (decision 216:
          // a device that never held the tank may have deleted a removed tank's row, so this
          // device may hold the only copy; an unsubscribe on a workshop that did not answer would
          // lose it). The agreed state stays as it was, so the next pass,
          // or the start-up check, looks again.
          const check = await checkSubscriptions([mine], workshopClient);
          const gone = check.gone.length > 0;
          if (!gone && !check.exist.has(op.id)) return;
          if (!stillPlanned(op.id)) return;
          // A tank kept here is told like one the start-up check keeps (decision 209): the one
          // function that converts also queues the note.
          if (gone) keepAndTell(host, [{ id: op.id }]);
          else
            host.apply((profile) =>
              stampLibrary(
                { ...profile, subscriptions: unsubscribe(profile.subscriptions, op.id) },
                subscribedKey(op.id),
                0,
              ),
            );
          result.deleted += 1;
        }
        delete record.agreed[op.id];
        save();
        return;
      }
    }
  }

  const ops = planSubscriptionSync({ record, locals, remotes });
  for (const op of ops) {
    try {
      await run(op);
    } catch (error) {
      if (error instanceof ProfileChanged) throw error;
      const stop = stops(error);
      if (stop) {
        result.status = stop;
        break;
      }
      if (error instanceof AccountError && error.code === 'subscriptions_full') {
        accountFull = true;
        const note =
          'Your account holds as many subscriptions as it can, so some stay on this device only.';
        if (!result.notes.includes(note)) result.notes.push(note);
        continue;
      }
      // The account refuses a NEW subscription to the player's own tank (decision 178); an old one
      // the account holds is not refused. So this device made it while it did not know the tank was
      // the player's own (a failed account lookup): it is taken off again, with no note.
      if (error instanceof AccountError && error.code === 'own_tank') {
        if (op.kind === 'push') {
          host.apply((profile) =>
            stampLibrary(
              { ...profile, subscriptions: unsubscribe(profile.subscriptions, op.id) },
              subscribedKey(op.id),
              0,
            ),
          );
          delete record.agreed[op.id];
          save();
        }
        continue;
      }
      // One the account or the workshop refuses stays where it is; the other tanks go on.
      result.notes.push(error instanceof Error ? error.message : 'It could not be synced.');
    }
  }
  return result;
}

/** On this device: what was agreed with the account, by profile id. */
export const SUB_SYNC_KEY = 'soaptank.subscription-sync.v1';

/** The records in `localStorage`; a blocked or damaged store reads as empty and writes nothing. */
export function browserSubSyncStore(): SubSyncStore {
  const all = (): Record<string, SubRecord> => {
    try {
      const parsed: unknown = JSON.parse(window.localStorage.getItem(SUB_SYNC_KEY) ?? '{}');
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, SubRecord>)
        : {};
    } catch {
      return {};
    }
  };
  return {
    read: (profileId) => {
      const record = all()[profileId];
      return record && typeof record.account === 'string' && record.agreed ? record : null;
    },
    write: (profileId, record) => {
      try {
        window.localStorage.setItem(
          SUB_SYNC_KEY,
          JSON.stringify({ ...all(), [profileId]: record }),
        );
      } catch {
        // A store that refuses: the next pass links the same tanks again.
      }
    },
  };
}
