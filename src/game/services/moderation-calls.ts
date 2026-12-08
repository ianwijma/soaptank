import { ModerationAnswerError, record } from '../core/moderation-api';
import {
  cleanReason,
  logPath,
  readInbox,
  readLog,
  readTankView,
  type LogQuery,
} from '../core/moderation-queue';
import { readFoundId, readModerators, readSettings, readUndone } from '../core/moderation-owner';
import { readDismissed, readUserView } from '../core/moderation-user';
import type { ModerationClient } from './moderation-client';

/** An answer that only says it worked (`{ ok: true, ... }`). */
function readDone(answer: unknown): void {
  if (record(answer, 'the answer').ok !== true)
    throw new ModerationAnswerError('the answer is not ok');
}

const id = encodeURIComponent;

/**
 * The calls of the report queue (docs/backend-security.md, section 4; `server/src/routes/
 * moderation.ts`), made through the page's client. A written reason is cut at its ends here and
 * checked again by the server.
 */
export function queueCalls(client: ModerationClient) {
  return {
    /** The tanks with open reports, the one reported most recently first. */
    inbox: () => client.call('GET', '/moderation/reports', readInbox),
    /** Everything about one tank: versions, open reports, who filed them. */
    tank: (tankId: string) => client.call('GET', `/moderation/tanks/${id(tankId)}`, readTankView),
    /** The log, newest first, for this tank and its publisher. */
    log: (query: LogQuery) => client.call('GET', logPath(query), readLog),
    /** Confirms the open reports and removes the tank; needs a written reason. */
    remove: (tankId: string, reason: string) =>
      client.call('POST', `/moderation/tanks/${id(tankId)}/remove`, readDone, {
        reason: cleanReason(reason),
      }),
    /** Dismisses the open reports; the tank stays. */
    dismiss: (tankId: string) =>
      client.call('POST', `/moderation/tanks/${id(tankId)}/dismiss`, readDone, {}),
    /** Bans an account; needs a written reason. */
    ban: (accountId: string, reason: string) =>
      client.call('POST', `/moderation/accounts/${id(accountId)}/ban`, readDone, {
        reason: cleanReason(reason),
      }),
  };
}

export type QueueCalls = ReturnType<typeof queueCalls>;

/** A reason that may be left out: sent only when written (the server takes it or not at all). */
const maybeReason = (reason: string | undefined) => {
  const clean = reason === undefined ? '' : cleanReason(reason);
  return clean === '' ? {} : { reason: clean };
};

/**
 * The calls about one user (`server/src/routes/moderation-users.ts`): their view, and what moderators
 * do besides banning (decisions 136, 138, 141, 142).
 */
export function userCalls(client: ModerationClient) {
  const account = (accountId: string) => `/moderation/accounts/${id(accountId)}`;
  return {
    user: (accountId: string) =>
      client.call('GET', `/moderation/users/${id(accountId)}`, readUserView),
    /** Dismisses every open report the user filed. */
    dismissReports: (accountId: string) =>
      client.call('POST', `${account(accountId)}/dismiss-reports`, readDismissed, {}),
    /** Takes away the ability to report, without a ban. */
    blockReports: (accountId: string, reason?: string) =>
      client.call('POST', `${account(accountId)}/block-reports`, readDone, maybeReason(reason)),
    unblockReports: (accountId: string, reason?: string) =>
      client.call('POST', `${account(accountId)}/unblock-reports`, readDone, maybeReason(reason)),
    /** Lifts the ban in force (banning is `queueCalls(...).ban`). */
    unban: (accountId: string, reason?: string) =>
      client.call('POST', `${account(accountId)}/unban`, readDone, maybeReason(reason)),
    /** The owner removes an unjustified ban from every view. */
    removeBan: (banId: number, reason?: string) =>
      client.call('POST', `/moderation/bans/${banId}/remove`, readDone, maybeReason(reason)),
  };
}

export type UserCalls = ReturnType<typeof userCalls>;

/**
 * The calls only the owner makes (`server/src/routes/moderation-owner.ts`, `settings.ts`): the
 * moderators, restoring a tank, undoing a period, finding and erasing an account, the settings
 * (decisions 74, 112, 125, 152). The server refuses all of them to anyone else.
 */
export function ownerCalls(client: ModerationClient) {
  const account = (accountId: string) => `/moderation/accounts/${id(accountId)}`;
  return {
    moderators: () => client.call('GET', '/moderation/moderators', readModerators),
    appoint: (accountId: string) =>
      client.call('POST', `${account(accountId)}/appoint-moderator`, readDone, {}),
    removeModerator: (accountId: string) =>
      client.call('POST', `${account(accountId)}/remove-moderator`, readDone, {}),
    /** Restores one removed tank. */
    restoreTank: (tankId: string) =>
      client.call('POST', `/moderation/tanks/${id(tankId)}/restore`, readDone, {}),
    /** Undoes what one moderator did between two times (milliseconds). */
    undoPeriod: (accountId: string, from: number, to: number) =>
      client.call('POST', `${account(accountId)}/undo-period`, readUndone, { from, to }),
    /** The internal id of the account with this Discord id; the id goes in the body, not an address. */
    findByDiscordId: (discordId: string) =>
      client.call('POST', '/moderation/accounts/find-by-discord-id', readFoundId, {
        discordId: discordId.trim(),
      }),
    /** Erases an account on the person's request; the reason may be left out. */
    erase: (accountId: string, reason?: string) =>
      client.call('POST', `${account(accountId)}/erase`, readDone, maybeReason(reason)),
    settings: () => client.call('GET', '/moderation/settings', readSettings),
    setSetting: (name: string, value: number) =>
      client.call('PUT', `/moderation/settings/${id(name)}`, readDone200, { value }),
  };
}

export type OwnerCalls = ReturnType<typeof ownerCalls>;

/** The answer of a changed setting: `{ name, value }`, nothing to keep. */
function readDone200(answer: unknown): void {
  record(answer, 'the answer');
}
