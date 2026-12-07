import type { SessionContext } from './sessions';
import type { users } from './schema';

/**
 * Roles and permissions (docs/backend-security.md, section 4). The server works out who is acting
 * from the session on every request and checks it before any change. Nothing here reads the
 * request: a role never comes from what the browser says, only from the account row, the
 * environment and the session.
 *
 * - Player: any logged-in account.
 * - Moderator: an account whose stored role says so (the owner sets it).
 * - Owner: the account whose Discord id is `SOAPTANK_OWNER_DISCORD_ID`. Never a stored role: a
 *   database row that says `owner` makes nobody an owner.
 * - Banned is a mark on an account, not a role.
 *
 * Moderator and owner powers also need two-step login on (read from Discord at login and kept on
 * the session) and a login less than 7 days old (decisions 79 and 83). Without either the account
 * acts as a player and says why, so the game can offer the login again.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** How long after a login the powers of a moderator or the owner last (decision 83). */
export const POWER_WINDOW_MS = 7 * DAY_MS;

export type Role = 'player' | 'moderator' | 'owner';
export type PowersPausedBecause = 'two_step_off' | 'login_too_old';

type Account = typeof users.$inferSelect;

/** Who is acting, as worked out from the session. */
export interface Actor {
  accountId: string;
  /** The role the account has: from the owner variable or the stored role, whatever the session. */
  grantedRole: Role;
  /** The role the account acts as now: the granted role, or `player` when the powers are paused. */
  role: Role;
  /** Set when the granted role is moderator or owner and its powers are paused. */
  pausedBecause: PowersPausedBecause | null;
  /** A ban mark (never on the owner: see `roleOfAccount`). Banned accounts act as banned players. */
  banned: boolean;
  /** When the powers of this login end, or null when there are none to end. */
  powersUntil: number | null;
}

/**
 * The role an account has, before the session is looked at. The owner is the account whose Discord
 * id the environment names; a stored `owner` is ignored; a stored `moderator` is a moderator.
 */
export function grantedRoleOf(account: Account, ownerDiscordId: string): Role {
  if (account.discordId !== null && account.discordId === ownerDiscordId) return 'owner';
  return account.role === 'moderator' ? 'moderator' : 'player';
}

export function actorOf(session: SessionContext, ownerDiscordId: string, now: number): Actor {
  const { account, loggedInAt, twoStep } = session;
  const grantedRole = grantedRoleOf(account, ownerDiscordId);
  // UNCONFIRMED reading: a ban mark on the owner does not take the maintainer's own account away
  // from them (only the owner could lift it, and nobody may act on the owner). A banned moderator
  // is a banned player: a ban leaves a moderator with nothing but what a banned player may do.
  const banned = account.bannedAt !== null && grantedRole !== 'owner';
  let pausedBecause: PowersPausedBecause | null = null;
  if (grantedRole !== 'player') {
    if (!twoStep) pausedBecause = 'two_step_off';
    // A login that lies in the future (a clock that was ahead) is not trusted either: the powers
    // may never last longer than 7 days of real time.
    else if (!(now >= loggedInAt && now - loggedInAt < POWER_WINDOW_MS))
      pausedBecause = 'login_too_old';
  }
  const hasPowers = grantedRole !== 'player' && pausedBecause === null && !banned;
  return {
    accountId: account.id,
    grantedRole,
    role: hasPowers ? grantedRole : 'player',
    pausedBecause,
    banned,
    powersUntil: hasPowers ? loggedInAt + POWER_WINDOW_MS : null,
  };
}

/**
 * Every action the matrix names, in the order of the table in section 4. The cells are the
 * matrix: `[player, banned player, moderator, owner]`. The test reads the table of the document and
 * checks each row against this one, so neither can change alone.
 */
export const PERMISSIONS = {
  browse: [true, true, true, true],
  send_use_counts: [true, false, true, true],
  pick_handle: [true, false, true, true],
  publish_own_tank: [true, false, true, true],
  edit_own_tank: [true, false, true, true],
  own_library: [true, true, true, true],
  report_tank: [true, false, true, true],
  log_out_or_delete_own_account: [true, true, true, true],
  view_and_confirm_reports: [false, false, true, true],
  ban_and_unban: [false, false, true, true],
  appoint_moderators: [false, false, false, true],
  restore_and_undo: [false, false, false, true],
  see_removed_tank: [false, false, false, true],
  end_sessions_of_other_account: [false, false, false, true],
  erase_account: [false, false, false, true],
  change_server_settings: [false, false, false, true],
} as const satisfies Record<string, readonly [boolean, boolean, boolean, boolean]>;

export type Action = keyof typeof PERMISSIONS;

/** The column of the matrix an actor is in. */
function column(actor: Actor): 0 | 1 | 2 | 3 {
  if (actor.banned) return 1;
  if (actor.role === 'owner') return 3;
  if (actor.role === 'moderator') return 2;
  return 0;
}

/**
 * Whether the actor may do the action. `null` is nobody logged in: only what needs no login
 * (browsing, playing, sending use counts) is allowed. This is the check for the kind of thing; for
 * an action on another account also ask `mayActOn`, and for "own" things compare the account in the
 * session, never an id from the request.
 */
export function can(actor: Actor | null, action: Action): boolean {
  if (actor === null) return action === 'browse' || action === 'send_use_counts';
  return PERMISSIONS[action][column(actor)];
}

/**
 * Whether the actor may act on this other account (ban, unban, appoint, end its sessions): never
 * on their own account, and a moderator never on the owner or on another moderator (the plan gives
 * only the owner power over moderators). The target's role is its granted role, so a moderator
 * whose powers are paused is still protected. The owner may act on everyone but themselves.
 */
export function mayActOn(actor: Actor, target: Account, ownerDiscordId: string): boolean {
  if (target.id === actor.accountId) return false;
  const targetRole = grantedRoleOf(target, ownerDiscordId);
  if (actor.role === 'owner') return targetRole !== 'owner';
  if (actor.role === 'moderator') return targetRole === 'player';
  return false;
}

/**
 * Whether the actor may remove or clear the reports of a tank this publisher made. A moderator the
 * same way as `mayActOn` (a tank of a player, never of the owner, another moderator or their own
 * account). The owner may do it for any tank, their own too: otherwise a report on the owner's own
 * tank could never be handled by anyone. UNCONFIRMED reading: the plan gives only the owner power
 * over moderators and says nothing about their tanks.
 */
export function mayModerateTankOf(
  actor: Actor,
  publisher: Account,
  ownerDiscordId: string,
): boolean {
  if (actor.role === 'owner') return true;
  return mayActOn(actor, publisher, ownerDiscordId);
}
