import { describe, expect, test } from 'bun:test';
import { defaultProfile } from '../src/game/core/profile-validation';
import { editorDraftKey } from '../src/game/core/editor-session';
import { subscriptionOf, type Subscription } from '../src/game/core/subscriptions';
import { encodeBuildCode } from '../src/game/core/tank-code-v2';
import type { TankDesign } from '../src/game/core/types';
import { readWorkshopTank, type WorkshopTank } from '../src/game/core/workshop-api';
import { STARTER } from '../src/game/data/catalog';
import { WorkshopError, type WorkshopClient } from '../src/game/services/workshop-client';
import { subscriptionDraft } from '../src/game/services/workshop-library';
import {
  WORKSHOP_TANK_GONE,
  WORKSHOP_TANK_OFFLINE,
  loadWorkshopTank,
  ownVersionDesign,
} from '../src/game/services/workshop-open';

const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
const PLAYER = encodeBuildCode({
  enemy: false,
  player: true,
  parts: [part(1003), part(2001, 500)],
});
const ENEMY = encodeBuildCode({ enemy: true, player: false, parts: [part(1003), part(2001, 500)] });
const own: TankDesign = { ...STARTER, id: 'L1', name: 'My tank' };
const held: Subscription = {
  id: 'held',
  version: 2,
  code: PLAYER,
  name: 'Held',
  handle: 'ann',
  latestVersion: 2,
  seenVersion: 2,
  uses: 0,
};
const profile = {
  ...defaultProfile(),
  tanks: [own],
  subscriptions: [held],
  published: [{ id: 'mine', localId: 'L1', version: 3 }],
};

function answer(id: string, version: number, code: string): WorkshopTank {
  return readWorkshopTank({
    id,
    name: `Tank ${id}`,
    publisher: { id: 'pub', handle: 'bob' },
    latestVersion: 5,
    uses: { total: 1, recent: 1 },
    createdAt: 1,
    updatedAt: 2,
    version: {
      version,
      changeNote: null,
      publishedAt: 1,
      tier: 1,
      usableAsEnemy: true,
      usableByPlayer: true,
      code,
      fromLevel: null,
      stats: null,
      statsVersion: 1,
    },
    versions: [...new Set([version, 5])].map((v) => ({
      version: v,
      changeNote: null,
      publishedAt: 1,
      tier: 1,
      usableAsEnemy: true,
      usableByPlayer: true,
    })),
  });
}
/** A client that records every call and answers with `reply`. */
function fake(reply: (id: string, version?: number) => WorkshopTank | WorkshopError) {
  const calls: [string, number | undefined][] = [];
  const client: () => WorkshopClient = () => ({
    list: () => Promise.reject(new WorkshopError('refused', 'no list')),
    publisher: () => Promise.reject(new WorkshopError('refused', 'no publisher')),
    exists: () => Promise.reject(new WorkshopError('refused', 'no exists')),
    packs: () => Promise.reject(new WorkshopError('refused', 'no packs')),
    pack: () => Promise.reject(new WorkshopError('refused', 'no packs')),
    tank: async (id, version) => {
      calls.push([id, version]);
      const result = reply(id, version);
      if (result instanceof WorkshopError) throw result;
      return result;
    },
  });
  return { client, calls };
}

