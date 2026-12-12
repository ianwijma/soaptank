import { describe, expect, test } from 'bun:test';
import { readLibrary, type LibraryTank } from '../src/game/core/account-api';
import { defaultProfile } from '../src/game/core/profile-validation';
import { workshopRemixMark } from '../src/game/core/remix-mark';
import type { Subscription } from '../src/game/core/subscriptions';
import { encodeBuildCode } from '../src/game/core/tank-code-v2';
import type { RemixMark, TankDesign } from '../src/game/core/types';
import { readWorkshopPage, readWorkshopTank } from '../src/game/core/workshop-api';
import type { AccountClient } from '../src/game/services/account-client';
import {
  accountTankDesign,
  copyAccountTank,
  uploadTanks,
} from '../src/game/services/account-library';
import { publishNewTank } from '../src/game/services/account-publish';
import { designFromBuild } from '../src/game/services/tank-code-build';
import { decodeBuildCode } from '../src/game/core/tank-code-v2';
import { AVATARS } from '../src/game/data/catalog';
import { copySubscription, subscriptionDraft } from '../src/game/services/workshop-library';

/**
 * The remix mark on the account side and the Workshop services (decisions 69 to 85): the account
 * library carries it, a Workshop copy takes the exact version copied, the publish call sends it
 * only when there is one, and the public reads show it (with `removed`).
 */

const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
const CODE = encodeBuildCode({ enemy: true, player: true, parts: [part(1003), part(2001, 500)] });
const BUILTIN = AVATARS[0]!.id;
const builtin: RemixMark = { kind: 'builtin', id: BUILTIN };
const workshop: RemixMark = { kind: 'workshop', id: 'Abc_-123', version: 3, name: 'Foam Fort' };
const held = (over: Partial<LibraryTank> = {}): LibraryTank => ({
  id: 'abc_1',
  name: 'Pops',
  code: CODE,
  createdAt: 1,
  ...over,
});
const design = (id: string, over: Partial<TankDesign> = {}): TankDesign => ({
  ...designFromBuild(decodeBuildCode(CODE), CODE),
  id,
  name: id,
  ...over,
});
const sub = (version = 4): Subscription => ({
  id: 'Abc_-123',
  version,
  code: CODE,
  name: 'Foam Fort',
  handle: 'bubblesmith',
  latestVersion: 9,
  seenVersion: 9,
  uses: 0,
});

describe('the account library carries the mark', () => {
  test('an answer with a good mark keeps it, a bad or odd one is taken as none', () => {
    const read = (remixOf: unknown) =>
      readLibrary({
        tanks: [{ id: 'abc_1', name: 'Pops', code: CODE, createdAt: 1, remixOf }],
      })[0]!;
    expect(read(builtin).remixOf).toEqual(builtin);
    expect(read(workshop).remixOf).toEqual(workshop);
    expect('remixOf' in read(undefined)).toBe(false);
    expect('remixOf' in read({ kind: 'builtin', id: 'not-a-tank' })).toBe(false);
    expect('remixOf' in read({ ...workshop, extra: 1 })).toBe(false);
    // the tank itself is not in doubt
    expect(read('junk').name).toBe('Pops');
  });

  test('a tank down from the account has the mark, and so does its copy on this device', () => {
    expect(accountTankDesign(held({ remixOf: workshop }))!.remixOf).toEqual(workshop);
    const copy = copyAccountTank(defaultProfile(), held({ remixOf: builtin }), 5);
    expect(copy.status === 'copied' && copy.tank.remixOf).toEqual(builtin);
    expect('remixOf' in accountTankDesign(held())!).toBe(false);
  });

  test('the upload sends the mark only when the tank has one', async () => {
    const added: Record<string, unknown>[] = [];
    const client: Pick<AccountClient, 'library'> = {
      library: {
        list: async () => [],
        remove: async () => {},
        replace: async () => {
          throw new Error('not used here');
        },
        add: async (tank) => {
          added.push(tank);
          return { id: 'x', createdAt: 1, ...tank };
        },
      },
    };
    await uploadTanks(client, [
      { name: 'A', tank: design('L1', { remixOf: workshop }) },
      { name: 'B', tank: design('L2') },
    ]);
    expect(added[0]!.remixOf).toEqual(workshop);
    expect('remixOf' in added[1]!).toBe(false);
  });
});

