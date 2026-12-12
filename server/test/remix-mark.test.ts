import { describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { BUILTIN_TANK_IDS } from '../../src/game/core/profile-validation';
import { BOSSES } from '../../src/game/data/catalog';
import { encodeBuildCode } from '../../src/game/core/tank-code-v2';
import { cleanRemixMark, type RemixMark } from '../src/library';
import { tanks } from '../src/schema';
import { NOW, addTank, addUser } from './helpers';
import { GAME, closeWorldsAfterEach, moderationWorld, type Who } from './moderation-world';

/**
 * The remix mark (decisions 69 to 85): the direct parent of a tank made by remixing. The account
 * library carries it (`library_tanks`), a published tank has it from its first publish (`tanks`) and
 * the public reads show it, with the original's name and whether it was removed.
 */
closeWorldsAfterEach();

const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
const code = () =>
  encodeBuildCode({ enemy: true, player: true, parts: [part(1003), part(2001, 500)] });
const BUILTIN = [...BUILTIN_TANK_IDS][0]!;
const builtin: RemixMark = { kind: 'builtin', id: BUILTIN };
const workshop = (id: string, version = 1, name = 'Original'): RemixMark => ({
  kind: 'workshop',
  id,
  version,
  name,
});

function world() {
  const w = moderationWorld();
  const send = (method: 'POST' | 'PUT', as: Who, path: string, body: unknown) =>
    w.app.request(path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Origin: GAME,
        ...(as ? { Cookie: as.cookie } : {}),
      },
      body: JSON.stringify(body),
    });
  const add = (as: Who, body: unknown) => send('POST', as, '/me/library', body);
  const replace = (as: Who, id: string, body: unknown) =>
    send('PUT', as, `/me/library/${id}`, body);
  const list = async (as: Who) => ((await (await w.get(as, '/me/library')).json()) as any).tanks;
  const publish = (as: Who, body: unknown) => send('POST', as, '/me/tanks', body);
  const addVersion = (as: Who, id: string, body: unknown) =>
    send('POST', as, `/me/tanks/${id}/versions`, body);
  const read = async (path: string) =>
    (await w.app.request(path, { headers: { Origin: GAME } })).json() as Promise<any>;
  return { ...w, add, replace, list, publish, addVersion, read };
}

describe('cleanRemixMark', () => {
  test('takes a built-in id and a workshop mark, cleans the name', () => {
    expect(cleanRemixMark(builtin)).toEqual(builtin);
    expect(cleanRemixMark(workshop('Abc_-123', 3, '  Foam\n Fort  '))).toEqual(
      workshop('Abc_-123', 3, 'Foam Fort'),
    );
  });

  test('refuses an odd mark', () => {
    const bad = [
      null,
      'builtin',
      [],
      {},
      { kind: 'builtin' },
      { kind: 'builtin', id: 'not-a-built-in' },
      ...BOSSES.map((boss) => ({ kind: 'builtin', id: boss.id })),
      { kind: 'builtin', id: BUILTIN, version: 1 },
      { kind: 'builtin', id: BUILTIN, extra: 1 },
      { kind: 'other', id: BUILTIN },
      { kind: 'workshop', id: 'abc', version: 1 },
      { ...workshop('abc'), extra: 1 },
      workshop('', 1),
      workshop('a b', 1),
      workshop('x'.repeat(65), 1),
      workshop('abc', 0),
      workshop('abc', -1),
      workshop('abc', 1.5),
      workshop('abc', 1, '   '),
      { ...workshop('abc'), version: '1' },
      { ...workshop('abc'), name: 7 },
    ];
    for (const mark of bad) expect(cleanRemixMark(mark), JSON.stringify(mark)).toBeNull();
  });
});

describe('the remix mark of a library tank', () => {
  test('an added tank keeps either mark and lists it', async () => {
    const w = world();
    const ann = w.login({ discordId: '9101', handle: 'Ann' });
    const a = await w.add(ann, { name: 'One', code: code(), remixOf: builtin });
    expect(a.status).toBe(201);
    expect(await a.json()).toMatchObject({ name: 'One', remixOf: builtin });
    const b = await w.add(ann, { name: 'Two', code: code(), remixOf: workshop('Wk1', 2, 'Foam') });
    expect(b.status).toBe(201);
    const listed = await w.list(ann);
    expect(listed.find((t: any) => t.name === 'One').remixOf).toEqual(builtin);
    expect(listed.find((t: any) => t.name === 'Two').remixOf).toEqual(workshop('Wk1', 2, 'Foam'));
    const plain = await w.add(ann, { name: 'Plain', code: code() });
    expect('remixOf' in ((await plain.json()) as object)).toBe(false);
  });

  test('an odd mark, a fake built-in id and an unknown field are refused', async () => {
    const w = world();
    const ann = w.login({ discordId: '9102', handle: 'Ann' });
    for (const remixOf of [
      { kind: 'builtin', id: 'nope' },
      { kind: 'workshop', id: 'abc', version: 0, name: 'X' },
      { kind: 'workshop', id: 'abc', version: 1 },
      'builtin',
      null,
    ]) {
      const response = await w.add(ann, { name: 'X', code: code(), remixOf });
      expect(response.status, JSON.stringify(remixOf)).toBe(400);
      expect(await response.json()).toMatchObject({ error: 'bad_remix', field: 'remixOf' });
    }
    const unknown = await w.add(ann, { name: 'X', code: code(), remix: builtin });
    expect(unknown.status).toBe(400);
    expect(await w.list(ann)).toEqual([]);
  });

  test('a replace without the mark keeps it; one with a mark stores it', async () => {
    const w = world();
    const ann = w.login({ discordId: '9103', handle: 'Ann' });
    const made = (await (
      await w.add(ann, { name: 'Mine', code: code(), remixOf: builtin })
    ).json()) as any;
    const same = await w.replace(ann, made.id, { name: 'Renamed', code: code() });
    expect(same.status).toBe(200);
    expect(await same.json()).toMatchObject({ name: 'Renamed', remixOf: builtin });
    const moved = await w.replace(ann, made.id, {
      name: 'Renamed',
      code: code(),
      remixOf: workshop('Wk9', 4, 'Other'),
    });
    expect(((await moved.json()) as any).remixOf).toEqual(workshop('Wk9', 4, 'Other'));
    expect((await w.list(ann))[0].remixOf).toEqual(workshop('Wk9', 4, 'Other'));
  });
});