describe('opening a workshop address', () => {
  test('what the profile holds opens with no call to the workshop', async () => {
    const server = fake(() => new WorkshopError('unreachable', 'down'));
    const ownOpen = await loadWorkshopTank(profile, { id: 'mine' }, server.client);
    expect(ownOpen).toMatchObject({
      status: 'ready',
      source: 'own',
      version: 3,
      nextVersion: 4,
      // The editor opened on it follows the published tank by this id.
      publishedId: 'mine',
    });
    expect(ownOpen.status === 'ready' && ownOpen.design).toBe(own);
    const subscribed = await loadWorkshopTank(profile, { id: 'held' }, server.client);
    expect(subscribed).toMatchObject({ status: 'ready', source: 'subscribed', version: 2 });
    expect(subscribed.status === 'ready' && subscribed.design.id).toBe('workshop:held');
    const sameVersion = await loadWorkshopTank(profile, { id: 'held', version: 2 }, server.client);
    expect(sameVersion).toMatchObject({ status: 'ready', source: 'subscribed' });
    expect(server.calls).toEqual([]);
  });

  test('a tank or a version the player does not hold is asked of the workshop, once', async () => {
    const server = fake((id, version) => answer(id, version ?? 5, ENEMY));
    const other = await loadWorkshopTank(profile, { id: 'elsewhere' }, server.client);
    expect(other).toMatchObject({ status: 'ready', source: 'workshop', version: 5 });
    expect(other.status === 'ready' && other.design.avatar).toBe(false);
    // The subscription is not changed or moved by a look at another version.
    const older = await loadWorkshopTank(profile, { id: 'held', version: 1 }, server.client);
    expect(older).toMatchObject({ status: 'ready', source: 'workshop', version: 1 });
    expect(server.calls).toEqual([
      ['elsewhere', undefined],
      ['held', 1],
    ]);
    expect(profile.subscriptions[0].version).toBe(2);
  });

  test("an own tank opened with a version is that version's build, linked to the published tank (plan, section 4)", async () => {
    const server = fake((id, version) => answer(id, version ?? 5, ENEMY));
    const older = await loadWorkshopTank(profile, { id: 'mine', version: 2 }, server.client);
    expect(older).toMatchObject({
      status: 'ready',
      source: 'own-version',
      version: 2,
      // The next version is after the newest one published (3), not after the one named.
      nextVersion: 4,
      publishedId: 'mine',
    });
    // The build is the workshop's version 2, not the library tank (the working copy of version 4).
    expect(older.status === 'ready' && older.design.id).toBe('workshop:mine');
    expect(server.calls).toEqual([['mine', 2]]);

    // Without the workshop, a version no subscription holds cannot open: it says so, and opens nothing.
    const offline = await loadWorkshopTank(
      profile,
      { id: 'mine', version: 2 },
      fake(() => new WorkshopError('unreachable', 'down')).client,
    );
    expect(offline).toMatchObject({ status: 'unavailable', reason: 'offline' });
    // A subscription that holds that very version opens it with no call.
    const held2 = { ...held, id: 'mine', version: 2 };
    const quiet = fake(() => new WorkshopError('unreachable', 'down'));
    const fromSubscription = await loadWorkshopTank(
      { ...profile, subscriptions: [held2] },
      { id: 'mine', version: 2 },
      quiet.client,
    );
    expect(fromSubscription).toMatchObject({
      status: 'ready',
      source: 'own-version',
      version: 2,
      publishedId: 'mine',
    });
    expect(quiet.calls).toEqual([]);
  });

  test("the design of an own tank's older version is the one the tank page's button opens (a reload must find its draft)", async () => {
    // The page holds the tank at the version it shows; the editor opened from its button and the one
    // the address `?tank=mine&version=2` opens must hold the same design, or the draft of the first
    // (kept under the design's id and build) is not found by the reload, which opens by the address.
    const shown = answer('mine', 2, ENEMY);
    const fromAddress = await loadWorkshopTank(
      profile,
      { id: 'mine', version: 2 },
      fake(() => shown).client,
    );
    const fromPage = ownVersionDesign(profile, shown);
    expect(fromAddress.status === 'ready' && fromAddress.design).toEqual(fromPage!);
    expect(editorDraftKey(fromPage!)).toBe(
      editorDraftKey(fromAddress.status === 'ready' ? fromAddress.design : own),
    );
    // Not the id of the unsaved copy another player's page makes.
    expect(fromPage!.id).not.toBe(subscriptionDraft(subscriptionOf(shown))!.id);

    // A subscription that holds that very version (a pack, or a subscription to the own tank made
    // before the tank was renamed) is what the address opens, its name as it was kept; the button
    // opens the same one, not the page's current name.
    const renamed = { ...held, id: 'mine', version: 2, code: ENEMY, name: 'Old name' };
    const withHeld = { ...profile, subscriptions: [renamed] };
    const quiet = fake(() => new WorkshopError('unreachable', 'down'));
    const heldAddress = await loadWorkshopTank(withHeld, { id: 'mine', version: 2 }, quiet.client);
    const heldPage = ownVersionDesign(withHeld, shown);
    expect(heldAddress.status === 'ready' && heldAddress.design).toEqual(heldPage!);
    expect(heldPage!.name).toBe('Old name');
    expect(editorDraftKey(heldPage!)).not.toBe(editorDraftKey(fromPage!));
  });

  test('a removed or missing tank says so, and a workshop that cannot be reached says that', async () => {
    const gone = await loadWorkshopTank(
      profile,
      { id: 'removed' },
      fake(() => new WorkshopError('not-found', 'No such tank.')).client,
    );
    expect(gone).toEqual({
      status: 'unavailable',
      reason: 'not-found',
      message: WORKSHOP_TANK_GONE,
    });
    for (const kind of ['unreachable', 'off', 'server', 'refused', 'bad-answer'] as const) {
      const result = await loadWorkshopTank(
        profile,
        { id: 'removed' },
        fake(() => new WorkshopError(kind, 'x')).client,
      );
      expect(result).toEqual({
        status: 'unavailable',
        reason: 'offline',
        message: WORKSHOP_TANK_OFFLINE,
      });
    }
  });

  test('a tank the game cannot read is said so, not thrown', async () => {
    const odd = { ...held, code: 'ST2.AAAA' };
    const result = await loadWorkshopTank(
      { ...profile, subscriptions: [odd] },
      { id: 'held' },
      fake(() => new WorkshopError('unreachable', 'x')).client,
    );
    expect(result).toMatchObject({ status: 'unavailable', reason: 'unreadable' });
  });
});
