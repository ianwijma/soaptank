import { sql } from 'drizzle-orm';
import {
  type AnySQLiteColumn,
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
 * A player. The Discord id and the handle are the personal details. A deletion is always a soft
 * delete (decision 73): `deletedAt` is set, the live `discordId` and `handle` are emptied (the
 * handle is released at once, anybody may take it) and the row stays, so the tanks can be shown
 * under "deleted user" and the person can return. What a return needs sits in columns of their
 * own that no route returns: `keptDiscordId`, and `keptHandle` (the old username as it was, since
 * decision 167 took away the secret key it used to be scrambled with). A full erasure on request (decision 74) empties those two too and
 * sets `erasedAt`; for an account with a ban in force `banDiscordId` (its plain Discord id, decision
 * 167) is kept first, so a new account with that Discord id starts banned. `role` is the stored role of
 * a moderator; the owner is never a stored role but the account whose Discord id the environment
 * names (`SOAPTANK_OWNER_DISCORD_ID`).
 */
export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    discordId: text('discord_id'),
    handle: text('handle'),
    /**
     * The handle folded for "the same whatever the case", also outside ASCII (`handle-key.ts`):
     * unique, set wherever a handle is set, empty where it is empty.
     */
    handleKey: text('handle_key'),
    role: text('role', { enum: ['player', 'moderator', 'owner'] })
      .notNull()
      .default('player'),
    bannedAt: integer('banned_at'),
    createdAt: integer('created_at').notNull(),
    deletedAt: integer('deleted_at'),
    keptDiscordId: text('kept_discord_id'),
    keptHandle: text('kept_handle'),
    erasedAt: integer('erased_at'),
    banDiscordId: text('ban_discord_id'),
    /** Set while the account may not file reports (decision 136); the log has who and why. */
    reportBlockedAt: integer('report_blocked_at'),
  },
  (t) => [
    uniqueIndex('users_discord_id_unique').on(t.discordId),
    uniqueIndex('users_handle_unique').on(t.handle),
    uniqueIndex('users_handle_key_unique').on(t.handleKey),
    uniqueIndex('users_kept_discord_id_unique').on(t.keptDiscordId),
    uniqueIndex('users_identity_unique').on(sql`coalesce(${t.discordId}, ${t.keptDiscordId})`),
    index('users_ban_discord_id_idx').on(t.banDiscordId),
  ],
);

/**
 * A login session. The cookie holds a random id; only its SHA-256 hash is stored, so a copied
 * database holds no usable session. `createdAt` is the time of the login and never moves (powers of
 * a moderator or the owner need it under 7 days old); `expiresAt` moves 30 days on with every use.
 * `twoStep` is Discord's two-step flag, read at that login.
 */
export const sessions = sqliteTable(
  'sessions',
  {
    idHash: text('id_hash').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    createdAt: integer('created_at').notNull(),
    lastSeenAt: integer('last_seen_at').notNull(),
    expiresAt: integer('expires_at').notNull(),
    twoStep: integer('two_step', { mode: 'boolean' }).notNull(),
  },
  (t) => [index('sessions_user_idx').on(t.userId), index('sessions_expires_idx').on(t.expiresAt)],
);

/**
 * A login that has started and not come back: the hash of its random `state`, the area of the game
 * to return to, and the PKCE verifier. Deleted when used or expired (10 minutes).
 */
export const loginStates = sqliteTable(
  'login_states',
  {
    stateHash: text('state_hash').primaryKey(),
    returnPath: text('return_path').notNull(),
    codeVerifier: text('code_verifier').notNull(),
    createdAt: integer('created_at').notNull(),
    expiresAt: integer('expires_at').notNull(),
  },
  (t) => [index('login_states_expires_idx').on(t.expiresAt)],
);

/**
 * A private tank of an account (the account library, G18): a name and a tank code, nothing else. It
 * is shown to the account alone, belongs to no workshop tank and is not rated or counted. It stays
 * with a soft-deleted account and is deleted by a full erasure.
 */
export const libraryTanks = sqliteTable(
  'library_tanks',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    name: text('name').notNull(),
    code: text('code').notNull(),
    createdAt: integer('created_at').notNull(),
    /** Decision 208: the maker's name (plain text) of a tank kept from a removed workshop tank. */
    keptMaker: text('kept_maker'),
    /** Decision 210: the identity of the build it was kept with; Publish waits for another build. */
    keptBuild: text('kept_build'),
    /**
     * Decision 78: the direct parent of a remix. `remixKind` is 'builtin' or 'workshop'; `remixOf`
     * the built-in id or the workshop tank id; `remixVersion` and `remixName` only for a workshop
     * tank (the exact version remixed, and its name then). All four null for a tank that is no remix.
     */
    remixKind: text('remix_kind', { enum: ['builtin', 'workshop'] }),
    remixOf: text('remix_of'),
    remixVersion: integer('remix_version'),
    remixName: text('remix_name'),
  },
  (t) => [index('library_tanks_user_idx').on(t.userId, t.createdAt)],
);

/**
 * A workshop tank an account is subscribed to (decision 185): a reference, never a copy. It holds
 * the version the player has, the newest version they have seen and, for a tank that came in with
 * the weekly pack, the pack's date (`pack`; the held pack is the tanks that carry one). The code
 * and the name come from the workshop's own tables. `createdAt` is when it was subscribed (the
 * order of the library); `changedAt` is the last change, which the game's sync reads as the time of
 * the change. Stays with a soft-deleted account, deleted by a full erasure.
 */