describe('the remix mark of a published tank', () => {
  test('a first publish sets it, a new version keeps it', async () => {
    const w = world();
    const ann = w.login({ discordId: '9201', handle: 'Ann' });
    const original = addTank(w.connection, addUser(w.connection), { name: 'Foam' });
    const made = await w.publish(ann, {
      name: 'Foam Remix',
      code: code(),
      remixOf: workshop(original, 1, 'ignored'),
    });
    expect(made.status).toBe(201);
    const { id } = (await made.json()) as any;
    const row = w.connection.db.select().from(tanks).where(eq(tanks.id, id)).get()!;
    expect([row.remixOfTankId, row.remixOfVersion, row.remixOfBuiltin]).toEqual([
      original,
      1,
      null,
    ]);

    const next = await w.addVersion(ann, id, { code: code() });
    expect(next.status).toBe(201);
    const after = w.connection.db.select().from(tanks).where(eq(tanks.id, id)).get()!;
    expect([after.remixOfTankId, after.remixOfVersion, after.remixOfBuiltin]).toEqual([
      original,
      1,
      null,
    ]);
    // A version takes no mark.
    expect((await w.addVersion(ann, id, { code: code(), remixOf: builtin })).status).toBe(400);
  });

  test('a built-in mark is stored as the built-in id alone', async () => {
    const w = world();
    const ann = w.login({ discordId: '9202', handle: 'Ann' });
    const made = await w.publish(ann, { name: 'Pops Remix', code: code(), remixOf: builtin });
    expect(made.status).toBe(201);
    const row = w.connection.db
      .select()
      .from(tanks)
      .where(eq(tanks.id, ((await made.json()) as any).id))
      .get()!;
    expect([row.remixOfTankId, row.remixOfVersion, row.remixOfBuiltin]).toEqual([
      null,
      null,
      BUILTIN,
    ]);
  });

  test('an odd mark, a missing original or version, and a fake built-in id are refused', async () => {
    const w = world();
    const ann = w.login({ discordId: '9203', handle: 'Ann' });
    const original = addTank(w.connection, addUser(w.connection), { name: 'Foam' });
    for (const remixOf of [
      { kind: 'builtin', id: 'nope' },
      { kind: 'workshop', id: original, version: 0, name: 'X' },
      { kind: 'workshop', id: original, extra: 1 },
      workshop('NoSuchTank'),
      workshop(original, 2),
    ]) {
      const response = await w.publish(ann, { name: 'X', code: code(), remixOf });
      expect(response.status, JSON.stringify(remixOf)).toBe(400);
      expect(await response.json()).toMatchObject({ error: 'bad_remix', field: 'remixOf' });
    }
    expect(w.connection.db.select().from(tanks).all().length).toBe(1);
  });

  test('the public reads show the mark; a removed original gives removed and its name', async () => {
    const w = world();
    const ann = w.login({ discordId: '9204', handle: 'Ann' });
    const original = addTank(w.connection, addUser(w.connection), { name: 'Foam' });
    const viaWorkshop = (
      (await (
        await w.publish(ann, { name: 'Remix A', code: code(), remixOf: workshop(original, 1, 'x') })
      ).json()) as any
    ).id;
    const viaBuiltin = (
      (await (
        await w.publish(ann, { name: 'Remix B', code: code(), remixOf: builtin })
      ).json()) as any
    ).id;
    const plain = ((await (await w.publish(ann, { name: 'Plain', code: code() })).json()) as any)
      .id;

    const live = { kind: 'workshop', id: original, version: 1, name: 'Foam' };
    expect((await w.read(`/tanks/${viaWorkshop}`)).remixOf).toEqual(live);
    expect((await w.read(`/tanks/${viaWorkshop}/versions/1`)).remixOf).toEqual(live);
    expect((await w.read(`/tanks/${viaBuiltin}`)).remixOf).toEqual(builtin);
    expect('remixOf' in (await w.read(`/tanks/${plain}`))).toBe(false);
    const items = (await w.read('/tanks')).items as any[];
    expect(items.find((t) => t.id === viaWorkshop).remixOf).toEqual(live);
    expect(items.find((t) => t.id === viaBuiltin).remixOf).toEqual(builtin);
    expect('remixOf' in items.find((t) => t.id === plain)).toBe(false);

    w.connection.db
      .update(tanks)
      .set({ removedAt: NOW + 1, removedBy: ann.userId })
      .where(eq(tanks.id, original))
      .run();
    const gone = { ...live, removed: true };
    expect((await w.read(`/tanks/${viaWorkshop}`)).remixOf).toEqual(gone);
    expect(
      ((await w.read('/tanks')).items as any[]).find((t) => t.id === viaWorkshop).remixOf,
    ).toEqual(gone);
    // The original itself is not public any more: the game reads that as "removed" too.
    expect(
      (await w.app.request(`/tanks/${original}/versions/1`, { headers: { Origin: GAME } })).status,
    ).toBe(404);
  });
});
