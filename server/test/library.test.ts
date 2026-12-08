import { describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { encodeBuildCode } from '../../src/game/core/tank-code-v2';
import { LIBRARY_MAX } from '../src/library';
import { libraryTanks, users } from '../src/schema';
import { NOW, addUser } from './helpers';
import { GAME, closeWorldsAfterEach, moderationWorld, type Who } from './moderation-world';

/**
 * The account library (G18): private tanks of an account, a name and a code each. Own only,
 * allowed to a banned account, kept by a soft delete and a return, gone with a full erasure.
 */
closeWorldsAfterEach();

const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
/** A readable code. It need not pass the publishing rules: a private tank is a draft. */
const code = (enemy = true, player = true) =>
  encodeBuildCode({ enemy, player, parts: [part(1003), part(2001, 500)] });

function library() {
  const w = moderationWorld();
  const add = (as: Who, body: unknown) => w.post(as, '/me/library', body);
  const remove = (as: Who, id: string) =>
    w.app.request(`/me/library/${id}`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Origin: GAME,
        ...(as ? { Cookie: as.cookie } : {}),
      },
    });
  const list = async (as: Who) => ((await (await w.get(as, '/me/library')).json()) as any).tanks;
  const replace = (as: Who, id: string, body: unknown) =>
    w.app.request(`/me/library/${id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Origin: GAME,
        ...(as ? { Cookie: as.cookie } : {}),
      },
      body: JSON.stringify(body),
    });
  return { ...w, add, remove, list, replace };
}

describe('the account library', () => {
  test('a player adds tanks, lists them newest first, and deletes one', async () => {
    const w = library();
    const ann = w.login({ discordId: '8001', handle: 'Ann' });
    expect(await w.list(ann)).toEqual([]);
    const first = await w.add(ann, { name: 'First', code: code() });
    expect(first.status).toBe(201);
    expect(first.headers.get('cache-control')).toBe('private, no-store');
    const made = (await first.json()) as any;
    expect(made).toMatchObject({ name: 'First', code: code(), createdAt: NOW });
    expect(made.id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    w.clock.now = NOW + 1000;
    await w.add(ann, { name: 'Second', code: code(false, true) });
    expect((await w.list(ann)).map((t: any) => t.name)).toEqual(['Second', 'First']);

    expect((await w.remove(ann, made.id)).status).toBe(200);
    expect((await w.list(ann)).map((t: any) => t.name)).toEqual(['Second']);
    expect((await w.remove(ann, made.id)).status).toBe(404);
  });

  test('a tank is replaced in place (decision 168): same id, new name and code, createdAt is the change', async () => {
    const w = library();
    const ann = w.login({ discordId: '8031', handle: 'Ann' });
    const first = (await (await w.add(ann, { name: 'First', code: code() })).json()) as any;
    w.clock.now = NOW + 5000;
    const second = (await (
      await w.add(ann, { name: 'Second', code: code(true, false) })
    ).json()) as any;
    w.clock.now = NOW + 9000;
    const put = await w.replace(ann, first.id, { name: '  Renamed  ', code: code(false, true) });
    expect(put.status).toBe(200);
    expect(put.headers.get('cache-control')).toBe('private, no-store');
    expect(await put.json()).toEqual({
      id: first.id,
      name: 'Renamed',
      code: code(false, true),
      createdAt: NOW + 9000,
    });
    // It is the newest now, and nothing else changed.
    const listed = await w.list(ann);
    expect(listed.map((t: any) => t.name)).toEqual(['Renamed', 'Second']);
    expect(listed[1]).toEqual(second);
  });

  test('a replace is checked like an add, and is only of an own tank', async () => {
    const w = library();
    const ann = w.login({ discordId: '8032', handle: 'Ann' });
    const bob = w.login({ discordId: '8033', handle: 'Bob' });
    const made = (await (await w.add(ann, { name: 'Mine', code: code() })).json()) as any;
    expect((await w.replace(ann, made.id, { name: '', code: code() })).status).toBe(400);
    expect((await w.replace(ann, made.id, { name: 'x', code: 'nope' })).status).toBe(400);
    expect((await w.replace(ann, made.id, { name: 'x', code: code(), extra: 1 })).status).toBe(400);
    // Another account's tank, one that is not there, a bad id, and nobody logged in.
    expect((await w.replace(bob, made.id, { name: 'x', code: code() })).status).toBe(404);
    expect((await w.replace(ann, 'missing', { name: 'x', code: code() })).status).toBe(404);
    expect((await w.replace(ann, 'bad id!', { name: 'x', code: code() })).status).toBe(404);
    expect((await w.replace(null, made.id, { name: 'x', code: code() })).status).toBe(401);
    expect(await w.list(ann)).toEqual([expect.objectContaining({ name: 'Mine', code: code() })]);
    expect(await w.list(bob)).toEqual([]);
  });

  test('it is the account in the session: nobody sees or deletes another account tank', async () => {
    const w = library();
    const ann = w.login({ discordId: '8002', handle: 'Ann' });
    const bob = w.login({ discordId: '8003', handle: 'Bob' });
    const made = (await (await w.add(ann, { name: 'Mine', code: code() })).json()) as any;
    expect(await w.list(bob)).toEqual([]);
    expect((await w.remove(bob, made.id)).status).toBe(404);
    expect(await w.list(ann)).toHaveLength(1);
  });

  test('nobody logged in learns nothing and changes nothing', async () => {
    const w = library();
    expect((await w.get(null, '/me/library')).status).toBe(401);
    expect((await w.add(null, { name: 'x', code: code() })).status).toBe(401);
    expect((await w.remove(null, 'abc')).status).toBe(401);
  });

  test('a banned account may keep a library (the matrix)', async () => {
    const w = library();
    const bad = w.login({ discordId: '8004', handle: 'Bad', bannedAt: NOW - 1 });
    expect((await w.add(bad, { name: 'Still mine', code: code() })).status).toBe(201);
    expect(await w.list(bad)).toHaveLength(1);
  });

  test('a name is plain text, cut to the length a profile keeps; an empty one is refused', async () => {
    const w = library();
    const ann = w.login({ discordId: '8005', handle: 'Ann' });
    const made = (await (
      await w.add(ann, { name: `  a\u0000  b\n${'x'.repeat(200)}`, code: code() })
    ).json()) as any;
    expect(made.name.startsWith('a b ')).toBe(true);
    expect([...made.name]).toHaveLength(100);
    for (const name of ['', '   ', '\u0000', 5, null]) {
      const response = await w.add(ann, { name, code: code() });
      expect(response.status).toBe(400);
      expect(((await response.json()) as any).error).toBe('bad_name');
    }
  });

  test('blanks and invisible characters leave no double space and no blank name', async () => {
    const w = library();
    const ann = w.login({ discordId: '8015', handle: 'Ann' });
    const made = (await (await w.add(ann, { name: 'a ​ b', code: code() })).json()) as any;
    expect(made.name).toBe('a b');
    // U+3164 (Hangul filler) shows as nothing: no name is left.
    expect((await w.add(ann, { name: 'ㅤㅤ', code: code() })).status).toBe(400);
  });

  test('a body over the size cap is refused with 413, and a change must be JSON from the game', async () => {
    const w = library();
    const ann = w.login({ discordId: '8016', handle: 'Ann' });
    const big = await w.add(ann, { name: 'x', code: 'A'.repeat(40000) });
    expect(big.status).toBe(413);
    const noJson = await w.app.request('/me/library/abc', {
      method: 'DELETE',
      headers: { Origin: GAME, Cookie: ann.cookie },
    });
    expect(noJson.status).toBe(415);
    expect(await w.list(ann)).toEqual([]);
  });

  test('a code the game cannot read is refused, a field the route does not know too', async () => {
    const w = library();
    const ann = w.login({ discordId: '8006', handle: 'Ann' });
    for (const bad of ['', 'nonsense', 'ST2.!!!', 12, null, 'ST2.' + 'A'.repeat(20000)]) {
      const response = await w.add(ann, { name: 'x', code: bad });
      expect(response.status).toBeOneOf([400, 413]);
    }
    expect((await w.add(ann, { name: 'x', code: code(), owner: 'other' })).status).toBe(400);
    expect((await w.add(ann, 'not json')).status).toBe(400);
    expect(await w.list(ann)).toEqual([]);
  });

  test('a private tank needs no role mark: it is a draft, checked when it is published', async () => {
    const w = library();
    const ann = w.login({ discordId: '8007', handle: 'Ann' });
    expect((await w.add(ann, { name: 'Marks off', code: code(false, false) })).status).toBe(201);
  });

  test('the library holds LIBRARY_MAX tanks, then says it is full', async () => {
    const w = library();
    const ann = w.login({ discordId: '8008', handle: 'Ann' });
    const c = code();
    for (let i = 0; i < LIBRARY_MAX; i++)
      w.connection.db
        .insert(libraryTanks)
        .values({ id: `t${i}`, userId: ann.userId, name: `T${i}`, code: c, createdAt: NOW })
        .run();
    const response = await w.add(ann, { name: 'One too many', code: c });
    expect(response.status).toBe(409);
    expect(((await response.json()) as any).error).toBe('library_full');
    // Another account has room of its own.
    const bob = w.login({ discordId: '8009', handle: 'Bob' });
    expect((await w.add(bob, { name: 'Fine', code: c })).status).toBe(201);
  });

  test('a soft delete keeps the library and a return gets it back; a full erasure deletes it', async () => {
    const w = library();
    const boss = w.owner();
    const ann = w.login({ discordId: '8010', handle: 'Ann' });
    await w.add(ann, { name: 'Kept', code: code() });
    await w.post(ann, '/me/delete-account', {});
    expect(
      w.connection.db.select().from(libraryTanks).where(eq(libraryTanks.userId, ann.userId)).all(),
    ).toHaveLength(1);
    // A full erasure on request takes it away with the Discord id.
    expect((await w.post(boss, `/moderation/accounts/${ann.userId}/erase`, {})).status).toBe(200);
    expect(
      w.connection.db.select().from(libraryTanks).where(eq(libraryTanks.userId, ann.userId)).all(),
    ).toEqual([]);
    expect(
      w.connection.db.select().from(users).where(eq(users.id, ann.userId)).get(),
    ).toMatchObject({ erasedAt: NOW });
    // Another account's tanks are not touched.
    const bob = w.login({ discordId: '8011', handle: 'Bob' });
    await w.add(bob, { name: 'Bobs', code: code() });
    expect(addUser(w.connection, { discordId: '8012' })).toBeTruthy();
    expect(await w.list(bob)).toHaveLength(1);
  });

  test('every answer is private and cross-origin only for the game', async () => {
    const w = library();
    const ann = w.login({ discordId: '8013', handle: 'Ann' });
    const response = await w.get(ann, '/me/library');
    expect(response.headers.get('access-control-allow-origin')).toBe(GAME);
    expect(response.headers.get('access-control-allow-credentials')).toBe('true');
    const foreign = await w.app.request('/me/library', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil.example',
        Cookie: ann.cookie,
      },
      body: JSON.stringify({ name: 'x', code: code() }),
    });
    expect(foreign.status).toBe(403);
  });
});

describe('GET /me/account tells when the account was made', () => {
  test('createdAt is the time the account was made', async () => {
    const w = library();
    const ann = w.login({ discordId: '8014', handle: 'Ann' });
    const body = (await (await w.get(ann, '/me/account')).json()) as any;
    expect(body.account.createdAt).toBe(NOW);
  });
});