describe('a Workshop copy takes the exact version copied (decisions 71, 83)', () => {
  test('Copy to library marks the copy with the version held and the name', () => {
    const done = copySubscription(defaultProfile(), sub(4), 1);
    expect(done.status === 'copied' && done.tank.remixOf).toEqual(
      workshopRemixMark('Abc_-123', 4, 'Foam Fort'),
    );
    expect(done.status === 'copied' && 'keptFrom' in done.tank).toBe(false);
  });

  test('Open in editor holds the mark of the version the page shows', () => {
    expect(subscriptionDraft(sub(2))!.remixOf).toEqual({
      kind: 'workshop',
      id: 'Abc_-123',
      version: 2,
      name: 'Foam Fort',
    });
  });
});

describe('publishing sends the mark only when there is one', () => {
  const fake = () => {
    const calls: { body: unknown }[] = [];
    const client: Pick<AccountClient, 'request'> = {
      request: async (_method, _path, body) => {
        calls.push({ body });
        return { id: 'abc_DEF-123', name: 'Pops', version: 1, publishedAt: 5 };
      },
    };
    return { client, calls };
  };

  test('with a mark', async () => {
    const { client, calls } = fake();
    await publishNewTank(client, { name: 'Pops', code: CODE, note: '', remixOf: workshop });
    expect(calls[0]!.body).toEqual({
      name: 'Pops',
      code: CODE,
      termsVersion: '1',
      remixOf: workshop,
    });
  });

  test('without one the field is not in the request', async () => {
    const { client, calls } = fake();
    await publishNewTank(client, { name: 'Pops', code: CODE, note: '' });
    expect(calls[0]!.body).toEqual({ name: 'Pops', code: CODE, termsVersion: '1' });
  });
});

describe('the public reads show the mark (decisions 80, 81)', () => {
  const card = (remixOf?: unknown) => ({
    id: 'abc_DEF-123',
    name: 'Remix',
    publisher: { id: 'pub', handle: 'bob' },
    version: 1,
    code: CODE,
    tier: 1,
    fromLevel: null,
    usableAsEnemy: true,
    usableByPlayer: true,
    uses: { total: 1, recent: 1 },
    createdAt: 1,
    updatedAt: 2,
    ...(remixOf === undefined ? {} : { remixOf }),
  });
  const page = (...items: unknown[]) =>
    readWorkshopPage({ page: 1, pageSize: 20, total: items.length, hasMore: false, items });
  const summary = {
    version: 1,
    changeNote: null,
    publishedAt: 1,
    tier: 1,
    usableAsEnemy: true,
    usableByPlayer: true,
  };

  test('cards read a built-in, a Workshop original and a removed one', () => {
    const removed = { ...workshop, removed: true as const };
    const items = page(card(builtin), card(workshop), card(removed), card()).items;
    expect(items[0]!.remixOf).toEqual(builtin);
    expect(items[1]!.remixOf).toEqual(workshop);
    expect(items[2]!.remixOf).toEqual(removed);
    expect('remixOf' in items[3]!).toBe(false);
  });

  test('a mark the game cannot read is none, and the card stays', () => {
    const items = page(
      card({ kind: 'builtin', id: 'nope' }),
      card({ ...workshop, removed: false }),
      card({ kind: 'builtin', id: BUILTIN, removed: true }),
    ).items;
    expect(items).toHaveLength(3);
    for (const item of items) expect('remixOf' in item).toBe(false);
  });

  test('a tank page reads the mark too', () => {
    const tank = readWorkshopTank({
      ...card(),
      latestVersion: 1,
      remixOf: { ...workshop, removed: true },
      version: { ...summary, code: CODE, fromLevel: null, stats: null, statsVersion: 1 },
      versions: [summary],
    });
    expect(tank.remixOf).toEqual({ ...workshop, removed: true as const });
  });
});