export const librarySubscriptions = sqliteTable(
  'library_subscriptions',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    tankId: text('tank_id')
      .notNull()
      .references(() => tanks.id),
    version: integer('version').notNull(),
    seenVersion: integer('seen_version').notNull(),
    pack: text('pack'),
    createdAt: integer('created_at').notNull(),
    changedAt: integer('changed_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.tankId] }),
    index('library_subscriptions_user_idx').on(t.userId, t.createdAt),
  ],
);

/**
 * A server setting the owner can change: a whole number under a key the code knows
 * (`settings.ts`). No row means the key's default.
 */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: integer('value').notNull(),
  updatedAt: integer('updated_at').notNull(),
  updatedBy: text('updated_by').references(() => users.id),
});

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
    /**
     * Decisions 71, 79, 83: the direct parent of a remix, set once at the first publish. Either a
     * workshop tank and the exact version remixed (the original's row stays when it is removed), or
     * a built-in id; never both. All null for a tank that is no remix.
     */
    remixOfTankId: text('remix_of_tank_id').references((): AnySQLiteColumn => tanks.id),
    remixOfVersion: integer('remix_of_version'),
    remixOfBuiltin: text('remix_of_builtin'),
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
 * `statsVersion` are a cached result of the build (recalculated when the formulas change, at the
 * next start: `stats-recalculation.ts`): `stats` is JSON of the stats for the marked roles, and
 * `statsVersion` the formula version they were calculated with.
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
    /** The terms version the publisher saw (decision 95). Null before it was stored. Never public. */
    termsVersion: text('terms_version'),
  },
  (t) => [
    primaryKey({ columns: [t.tankId, t.version] }),
    index('tank_versions_tier_idx').on(t.tier),
    // "Is any stored result older than the formulas?" (`stats-recalculation.ts`): one look.
    index('tank_versions_stats_version_idx').on(t.statsVersion),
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

/**
 * How many use reports a device sent in an hour (the per-device limit). The key is a SHA-256 hash
 * of the random device id, never the id; `bucket` is the start of the hour.
 */
export const useDeviceBuckets = sqliteTable(
  'use_device_buckets',
  {
    deviceHash: text('device_hash').notNull(),
    bucket: integer('bucket').notNull(),
    count: integer('count').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.deviceHash, t.bucket] }),
    index('use_device_buckets_bucket_idx').on(t.bucket),
  ],
);

/**
 * A cache purge that did not go through, waiting for the `purge-retry` job (`jobs/purge-retry.ts`;
 * docs/backend-security.md, section 7). `paths` is a JSON list of the API's own paths, nothing
 * personal. `attempts` is how many retries were made; `nextAttemptAt` is when the next is due
 * (milliseconds since 1970). The row is deleted when a retry works or the last one has failed.
 */
export const purgeFailures = sqliteTable(
  'purge_failures',
  {
    id: text('id').primaryKey(),
    paths: text('paths').notNull(),
    failedAt: integer('failed_at').notNull(),
    attempts: integer('attempts').notNull(),
    nextAttemptAt: integer('next_attempt_at').notNull(),
  },
  (t) => [index('purge_failures_due_idx').on(t.nextAttemptAt)],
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
 * deletes the account, and put back (as the publisher's own handle, nothing else) when the account
 * returns (decision 81).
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
 * The history of bans (decision 141): one row per ban, so an account may have several over time.
 * Only a ban with no `endedAt` blocks (`users.bannedAt` is that ban's `givenAt`, kept beside it so
 * the login and the permission check read one column). Unbanning sets `endedAt` and keeps the row.
 * A ban removed as unjustified (decision 142) gets `removedAt`: it shows in no profile, view or
 * "banned before" count, but the row stays. Never erased; the only changes are the two marks.
 * `givenBy` is empty for a ban that was not given by a moderator (an account made after an erasure
 * that started banned from the kept Discord id, or one that was there before this table).
 */
export const bans = sqliteTable(
  'bans',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    givenAt: integer('given_at').notNull(),
    givenBy: text('given_by').references(() => users.id),
    reason: text('reason'),
    endedAt: integer('ended_at'),
    endedBy: text('ended_by').references(() => users.id),
    removedAt: integer('removed_at'),
    removedBy: text('removed_by').references(() => users.id),
  },
  (t) => [
    index('bans_user_idx').on(t.userId, t.givenAt),
    uniqueIndex('bans_one_active_per_user')
      .on(t.userId)
      .where(sql`${t.endedAt} is null`),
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
        'sessions_ended',
        'period_undone',
        'user_report_blocked',
        'user_report_unblocked',
        'ban_removed',
        'account_erased',
        'setting_changed',
      ],
    }).notNull(),
    targetType: text('target_type', { enum: ['tank', 'user', 'report', 'setting'] }).notNull(),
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

/**
 * The feedback rate limit (decisions 21 and 86): one row per report that was about to become an
 * issue. `addressHash` is the HMAC-SHA256 of the sender's address with a server secret (hex), never
 * the address. Rows older than 24 hours are dropped on each insert.
 */
export const feedbackHits = sqliteTable(
  'feedback_hits',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    addressHash: text('address_hash').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    index('feedback_hits_address_idx').on(t.addressHash, t.createdAt),
    index('feedback_hits_created_idx').on(t.createdAt),
  ],
);
