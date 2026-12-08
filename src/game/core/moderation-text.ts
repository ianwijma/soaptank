import type { ModerationFailure, ModerationRole, PowersPausedBecause } from './moderation-api';

/**
 * The words of the moderation page's door and its failures. Plain facts, no blame: the page says
 * what is wrong and what to do, and nothing about who else has powers.
 */

export interface Notice {
  title: string;
  body: string;
}

export const NOT_FOR_YOU: Notice = {
  title: 'This page is not for you',
  body: 'This page is for the people who look after the workshop. Everything else is in the game.',
};

export const LOGGED_OUT: Notice = {
  title: 'Log in to continue',
  body: 'Moderators log in with Discord. The login stays on this page.',
};

export const PAUSED: Record<PowersPausedBecause, Notice> = {
  two_step_off: {
    title: 'Your powers are paused',
    body: 'Moderators need two-step login on their Discord account. Turn it on in Discord, then log in again.',
  },
  login_too_old: {
    title: 'Your powers are paused',
    body: 'Moderators log in again at least every 7 days. Log in again to carry on.',
  },
};

/** What a role is called on the page's badge, and what it can do (the mockup's sub-line). */
export const ROLE_LABEL: Record<
  Exclude<ModerationRole, 'player'>,
  { name: string; can: string }
> = {
  owner: { name: 'owner', can: 'can undo moderators' },
  moderator: { name: 'moderator', can: 'handles reports' },
};

/**
 * What to tell a moderator whose action (remove, dismiss, ban) the server refused. `code` is the
 * server's own error word, when it sent one. A conflict means the list is out of date: the page
 * says so and refreshes it.
 */
export function actionProblem(kind: ModerationFailure, code: string | null): string {
  if (kind === 'conflict') {
    if (code === 'no_open_report')
      return 'No open report is left on this tank: someone handled it.';
    if (code === 'already_removed') return 'This tank is already removed.';
    if (code === 'already_banned') return 'This account is already banned.';
    if (code === 'not_banned') return 'This account is not banned (any more).';
    if (code === 'already_blocked') return 'This account may not report already.';
    if (code === 'not_blocked') return 'This account may report already.';
    if (code === 'already_moderator') return 'This account is a moderator already.';
    if (code === 'not_moderator') return 'This account is not a moderator.';
    if (code === 'unavailable') return 'A deleted or banned account cannot become a moderator.';
    if (code === 'not_removed') return 'This tank is not removed.';
    if (code === 'already_erased') return 'This account was erased already.';
    return 'That is not so any more. The list was refreshed.';
  }
  if (kind === 'forbidden') return 'You may not act on this tank or account.';
  if (kind === 'bad-request')
    return code === 'reason_needed' || code === 'bad_body'
      ? 'The server did not accept the reason. Write 1 to 500 characters of plain text.'
      : 'The server refused that.';
  const notice = failureNotice(kind);
  return `${notice.title}. ${notice.body}`;
}

/** A failure of a call, as a notice (the page is waiting on the server, or it said no). */
export function failureNotice(kind: ModerationFailure): Notice {
  switch (kind) {
    case 'off':
      return {
        title: 'No server',
        body: 'This build has no server to moderate. Moderation needs the workshop server.',
      };
    case 'unreachable':
      return {
        title: 'The server cannot be reached',
        body: 'Check the connection and try again.',
      };
    case 'busy':
      return { title: 'The server is busy', body: 'Wait a moment and try again.' };
    case 'server':
      return {
        title: 'The server is not well',
        body: 'Something went wrong there. Try again later.',
      };
    case 'bad-answer':
      return {
        title: 'The server answered oddly',
        body: 'Its answer could not be read. Try again, or reload the page.',
      };
    case 'not-found':
      return { title: 'It is gone', body: 'The server does not have it any more.' };
    case 'forbidden':
      return {
        title: 'You may not open this',
        body: 'Moderators look after players. The owner and the other moderators are the owner’s business.',
      };
    default:
      return {
        title: 'That did not work',
        body: 'The server refused it. Reload the page and try again.',
      };
  }
}
