import { afterEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import type { Connection } from '../src/db';
import { newId } from '../src/ids';
import { packEntries, packs, tanks, tankVersions, users } from '../src/schema';
import { NOW, addTank, addUser, throwawayDatabase } from './helpers';

const open: Connection[] = [];
afterEach(() => {
  for (const connection of open.splice(0)) connection.close();
});
function database() {
  const connection = throwawayDatabase();
  open.push(connection);
  return connection;
}
/** Runs a statement the database must refuse, and returns the message it gave. */
function refused(connection: Connection, sql: string, ...params: (string | number | null)[]) {
  try {
    connection.sqlite.run(sql, params);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error(`The database accepted: ${sql}`);
}

describe('users', () => {
  test('a handle is unique whatever its case, and so is a Discord id', () => {
    const c = database();
    addUser(c, { handle: 'Ada', discordId: 'd1' });
    expect(() => addUser(c, { handle: 'ADA' })).toThrow(/UNIQUE/);
    expect(() => addUser(c, { discordId: 'd1' })).toThrow(/UNIQUE/);
  });

  test('many accounts can have no handle yet, or no Discord id any more', () => {
    const c = database();
    for (let i = 0; i < 3; i++) addUser(c);
    expect(c.db.select().from(users).all()).toHaveLength(3);
  });

  test('the role is one of the three', () => {
    const c = database();
    for (const role of ['player', 'moderator', 'owner'] as const) addUser(c, { role });
    expect(refused(c, "insert into users (id, role, created_at) values ('x', 'admin', 1)")).toMatch(
      /users_role_known/,
    );
  });

  test('a deleted account keeps no Discord id and no handle, and its row stays', () => {
    const c = database();
    const id = addUser(c, { handle: 'Ada', discordId: 'd1' });
    expect(refused(c, 'update users set deleted_at = 5 where id = ?', id)).toMatch(
      /users_deleted_keeps_no_personal_data/,
    );
    c.sqlite.run('update users set deleted_at = 5, handle = null, discord_id = null where id = ?', [
      id,
    ]);
    expect(refused(c, 'delete from users where id = ?', id)).toMatch(/never deleted/);
  });
});

describe('tanks and versions', () => {
  test('a tank and its first version go in together, and the tank needs a user that exists', () => {
    const c = database();
    const owner = addUser(c);
    const id = addTank(c, owner, { name: 'Bubble', tier: 3, enemy: true, player: true });
    const [tank] = c.db.select().from(tanks).where(eq(tanks.id, id)).all();
    expect(tank).toMatchObject({
      name: 'Bubble',
      latestVersion: 1,
      hiddenFromPublisherPage: false,
    });
    const [version] = c.db.select().from(tankVersions).where(eq(tankVersions.tankId, id)).all();
    expect(version).toMatchObject({ usableAsEnemy: true, usableByPlayer: true, tier: 3 });
    expect(() => addTank(c, 'nobody')).toThrow(/FOREIGN KEY/);
  });

  test('a tank whose latest version does not exist cannot be saved', () => {
    const c = database();
    const owner = addUser(c);
    expect(() =>
      c.db.transaction((tx) => {
        tx.insert(tanks)
          .values({
            id: 't',
            ownerId: owner,
            name: 'x',
            latestVersion: 1,
            createdAt: NOW,
            updatedAt: NOW,
          })
          .run();
      }),
    ).toThrow(/FOREIGN KEY/);
    expect(c.db.select().from(tanks).all()).toHaveLength(0);
  });

  test('a new version is a new row, and the tank then points at it', () => {
    const c = database();
    const id = addTank(c, addUser(c));
    c.db.transaction((tx) => {
      tx.insert(tankVersions)
        .values({
          tankId: id,
          version: 2,
          code: 'ST2.second',
          usableAsEnemy: true,
          usableByPlayer: true,
          changeNote: 'Faster',
          publishedAt: NOW + 1,
          tier: 2,
          stats: '{}',
          statsVersion: 1,
        })
        .run();
      tx.update(tanks)
        .set({ latestVersion: 2, updatedAt: NOW + 1 })
        .where(eq(tanks.id, id))
        .run();
    });
    expect(c.db.select().from(tankVersions).where(eq(tankVersions.tankId, id)).all()).toHaveLength(
      2,
    );
    expect(() =>
      c.db.update(tanks).set({ latestVersion: 3 }).where(eq(tanks.id, id)).run(),
    ).toThrow(/FOREIGN KEY/);
  });

  test('a version number is used once per tank', () => {
    const c = database();
    const id = addTank(c, addUser(c));
    expect(() =>
      c.db
        .insert(tankVersions)
        .values({
          tankId: id,
          version: 1,
          code: 'x',
          usableAsEnemy: true,
          usableByPlayer: false,
          publishedAt: NOW,
          tier: 1,
          stats: '{}',
          statsVersion: 1,
        })
        .run(),
    ).toThrow(/UNIQUE|PRIMARY/);
  });

  test('a published version never changes in what was published', () => {
    const c = database();
    const id = addTank(c, addUser(c));
    const other = addTank(c, addUser(c));
    for (const change of [
      "code = 'ST2.other'",
      'usable_as_enemy = 1 - usable_as_enemy',
      'usable_by_player = 1 - usable_by_player',
      "change_note = 'edited'",
      'published_at = published_at + 1',
      'version = 7',
      `tank_id = '${other}'`,
    ])
      expect(refused(c, `update tank_versions set ${change} where tank_id = ?`, id)).toMatch(
        /never changes/,
      );
  });

  test('writing a version back as it is, with only the cached part changed, is allowed', () => {
    const c = database();
    const id = addTank(c, addUser(c));
    c.sqlite.run(
      'update tank_versions set code = code, change_note = change_note, tier = 2 where tank_id = ?',
      [id],
    );
    expect(c.sqlite.query('select tier from tank_versions').get()).toEqual({ tier: 2 });
  });

  test('but its cached tier and stats can be recalculated', () => {
    const c = database();
    const id = addTank(c, addUser(c), { tier: 2 });
    c.sqlite.run(
      'update tank_versions set tier = 3, stats = \'{"a":1}\', stats_version = 2 where tank_id = ?',
      [id],
    );
    expect(c.sqlite.query('select tier, stats_version from tank_versions').get()).toEqual({
      tier: 3,
      stats_version: 2,
    });
  });

  test('a tank and a version cannot be erased', () => {
    const c = database();
    const id = addTank(c, addUser(c));
    expect(refused(c, 'delete from tank_versions where tank_id = ?', id)).toMatch(/never erased/);
    expect(refused(c, 'delete from tanks where id = ?', id)).toMatch(/never erased/);
  });

  test('a tank keeps its owner', () => {
    const c = database();
    const id = addTank(c, addUser(c));
    const other = addUser(c);
    expect(refused(c, 'update tanks set owner_id = ? where id = ?', other, id)).toMatch(
      /keeps the account/,
    );
  });

  test('removal hides: it names who removed the tank, and both or neither are set', () => {
    const c = database();
    const moderator = addUser(c, { role: 'moderator' });
    const id = addTank(c, addUser(c));
    expect(refused(c, 'update tanks set removed_at = 5 where id = ?', id)).toMatch(
      /tanks_removal_is_whole/,
    );
    c.sqlite.run('update tanks set removed_at = 5, removed_by = ? where id = ?', [moderator, id]);
    c.sqlite.run('update tanks set removed_at = null, removed_by = null where id = ?', [id]);
  });

  test('the marks are flags, the tier is 1 to 8 and a version starts at 1', () => {
    const c = database();
    const id = addTank(c, addUser(c));
    expect(refused(c, 'update tank_versions set tier = 9 where tank_id = ?', id)).toMatch(
      /tier_known/,
    );
    expect(refused(c, 'update tank_versions set tier = 0 where tank_id = ?', id)).toMatch(
      /tier_known/,
    );
    expect(
      refused(
        c,
        "insert into tank_versions values (?, 0, 'c', 1, 0, null, 1, 1, '{}', 1, null)",
        id,
      ),
    ).toMatch(/from_one/);
    expect(
      refused(
        c,
        "insert into tank_versions values (?, 5, 'c', 2, 0, null, 1, 1, '{}', 1, null)",
        id,
      ),
    ).toMatch(/marks_are_flags/);
  });

  test('a tank can be usable as an enemy, by the player, or both, and each is stored on its own', () => {
    const c = database();
    const owner = addUser(c);
    const pairs = [
      [true, false],
      [false, true],
      [true, true],
    ] as const;
    for (const [enemy, player] of pairs) {
      const id = addTank(c, owner, { enemy, player });
      const [row] = c.db.select().from(tankVersions).where(eq(tankVersions.tankId, id)).all();
      expect([row.usableAsEnemy, row.usableByPlayer]).toEqual([enemy, player]);
    }
  });
});

describe('reports', () => {
  test('a report needs a reporter and a tank, and handling is whole or not at all', () => {
    const c = database();
    const tank = addTank(c, addUser(c));
    const reporter = addUser(c);
    const moderator = addUser(c, { role: 'moderator' });
    const report = newId();
    c.sqlite.run(
      "insert into reports (id, tank_id, version, reporter_id, reason, created_at) values (?, ?, 1, ?, 'spam_or_copy', 1)",
      [report, tank, reporter],
    );
    expect(refused(c, "update reports set outcome = 'confirmed' where id = ?", report)).toMatch(
      /handling_is_whole/,
    );
    expect(
      refused(
        c,
        "update reports set outcome = 'maybe', handled_at = 2, handled_by = ? where id = ?",
        moderator,
        report,
      ),
    ).toMatch(/outcome_known/);
    c.sqlite.run(
      "update reports set outcome = 'confirmed', handled_at = 2, handled_by = ? where id = ?",
      [moderator, report],
    );
    expect(
      refused(
        c,
        "insert into reports (id, tank_id, reporter_id, reason, created_at) values ('r2', ?, 'nobody', 'spam_or_copy', 1)",
        tank,
      ),
    ).toMatch(/FOREIGN KEY/);
  });

  test('a report about a version that does not exist is refused', () => {
    const c = database();
    const tank = addTank(c, addUser(c));
    expect(
      refused(
        c,
        "insert into reports (id, tank_id, version, reporter_id, reason, created_at) values ('r', ?, 7, ?, 'spam_or_copy', 1)",
        tank,
        addUser(c),
      ),
    ).toMatch(/FOREIGN KEY/);
  });
});

describe('use counters', () => {
  test('a run counts a tank once, so a resend is refused', () => {
    const c = database();
    const tank = addTank(c, addUser(c));
    const insert = () =>
      c.sqlite.run("insert into use_runs values ('run-1', ?, 1, 'chosen', 5)", [tank]);
    insert();
    expect(insert).toThrow(/UNIQUE|PRIMARY/);
    c.sqlite.run("insert into use_runs values ('run-1', ?, 1, 'pack', 5)", [
      addTank(c, addUser(c)),
    ]);
    c.sqlite.run("insert into use_runs values ('run-2', ?, 1, 'chosen', 5)", [tank]);
  });

  test('daily counts are one row per version, day and kind, with a real date and no negatives', () => {
    const c = database();
    const tank = addTank(c, addUser(c));
    c.sqlite.run("insert into use_counts values (?, 1, '2026-12-07', 'chosen', 3)", [tank]);
    c.sqlite.run("insert into use_counts values (?, 1, '2026-12-07', 'pack', 1)", [tank]);
    expect(() =>
      c.sqlite.run("insert into use_counts values (?, 1, '2026-12-07', 'chosen', 1)", [tank]),
    ).toThrow(/UNIQUE|PRIMARY/);
    expect(
      refused(c, "insert into use_counts values (?, 1, 'yesterday', 'chosen', 1)", tank),
    ).toMatch(/is_a_date/);
    expect(
      refused(c, "insert into use_counts values (?, 1, '2026-12-08', 'chosen', -1)", tank),
    ).toMatch(/not_negative/);
    expect(
      refused(c, "insert into use_counts values (?, 1, '2026-12-08', 'other', 1)", tank),
    ).toMatch(/kind_known/);
  });

  test('a use of a version that does not exist is refused', () => {
    const c = database();
    const tank = addTank(c, addUser(c));
    expect(
      refused(c, "insert into use_counts values (?, 2, '2026-12-07', 'chosen', 1)", tank),
    ).toMatch(/FOREIGN KEY/);
  });
});

describe('packs', () => {
  function pack(c: Connection, week: string) {
    const id = newId();
    c.db.insert(packs).values({ id, kind: 'weekly-top', week, perTier: 10, builtAt: NOW }).run();
    return id;
  }

  test('one pack for a kind and a week: building again finds it', () => {
    const c = database();
    pack(c, '2026-W50');
    expect(() => pack(c, '2026-W50')).toThrow(/UNIQUE/);
    pack(c, '2026-W51');
  });

  test('an entry is its own copy and a tank is in a pack once', () => {
    const c = database();
    const tank = addTank(c, addUser(c));
    const id = pack(c, '2026-W50');
    const entry = {
      packId: id,
      tier: 1,
      rank: 1,
      tankId: tank,
      version: 1,
      name: 'Bubble',
      publisherHandle: 'Ada',
      code: 'ST2.example',
    };
    c.db.insert(packEntries).values(entry).run();
    expect(() =>
      c.db
        .insert(packEntries)
        .values({ ...entry, rank: 2 })
        .run(),
    ).toThrow(/UNIQUE/);
    expect(() =>
      c.db
        .insert(packEntries)
        .values({ ...entry, tier: 9 })
        .run(),
    ).toThrow(/tier_known/);
  });

  test('a built pack and its entries never change and are never erased', () => {
    const c = database();
    const tank = addTank(c, addUser(c));
    const id = pack(c, '2026-W50');
    c.db
      .insert(packEntries)
      .values({
        packId: id,
        tier: 1,
        rank: 1,
        tankId: tank,
        version: 1,
        name: 'A',
        publisherHandle: 'Ada',
        code: 'c',
      })
      .run();
    expect(refused(c, "update packs set week = 'x' where id = ?", id)).toMatch(/never changes/);
    expect(refused(c, "update pack_entries set code = 'd' where pack_id = ?", id)).toMatch(
      /own copy/,
    );
    expect(
      refused(c, "update pack_entries set publisher_handle = 'Eve' where pack_id = ?", id),
    ).toMatch(/own copy/);
    expect(refused(c, 'delete from packs where id = ?', id)).toMatch(/kept for good/);
    expect(refused(c, "update pack_entries set name = 'B' where pack_id = ?", id)).toMatch(
      /own copy/,
    );
    expect(refused(c, 'delete from pack_entries where pack_id = ?', id)).toMatch(/kept for good/);
  });

  test('when a publisher deletes the account, the handle is erased from the packs built before', () => {
    const c = database();
    const owner = addUser(c, { handle: 'Ada' });
    const tank = addTank(c, owner);
    const id = pack(c, '2026-W50');
    c.sqlite.run("insert into pack_entries values (?, 1, 1, ?, 1, 'A', 'Ada', 'c')", [id, tank]);
    c.sqlite.run('update users set deleted_at = 9, handle = null where id = ?', [owner]);
    c.sqlite.run('update pack_entries set publisher_handle = null where pack_id = ?', [id]);
    expect(c.sqlite.query('select publisher_handle, name, code from pack_entries').get()).toEqual({
      publisher_handle: null,
      name: 'A',
      code: 'c',
    });
  });
});

describe('the moderation log', () => {
  function entry(c: Connection, actor: string, action = 'tank_removed') {
    c.sqlite.run(
      "insert into moderation_log (actor_id, action, target_type, target_id, created_at) values (?, ?, 'tank', 't', 1)",
      [actor, action],
    );
    return c.sqlite.query<{ id: number }, []>('select max(id) as id from moderation_log').get()!.id;
  }

  test('an entry names its actor and one of the known actions', () => {
    const c = database();
    const moderator = addUser(c, { role: 'moderator' });
    entry(c, moderator);
    expect(() => entry(c, moderator, 'tank_deleted')).toThrow(/action_known/);
    expect(() => entry(c, 'nobody')).toThrow(/FOREIGN KEY/);
  });

  test('it is append only: no erasing, no rewriting', () => {
    const c = database();
    const moderator = addUser(c, { role: 'moderator' });
    const id = entry(c, moderator);
    expect(refused(c, 'delete from moderation_log where id = ?', id)).toMatch(/never erased/);
    expect(
      refused(c, "update moderation_log set action = 'tank_restored' where id = ?", id),
    ).toMatch(/only ever gets/);
    expect(
      refused(c, 'update moderation_log set actor_id = ? where id = ?', addUser(c), id),
    ).toMatch(/only ever gets/);
  });

  test('the owner can mark an entry undone, once, with who did it', () => {
    const c = database();
    const owner = addUser(c, { role: 'owner' });
    const id = entry(c, addUser(c, { role: 'moderator' }));
    expect(refused(c, 'update moderation_log set undone_at = 9 where id = ?', id)).toMatch(
      /undo_is_whole/,
    );
    c.sqlite.run('update moderation_log set undone_at = 9, undone_by = ? where id = ?', [
      owner,
      id,
    ]);
    expect(
      refused(c, 'update moderation_log set undone_at = 10, undone_by = ? where id = ?', owner, id),
    ).toMatch(/only ever gets/);
  });

  test('what one moderator did in a period can be found by actor and time', () => {
    const c = database();
    const moderator = addUser(c, { role: 'moderator' });
    for (const at of [1, 5, 9])
      c.sqlite.run(
        "insert into moderation_log (actor_id, action, target_type, target_id, created_at) values (?, 'tank_removed', 'tank', 't', ?)",
        [moderator, at],
      );
    const found = c.sqlite
      .query(
        'select created_at from moderation_log where actor_id = ? and created_at between 2 and 9',
      )
      .all(moderator);
    expect(found).toEqual([{ created_at: 5 }, { created_at: 9 }]);
    const plan = c.sqlite
      .query<{ detail: string }, [string]>(
        'explain query plan select * from moderation_log where actor_id = ? and created_at between 2 and 9',
      )
      .all(moderator)
      .map((r) => r.detail)
      .join(' ');
    expect(plan).toContain('moderation_log_actor_idx');
  });
});
