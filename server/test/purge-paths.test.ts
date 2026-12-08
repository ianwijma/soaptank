import { afterEach, describe, expect, test } from 'bun:test';
import type { Connection } from '../src/db';
import { newId } from '../src/ids';
import { purgePathsOfAccount, purgePathsOfTank } from '../src/removal';
import { NOW, addTank, addUser, throwawayDatabase } from './helpers';

/**
 * Which addresses the cache must forget when a tank is removed or restored and when an account is
 * deleted, returns or is erased (docs/backend-security.md, section 7). A pack is cached for a day,
 * so a tank that sits in one must take the pack's addresses with it.
 */
const open: Connection[] = [];
afterEach(() => {
  for (const connection of open.splice(0)) connection.close();
});
function database() {
  const connection = throwawayDatabase();
  open.push(connection);
  return connection;
}

/** A pack of the given week with one entry for each given tank. */
function pack(connection: Connection, week: string, tankIds: string[]) {
  const id = newId();
  connection.sqlite.run("insert into packs values (?, 'weekly-top', ?, 3, ?)", [id, week, NOW]);
  tankIds.forEach((tankId, rank) =>
    connection.sqlite.run("insert into pack_entries values (?, 1, ?, ?, 1, 'A', 'Ada', 'c')", [
      id,
      rank + 1,
      tankId,
    ]),
  );
}

describe('purgePathsOfTank', () => {
  test('a tank in no pack: the tank, its versions and its maker page', () => {
    const connection = database();
    const maker = addUser(connection);
    const tank = addTank(connection, maker);
    expect(purgePathsOfTank(connection, tank)).toEqual([
      `/tanks/${tank}`,
      `/tanks/${tank}/versions/1`,
      `/publishers/${maker}`,
    ]);
  });

  test('a tank in packs: the pack list and the pack of each week it is in, once each', () => {
    const connection = database();
    const maker = addUser(connection);
    const tank = addTank(connection, maker);
    const other = addTank(connection, maker);
    pack(connection, '2026-W20', [tank, other]);
    pack(connection, '2026-W22', [tank]);
    pack(connection, '2026-W21', [other]);
    expect(purgePathsOfTank(connection, tank)).toEqual([
      `/tanks/${tank}`,
      `/tanks/${tank}/versions/1`,
      `/publishers/${maker}`,
      '/packs',
      '/packs/2026-W20',
      '/packs/2026-W22',
    ]);
  });

  test('a tank that is not there still gives its own addresses, and no maker page', () => {
    expect(purgePathsOfTank(database(), 'gone')).toEqual(['/tanks/gone']);
  });
});

describe('purgePathsOfAccount', () => {
  test('the maker page once, then every tank with its versions and packs', () => {
    const connection = database();
    const maker = addUser(connection);
    const a = addTank(connection, maker, { name: 'A' });
    const b = addTank(connection, maker, { name: 'B' });
    pack(connection, '2026-W20', [a, b]);
    const paths = purgePathsOfAccount(connection, maker);
    expect(paths[0]).toBe(`/publishers/${maker}`);
    expect(paths.filter((p) => p === `/publishers/${maker}`)).toHaveLength(1);
    expect(paths.filter((p) => p === '/packs/2026-W20')).toHaveLength(1);
    expect(new Set(paths).size).toBe(paths.length);
    for (const tank of [a, b])
      expect(paths).toEqual(
        expect.arrayContaining([`/tanks/${tank}`, `/tanks/${tank}/versions/1`]),
      );
  });

  test('an account with no tank still has a page to forget', () => {
    const connection = database();
    const maker = addUser(connection);
    expect(purgePathsOfAccount(connection, maker)).toEqual([`/publishers/${maker}`]);
  });
});
