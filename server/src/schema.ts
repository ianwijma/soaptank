import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

/**
 * The tables, as the code reads and writes them. The tables themselves are made by the hand-written
 * migrations in `migrations/` (they also hold the checks and the triggers that keep "nothing is
 * ever erased" and "versions never change" true whatever calls the database). A test compares this
 * file with the migrated database's columns (names, types, required flags, keys) and index names;
 * the checks, triggers, collation and composite foreign keys live in the migration only.
 *
 * Times are whole milliseconds since 1970 (UTC); a `day` is 'YYYY-MM-DD' (UTC); flags are booleans
 * stored as 0 or 1.
 */

/**
 * A player. The Discord id and the handle are the personal details: both are erased when the
 * account is deleted (`deletedAt` set), and the row stays so the tanks can be shown under "deleted
 * user". `role` is the stored role; who is the owner is the permissions row's business.
 */
export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    discordId: text('discord_id'),
    handle: text('handle'),
    role: text('role', { enum: ['player', 'moderator', 'owner'] })
      .notNull()
      .default('player'),
    bannedAt: integer('banned_at'),
    createdAt: integer('created_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (t) => [
    uniqueIndex('users_discord_id_unique').on(t.discordId),
    uniqueIndex('users_handle_unique').on(t.handle),
  ],
);

/**
 * A published tank: one entry however many versions. The name belongs to the tank; the owner is the
 * account that first published it and never changes. `latestVersion` is the version cards, the tank
 * page and subscriptions use (the database checks that it exists). `removedAt` hides the tank from
 * everyone but the owner account of the site; nothing is erased.
 */
export const tanks = sqliteTable(
  'tanks',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id),
    name: text('name').notNull(),
    latestVersion: integer('latest_version').notNull(),
    hiddenFromPublisherPage: integer('hidden_from_publisher_page', { mode: 'boolean' })
      .notNull()
      .default(false),
    removedAt: integer('removed_at'),
    removedBy: text('removed_by').references(() => users.id),
    /** First published: the "newest" sort. */
    createdAt: integer('created_at').notNull(),
    /** Latest version published: the "latest updated" sort. */
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    index('tanks_owner_idx').on(t.ownerId),
    index('tanks_created_idx').on(t.createdAt),
    index('tanks_updated_idx').on(t.updatedAt),
  ],
);

/**
 * One version of a tank, fixed for good: the code, the two marks (decision 3b: usable as an enemy,
 * usable by the player, or both), the change note and the time never change. `tier`, `stats` and
 * `statsVersion` are a cached result of the build (recalculated when the formulas change):
 * `stats` is JSON of the stats for the marked roles.
 */
export const tankVersions = sqliteTable(
  'tank_versions',
  {
    tankId: text('tank_id')
      .notNull()
      .references(() => tanks.id),
    version: integer('version').notNull(),
    code: text('code').notNull(),
    usableAsEnemy: integer('usable_as_enemy', { mode: 'boolean' }).notNull(),
    usableByPlayer: integer('usable_by_player', { mode: 'boolean' }).notNull(),
    changeNote: text('change_note'),
    publishedAt: integer('published_at').notNull(),
    tier: integer('tier').notNull(),
    stats: text('stats').notNull(),
    statsVersion: integer('stats_version').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tankId, t.version] }),
    index('tank_versions_tier_idx').on(t.tier),
  ],
);

/** A report on a tank (and the version looked at, if any). It removes nothing by itself. */
export const reports = sqliteTable(
  'reports',
  {
    id: text('id').primaryKey(),
    tankId: text('tank_id')
      .notNull()
      .references(() => tanks.id),
    version: integer('version'),
    reporterId: text('reporter_id')
      .notNull()
      .references(() => users.id),
    reason: text('reason').notNull(),
    createdAt: integer('created_at').notNull(),
    handledBy: text('handled_by').references(() => users.id),
    handledAt: integer('handled_at'),
    outcome: text('outcome', { enum: ['confirmed', 'dismissed'] }),
  },
  (t) => [
    index('reports_tank_idx').on(t.tankId),
    index('reports_open_idx').on(t.handledAt, t.createdAt),
  ],
);

