import { ModerationAnswerError, record } from '../core/moderation-api';
import {
  cleanReason,
  logPath,
  readInbox,
  readLog,
  readTankView,
  type LogQuery,
} from '../core/moderation-queue';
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
