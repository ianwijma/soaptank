import { describe, expect, test } from 'bun:test';
import { encodeBuildCode } from '../../src/game/core/tank-code-v2';
import { NOW } from './helpers';
import { GAME, closeWorldsAfterEach, moderationWorld, type Who } from './moderation-world';

/**
 * The kept mark of an own library tank (decisions 208 and 210): a tank kept from a removed workshop
 * tank carries its maker's name and the identity of the build it was kept with, so both follow the
 * account to other devices. The server only carries them.
 */
closeWorldsAfterEach();

const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
const code = (enemy = true, player = true) =>
  encodeBuildCode({ enemy, player, parts: [part(1003), part(2001, 500)] });
const BUILD = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';

function library() {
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
  return { ...w, add, replace, list };
}

describe('the kept mark of a library tank', () => {
  test('an added tank keeps its mark, and it is listed with it', async () => {
    const w = library();
    const ann = w.login({ discordId: '8101', handle: 'Ann' });
    const made = await w.add(ann, {
      name: 'Foam',
      code: code(),
      kept: { maker: 'Maker', build: BUILD },
    });
    expect(made.status).toBe(201);
    expect(await made.json()).toMatchObject({
      name: 'Foam',
      kept: { maker: 'Maker', build: BUILD },
    });
    expect(await w.list(ann)).toEqual([
      expect.objectContaining({ name: 'Foam', kept: { maker: 'Maker', build: BUILD } }),
    ]);
  });

  test('a tank with no mark has none in the list (no empty field)', async () => {
    const w = library();
    const ann = w.login({ discordId: '8102', handle: 'Ann' });
    await w.add(ann, { name: 'Plain', code: code() });
    const [tank] = await w.list(ann);
    expect('kept' in tank).toBe(false);
  });

  test('the maker is cleaned like a name: blanks folded, control characters out', async () => {
    const w = library();
    const ann = w.login({ discordId: '8103', handle: 'Ann' });
    const made = (await (
      await w.add(ann, {
        name: 'Foam',
        code: code(),
        kept: { maker: '  The\u0000   Maker\n', build: BUILD },
      })
    ).json()) as any;
    expect(made.kept.maker).toBe('The Maker');
  });

  test('a mark that is not what the game writes is refused, and nothing is added', async () => {
    const w = library();
    const ann = w.login({ discordId: '8104', handle: 'Ann' });
    for (const kept of [
      'Maker',
      null,
      [],
      {},
      { maker: 'Maker' },
      { build: BUILD },
      { maker: '', build: BUILD },
      { maker: '   ', build: BUILD },
      { maker: 5, build: BUILD },
      { maker: 'Maker', build: 'nope' },
      { maker: 'Maker', build: BUILD.toUpperCase() },
      { maker: 'Maker', build: `${BUILD}0` },
      { maker: 'Maker', build: BUILD, extra: 1 },
    ]) {
      const response = await w.add(ann, { name: 'Foam', code: code(), kept });
      expect(response.status, JSON.stringify(kept)).toBe(400);
      expect(((await response.json()) as any).error).toBe('bad_kept');
    }
    expect(await w.list(ann)).toEqual([]);
  });

  test('a replace with a mark stores it; one without leaves it as it is', async () => {
    const w = library();
    const ann = w.login({ discordId: '8105', handle: 'Ann' });
    const made = (await (
      await w.add(ann, { name: 'Foam', code: code(), kept: { maker: 'Maker', build: BUILD } })
    ).json()) as any;
    w.clock.now = NOW + 1000;
    // A device that does not know the mark renames the tank: the mark stays.
    const renamed = (await (
      await w.replace(ann, made.id, { name: 'Renamed', code: code() })
    ).json()) as any;
    expect(renamed.kept).toEqual({ maker: 'Maker', build: BUILD });
    expect((await w.list(ann))[0].kept).toEqual({ maker: 'Maker', build: BUILD });
    // A replace that carries one stores it.
    const other = 'ffffffffffffffffffffffffffffffff';
    const marked = (await (
      await w.replace(ann, made.id, {
        name: 'Renamed',
        code: code(),
        kept: { maker: 'Other', build: other },
      })
    ).json()) as any;
    expect(marked.kept).toEqual({ maker: 'Other', build: other });
    // A tank that never had one gets one by a replace that carries it.
    const plain = (await (await w.add(ann, { name: 'Plain', code: code() })).json()) as any;
    const got = (await (
      await w.replace(ann, plain.id, {
        name: 'Plain',
        code: code(),
        kept: { maker: 'Maker', build: BUILD },
      })
    ).json()) as any;
    expect(got.kept).toEqual({ maker: 'Maker', build: BUILD });
  });

  test('a bad mark on a replace is refused and changes nothing', async () => {
    const w = library();
    const ann = w.login({ discordId: '8106', handle: 'Ann' });
    const made = (await (
      await w.add(ann, { name: 'Foam', code: code(), kept: { maker: 'Maker', build: BUILD } })
    ).json()) as any;
    const response = await w.replace(ann, made.id, {
      name: 'Changed',
      code: code(),
      kept: { maker: 'Maker', build: 'nope' },
    });
    expect(response.status).toBe(400);
    expect(await w.list(ann)).toEqual([
      expect.objectContaining({ name: 'Foam', kept: { maker: 'Maker', build: BUILD } }),
    ]);
  });
});