/**
 * One counted use: a run (its own unique id) and a tank, once. A resent report finds its row and
 * counts nothing twice. `kind` separates uses where the player chose the tank from uses that came
 * inside a pack. Rows older than the late-report limit can be dropped.
 */
export const useRuns = sqliteTable(
  'use_runs',
  {
    runId: text('run_id').notNull(),
    tankId: text('tank_id').notNull(),
    version: integer('version').notNull(),
    kind: text('kind', { enum: ['chosen', 'pack'] }).notNull(),
    countedAt: integer('counted_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.runId, t.tankId] }),
    index('use_runs_counted_idx').on(t.countedAt),
  ],
);

/**
 * Uses rolled up by day, per version and kind: overall is the sum, recent is the last 30 days,
 * the weekly pack counts the last seven days of `chosen`.
 */
export const useCounts = sqliteTable(
  'use_counts',
  {
    tankId: text('tank_id').notNull(),
    version: integer('version').notNull(),
    day: text('day').notNull(),
    kind: text('kind', { enum: ['chosen', 'pack'] }).notNull(),
    count: integer('count').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tankId, t.version, t.day, t.kind] }),
    index('use_counts_kind_day_idx').on(t.kind, t.day),
  ],
);

/** A built pack. One per kind and week, so building the same week again finds it. */
export const packs = sqliteTable(
  'packs',
  {
    id: text('id').primaryKey(),
    /** 'weekly-top' for now; other "top X" packs use the same table. */
    kind: text('kind').notNull(),
    week: text('week').notNull(),
    perTier: integer('per_tier').notNull(),
    builtAt: integer('built_at').notNull(),
  },
  (t) => [uniqueIndex('packs_kind_week_unique').on(t.kind, t.week)],
);

/**
 * A pack's own copy of one tank, as it was that week: the version, the name, the publisher's
 * handle and the code. Never changes, except that the handle is set to null when the publisher
 * deletes the account (personal details are erased for good).
 */
export const packEntries = sqliteTable(
  'pack_entries',
  {
    packId: text('pack_id')
      .notNull()
      .references(() => packs.id),
    tier: integer('tier').notNull(),
    rank: integer('rank').notNull(),
    tankId: text('tank_id').notNull(),
    version: integer('version').notNull(),
    name: text('name').notNull(),
    publisherHandle: text('publisher_handle'),
    code: text('code').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.packId, t.tier, t.rank] }),
    uniqueIndex('pack_entries_tank_unique').on(t.packId, t.tankId),
    index('pack_entries_tank_idx').on(t.tankId),
  ],
);

/**
 * Every moderator action, with who did it and when. Append only: the one change an entry gets is
 * the mark that the owner undid it.
 */
export const moderationLog = sqliteTable(
  'moderation_log',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    actorId: text('actor_id')
      .notNull()
      .references(() => users.id),
    action: text('action', {
      enum: [
        'tank_removed',
        'tank_restored',
        'user_banned',
        'user_unbanned',
        'moderator_appointed',
        'moderator_removed',
        'report_confirmed',
        'report_dismissed',
      ],
    }).notNull(),
    targetType: text('target_type', { enum: ['tank', 'user', 'report'] }).notNull(),
    targetId: text('target_id').notNull(),
    reportId: text('report_id').references(() => reports.id),
    note: text('note'),
    createdAt: integer('created_at').notNull(),
    undoneAt: integer('undone_at'),
    undoneBy: text('undone_by').references(() => users.id),
  },
  (t) => [
    index('moderation_log_actor_idx').on(t.actorId, t.createdAt),
    index('moderation_log_target_idx').on(t.targetType, t.targetId),
  ],
);
