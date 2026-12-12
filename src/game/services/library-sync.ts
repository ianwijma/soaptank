import type { LibraryTank } from '../core/account-api';
import {
  planSync,
  type LocalTank,
  type RemoteTank,
  type SyncLink,
  type SyncOp,
  type SyncRecord,
} from '../core/library-sync';
import { ownKey, stampLibrary } from '../core/library-order';
import { BUILTIN_TANK_IDS } from '../core/profile-validation';
import type { Profile, TankDesign } from '../core/types';
import { difficulty } from '../data/catalog';
import { AccountError, type AccountClient } from './account-client';
import { accountTankDesign, copyAccountTank, cutName } from './account-library';
import { encodeTankCode } from './tank-code';

/**
 * The library sync (decision 168), the part that talks: one pass reads the account's tanks, asks
 * `planSync` what to do, and does it one step at a time, writing what it learned after every step.
 * So a pass that stops half way (the network went, the page closed) loses nothing and the next one
 * goes on from the links it saved. A pass never throws and never changes the profile unless it has
 * read the account's list.
 *
 * The device remembers its links in its own storage, by profile id: they are about this device's
 * copy of the tanks, so they stay out of the profile file (which can be exported and imported).
 */

/** Where a device keeps its links. */
export interface SyncStore {
  read(profileId: string): SyncRecord | null;
  write(profileId: string, record: SyncRecord): void;
}

/** The profile a pass works on: read at every step, changed at once, so the pass sees its own work. */
export interface SyncHost {
  profile(): Profile;
  apply(change: (profile: Profile) => Profile): void;
  /** A profile tank was deleted by the sync (its draft and the like go with it). */
  deleted?(tank: TankDesign): void;
}

export type SyncStatus =
  /** The pass ran to the end. */
  | 'done'
  /** The account could not be read or reached: nothing changed (or what was done is kept). */
  | 'offline'
  /** The login ended. */
  | 'logged-out'
  /** Nothing to do for this profile (it has no id yet). */
  | 'skipped';

export interface SyncOutcome {
  status: SyncStatus;
  pushed: number;
  pulled: number;
  deleted: number;
  /** Tanks changed on two devices at once, kept as two. */
  both: number;
  /** What the player may want to know: a full library on either side, a tank this game cannot read. */
  notes: string[];
}

export interface SyncOptions {
  client: Pick<AccountClient, 'library'>;
  store: SyncStore;
  accountId: string;
  host: SyncHost;
  now: () => number;
}

const outcome = (status: SyncStatus): SyncOutcome => ({
  status,
  pushed: 0,
  pulled: 0,
  deleted: 0,
  both: 0,
  notes: [],
});

/** Whether a failed call means the account cannot be reached or used for now, so the pass stops. */
function stops(error: unknown): SyncStatus | null {
  if (!(error instanceof AccountError)) return null;
  if (error.kind === 'not-logged-in') return 'logged-out';
  if (error.kind === 'unreachable' || error.kind === 'off' || error.kind === 'server')
    return 'offline';
  if (error.status === 429) return 'offline';
  return null;
}

const remoteOf = (held: LibraryTank): RemoteTank => ({
  id: held.id,
  name: held.name,
  code: held.code,
  changedAt: held.createdAt,
  ...(held.kept ? { kept: held.kept } : {}),
  ...(held.remixOf ? { remixOf: held.remixOf } : {}),
});

/** The mark a tank sends with its name and code (decisions 208, 210); nothing for any other tank. */
const keptOf = (tank: TankDesign) => ({
  ...(tank.keptFrom ? { kept: tank.keptFrom } : {}),
  // The remix mark goes only when the tank has one (the server keeps the stored one otherwise).
  ...(tank.remixOf ? { remixOf: tank.remixOf } : {}),
});

/** The tanks of the profile the sync takes in (built-in tanks are not the player's own). */
function ownTanks(profile: Profile): TankDesign[] {
  return profile.tanks.filter((tank) => !BUILTIN_TANK_IDS.has(tank.id));
}

/** The player switched to another profile while a pass was running: the pass ends, untouched. */
class ProfileChanged extends Error {}

export async function syncLibrary(options: SyncOptions): Promise<SyncOutcome> {
  try {
    return await pass(options);
  } catch (error) {
    if (error instanceof ProfileChanged) return outcome('skipped');
    throw error;
  }
}

