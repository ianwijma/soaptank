import { NO_FILTERS, workshopTail, type WorkshopPlace } from './workshop-address';

/**
 * What a publisher's page says in words (plan, workstream G, "Publisher page"; mockup
 * `publisher.png` variant A; decisions 62, 107, 108, 110, 121, 122). Pure data: the totals line, the
 * checks and answers of the handle change, the sentences of hiding a tank. The page is
 * `components/workshop/publisher-page.tsx`; the calls are `services/workshop-account.ts`.
 */

/** A handle is at most 32 characters (decision 121). */
export const MAX_HANDLE = 32;

/** "12 tanks · 3,400 uses in total" (decision 108); a tank or a use in the singular for one. */
export function totalsText(totals: { tanks: number; uses: number }): string {
  const n = (count: number) => count.toLocaleString('en-US');
  return `${n(totals.tanks)} tank${totals.tanks === 1 ? '' : 's'} · ${n(totals.uses)} use${totals.uses === 1 ? '' : 's'} in total`;
}

/** The link Share gives for a publisher, with the page's own origin in front. */
export function publisherLink(origin: string, id: string, name: string | null): string {
  return `${origin}/workshop${workshopTail({ page: 'publisher', id, name, filters: NO_FILTERS })}`;
}

/**
 * Where the workshop header's pill leads a logged-in player: their own publisher page. An account
 * with no handle yet has published nothing and has no page (the server answers 404 for it), so the
 * pill opens the account dialog instead (null here), which says how the handle comes.
 */
export function ownPlace(account: { id: string; handle: string | null }): WorkshopPlace | null {
  if (account.handle === null || account.handle === '') return null;
  return { page: 'publisher', id: account.id, name: account.handle, filters: NO_FILTERS };
}

/**
 * Why `text` cannot be a handle on its face, or null when it can be tried. The server decides the
 * rest (a handle someone has, a word it filters): the game does not guess at those.
 */
export function handleProblem(text: string): string | null {
  const handle = text.trim();
  if (handle === '') return 'Type a handle.';
  if ([...handle].length > MAX_HANDLE) return `A handle is at most ${MAX_HANDLE} characters.`;
  return null;
}

/**
 * What hide and handle say when the server answers 401. The own page is shown only to a player who
 * was logged in, so a 401 here means the session ended meanwhile (the menu's pill logs in).
 * UNCONFIRMED words.
 */
export const LOGIN_ENDED = 'Your login has ended. Log in from the main menu and try again.';

/** What came of changing the handle. */
export type HandleOutcome =
  | { status: 'changed'; handle: string }
  /** The handle is not allowed (too long, a filtered word, mixed scripts, ...): the server's words. */
  | { status: 'invalid'; message: string }
  | { status: 'taken' }
  | { status: 'login' }
  | { status: 'refused' }
  | { status: 'failed' };

export function handleOutcomeText(outcome: HandleOutcome): string {
  switch (outcome.status) {
    case 'changed':
      return 'Your handle is changed.';
    case 'invalid':
      return outcome.message;
    case 'taken':
      return 'Someone else has this handle. Try another.';
    case 'login':
      return LOGIN_ENDED;
    case 'refused':
      return 'This account cannot change its handle.';
    case 'failed':
      return "The workshop can't be reached. Try again in a little while.";
  }
}

/** What came of hiding a tank, or showing it again. */
export type HideOutcome =
  | { status: 'done'; hidden: boolean }
  | { status: 'login' }
  | { status: 'refused' }
  | { status: 'gone' }
  | { status: 'failed' };

export function hideOutcomeText(outcome: HideOutcome): string {
  switch (outcome.status) {
    case 'done':
      return outcome.hidden ? 'The tank is hidden.' : 'The tank is shown again.';
    case 'login':
      return LOGIN_ENDED;
    case 'refused':
      return 'This account cannot hide this tank.';
    case 'gone':
      return 'This tank is no longer in the workshop.';
    case 'failed':
      return "The workshop can't be reached. Try again in a little while.";
  }
}

/** The label of the eye bubble on a card of the publisher's own page. */
export function hideLabel(hidden: boolean, tankName: string): string {
  return hidden ? `Show ${tankName} again` : `Hide ${tankName} from the page`;
}

/** What the publisher's list says when it has no tanks. */
export function publisherEmptyText(
  own: boolean,
  filtered: boolean,
): { title: string; body: string } {
  if (filtered)
    return { title: 'No tanks here', body: 'No tank of this publisher matches these filters.' };
  return own
    ? {
        title: 'No tanks on your page',
        body: 'Publish a tank from the editor and it shows here.',
      }
    : { title: 'No tanks yet', body: 'This publisher has no tanks in the workshop.' };
}