async function pass(options: SyncOptions): Promise<SyncOutcome> {
  const { client, store, accountId, now } = options;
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
    deleted: options.host.deleted,
  };

  let held: LibraryTank[];
  try {
    held = await client.library.list();
  } catch (error) {
    return outcome(stops(error) ?? 'offline');
  }
  const remotes = held.map(remoteOf);

  let record: SyncRecord = store.read(profileId) ?? { account: accountId, links: {} };
  // Another login on this device: the links of the other account mean nothing here. Tanks that are
  // the same on both sides are linked again, the rest are new to the other side (nothing is deleted).
  if (record.account !== accountId) record = { account: accountId, links: {} };
  const save = () => store.write(profileId, record);

  const locals: LocalTank[] = [];
  const unreadable = new Set<string>();
  const codes = new Map<string, string>();
  const base = host.profile();
  for (const tank of ownTanks(base)) {
    try {
      const code = await encodeTankCode(tank);
      codes.set(tank.id, code);
      locals.push({
        id: tank.id,
        name: tank.name,
        code,
        changedAt: base.libraryChanged[ownKey(tank.id)] ?? 0,
      });
    } catch {
      unreadable.add(tank.id);
    }
  }

  const ops = planSync({ record, locals, unreadable, remotes });
  const remoteById = new Map(remotes.map((tank) => [tank.id, tank]));
  let accountFull = false;
  let deviceFull = false;

  /** The link for a profile tank and an account tank as they are now. */
  const linkOf = (
    tank: TankDesign,
    code: string,
    remote: Pick<LibraryTank, 'id' | 'name' | 'code'>,
  ): SyncLink => ({
    remoteId: remote.id,
    local: { name: tank.name, code },
    remote: { name: remote.name, code: remote.code },
  });
  const current = (id: string) => host.profile().tanks.find((tank) => tank.id === id);

  async function pushAdd(localId: string) {
    const tank = current(localId);
    if (!tank) return;
    if (accountFull) return;
    const code = await encodeTankCode(tank);
    const added = await client.library.add({ name: tank.name, code, ...keptOf(tank) });
    record.links[localId] = linkOf(tank, code, added);
    result.pushed += 1;
    save();
  }

  /**
   * Whether the profile tank is still what it was when the pass planned: the player may have saved
   * or changed it while the pass was talking to the account. A tank that moved on is left alone
   * (the next pass sees both sides changed and rules on it).
   */
  async function stillAsAgreed(localId: string): Promise<boolean> {
    const planned = locals.find((tank) => tank.id === localId);
    const live = current(localId);
    if (!planned || !live) return false;
    try {
      return live.name === planned.name && (await encodeTankCode(live)) === planned.code;
    } catch {
      return false;
    }
  }

  /** True when the tank came down (or replaced the profile's); false when nothing was changed. */
  async function pull(remote: RemoteTank, replaces?: string): Promise<boolean> {
    const asHeld: LibraryTank = { ...remote, createdAt: remote.changedAt };
    const design = accountTankDesign(asHeld);
    if (!design) {
      result.notes.push(
        `“${remote.name}” in your account was made by a newer game and stays there.`,
      );
      return false;
    }
    if (replaces === undefined) {
      if (deviceFull) return false;
      const copied = copyAccountTank(host.profile(), asHeld, now());
      if (copied.status === 'full') {
        deviceFull = true;
        result.notes.push(
          'This device holds as many tanks as it can, so some stay in your account.',
        );
        return false;
      }
      if (copied.status === 'unreadable') return false;
      // Applied to whatever the profile is by then: the tank is added to it, never the whole
      // profile put back.
      host.apply((profile) =>
        profile.tanks.some((held) => held.id === copied.tank.id)
          ? profile
          : stampLibrary(
              {
                ...profile,
                tanks: [...profile.tanks, copied.tank],
                nextTankId: Math.max(profile.nextTankId, copied.profile.nextTankId),
              },
              ownKey(copied.tank.id),
              now(),
            ),
      );
      record.links[copied.tank.id] = linkOf(copied.tank, await encodeTankCode(copied.tank), remote);
    } else {
      const old = current(replaces);
      if (!old) return false;
      const tank: TankDesign = {
        ...design,
        id: old.id,
        // The maker of a tank kept from a removed workshop tank stays its author (decision 208).
        author: design.keptFrom ? design.author : old.author,
        ...(design.keptFrom || old.keptFrom ? { keptFrom: design.keptFrom ?? old.keptFrom } : {}),
        // The player cannot remove the mark (decision 84): the account's wins, else the tank's own.
        ...(design.remixOf || old.remixOf ? { remixOf: design.remixOf ?? old.remixOf } : {}),
        name: cutName(remote.name),
        difficulty: difficulty(design),
      };
      host.apply((profile) =>
        stampLibrary(
          { ...profile, tanks: profile.tanks.map((held) => (held.id === old.id ? tank : held)) },
          ownKey(old.id),
          Math.min(remote.changedAt, now()),
        ),
      );
      record.links[old.id] = linkOf(tank, await encodeTankCode(tank), remote);
    }
    result.pulled += 1;
    save();
    return true;
  }

  async function run(op: SyncOp) {
    switch (op.kind) {
      case 'link': {
        const tank = current(op.localId);
        const remote = remoteById.get(op.remoteId);
        const code = codes.get(op.localId);
        if (tank && remote && code) {
          record.links[op.localId] = linkOf(tank, code, remote);
          save();
        }
        return;
      }
      case 'unlink':
        delete record.links[op.localId];
        save();
        return;
      case 'push-add':
        delete record.links[op.localId];
        await pushAdd(op.localId);
        return;
      case 'push-replace': {
        const tank = current(op.localId);
        if (!tank) return;
        const code = await encodeTankCode(tank);
        const replaced = await client.library.replace(op.remoteId, {
          name: tank.name,
          code,
          ...keptOf(tank),
        });
        record.links[op.localId] = linkOf(tank, code, replaced);
        result.pushed += 1;
        save();
        return;
      }
      case 'push-delete':
        try {
          await client.library.remove(op.remoteId);
        } catch (error) {
          // Already gone from the account: that is what was wanted.
          if (!(error instanceof AccountError && error.status === 404)) throw error;
        }
        delete record.links[op.localId];
        result.deleted += 1;
        save();
        return;
      case 'pull-add': {
        const remote = remoteById.get(op.remoteId);
        if (!remote) return;
        if (op.localId !== undefined) delete record.links[op.localId];
        await pull(remote);
        return;
      }
      case 'pull-replace': {
        const remote = remoteById.get(op.remoteId);
        if (remote && (await stillAsAgreed(op.localId))) await pull(remote, op.localId);
        return;
      }
      case 'pull-delete': {
        // Changed by the player since the plan: kept (the next pass sees a change against a delete).
        if (!(await stillAsAgreed(op.localId))) return;
        const tank = current(op.localId);
        if (tank) {
          host.apply((profile) =>
            stampLibrary(
              { ...profile, tanks: profile.tanks.filter((held) => held.id !== op.localId) },
              ownKey(op.localId),
              0,
            ),
          );
          host.deleted?.(tank);
          result.deleted += 1;
        }
        delete record.links[op.localId];
        save();
        return;
      }
      case 'keep-both': {
        // The account's version comes down as a new tank of its own; the profile's goes up as a new
        // one. Nobody's work is replaced, and both sides end up with both.
        // The pull comes first: when it cannot be done (the device is full, a newer game's tank)
        // nothing changes and the next pass rules again, instead of a third copy turning up later.
        const remote = remoteById.get(op.remoteId);
        if (!remote || !(await pull(remote))) return;
        delete record.links[op.localId];
        await pushAdd(op.localId);
        result.both += 1;
        return;
      }
    }
  }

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
      if (error instanceof AccountError && error.code === 'library_full') {
        accountFull = true;
        const note = 'Your account library is full, so some tanks stay on this device only.';
        if (!result.notes.includes(note)) result.notes.push(note);
        continue;
      }
      // A tank the account refuses (or one that cannot be written as a code) stays where it is; the
      // other tanks go on.
      const why = error instanceof Error ? error.message : 'It could not be synced.';
      result.notes.push(why);
    }
  }
  return result;
}

/**
 * The player was offered the tanks of this device for a new account and closed the offer: the
 * tanks of this profile that are in it stay on the device (a tank the offer did send is already in
 * the account, and is linked to it, not held back).
 */
export function holdBack(
  store: SyncStore,
  profileId: string,
  accountId: string,
  tankIds: readonly string[],
): void {
  const stored = store.read(profileId);
  const record: SyncRecord =
    stored && stored.account === accountId ? stored : { account: accountId, links: {} };
  store.write(profileId, { ...record, held: [...new Set([...(record.held ?? []), ...tankIds])] });
}

/** On this device: the links of every profile, by profile id. */
export const SYNC_KEY = 'soaptank.library-sync.v1';

/** The links in `localStorage`; a blocked or damaged store reads as empty and writes nothing. */
export function browserSyncStore(): SyncStore {
  const all = (): Record<string, SyncRecord> => {
    try {
      const parsed: unknown = JSON.parse(window.localStorage.getItem(SYNC_KEY) ?? '{}');
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, SyncRecord>)
        : {};
    } catch {
      return {};
    }
  };
  return {
    read: (profileId) => {
      const record = all()[profileId];
      return record && typeof record.account === 'string' && record.links ? record : null;
    },
    write: (profileId, record) => {
      try {
        window.localStorage.setItem(SYNC_KEY, JSON.stringify({ ...all(), [profileId]: record }));
      } catch {
        // A store that refuses: the next pass links the same tanks again.
      }
    },
  };
}
