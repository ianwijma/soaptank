import { remixLabel } from './remix-mark';
import type { RemixMark } from './types';
import type { WorkshopRemixOf, WorkshopVersionSummary } from './workshop-api';
import { workshopTail } from './workshop-address';

/**
 * What a workshop tank's page decides in words (plan, workstream G, "Tank page"; mockup `tank.png`
 * variant B; decisions 3b, 40, 86, 101 to 103, 105, 132). Pure data: which actions a tank offers
 * for its role marks, the link Share gives, how a date and the versions read. The numbers of the
 * tank itself are `workshop-tank.ts`. The page is `components/workshop/tank-page.tsx`.
 */

/** The actions of the left dock, in order. Report is apart: it sits at the foot of the dock. */
export type TankActionId = 'subscribe' | 'copy' | 'edit' | 'try' | 'play' | 'fight' | 'share';

export interface TankAction {
  id: TankActionId;
  label: string;
  /** One line under the label, as the editor's actions have. */
  hint: string;
}

/**
 * The actions a tank offers. A tank not marked usable by the player has no Try it, and one not
 * marked usable as an enemy has no Fight it (decisions 3b and 40: the marks decide what the tank
 * may be used as). "Play now" (plan row G13) is for a tank the player can use: it needs the same
 * mark as Try it. `subscribed` turns Subscribe into "Subscribed" (decision 101). `own` is the
 * player's own tank (docs/decisions.md 178): it cannot be subscribed to, so it has no
 * Subscribe; Play now stays and starts the own copy without subscribing (decision 187); an old self-subscription keeps "Subscribed" so it can
 * be removed.
 */
export function tankActions(
  marks: Pick<WorkshopVersionSummary, 'usableByPlayer' | 'usableAsEnemy'>,
  subscribed: boolean,
  own = false,
  waiting = false,
): TankAction[] {
  const actions: TankAction[] = [];
  if (subscribed)
    actions.push({
      id: 'subscribe',
      label: 'Subscribed',
      hint: 'In your library. Press to remove it.',
    });
  // `waiting`: the account lookup has not answered, so whether this is the player's own tank is
  // not known yet and Subscribe is not offered.
  else if (!own && !waiting)
    actions.push({ id: 'subscribe', label: 'Subscribe', hint: 'Adds the tank to your library.' });
  actions.push(
    { id: 'copy', label: 'Copy to library', hint: 'Your own copy that you can change.' },
    // Decision 179: for any tank, whatever its role marks, as Copy to library is.
    { id: 'edit', label: 'Open in editor', hint: 'An unsaved copy. Save it to keep it.' },
  );
  if (marks.usableByPlayer) {
    actions.push({ id: 'try', label: 'Try it', hint: 'Drive it in the test arena.' });
    actions.push({
      id: 'play',
      label: 'Play now',
      hint: own ? 'Starts a run with your own copy.' : 'Subscribes and starts a run.',
    });
  }
  if (marks.usableAsEnemy)
    actions.push({ id: 'fight', label: 'Fight it', hint: 'Face it in the test arena.' });
  actions.push({ id: 'share', label: 'Share', hint: 'A link to this tank.' });
  return actions;
}

/**
 * Whether a tank page's tank is the player's own (decision 178). `account`: the signed-in account is
 * the tank's publisher (null while the lookup is pending; false when it answered no, when logged
 * out, or when it failed). `published`: the local library holds a published link for the tank,
 * which also settles it when logged out or offline. `waiting` is true only while nothing settles it.
 */
export function tankOwnership(
  account: boolean | null,
  published: boolean,
): { own: boolean; waiting: boolean } {
  return { own: published || account === true, waiting: !published && account === null };
}

/**
 * What "Play now" came to (plan row G13): the run started, a run is saved and must be replaced
 * (the page asks first, in the words of New game), or a sentence for the page to say.
 */
export type PlayNowAnswer =
  { status: 'started' } | { status: 'replace' } | { status: 'said'; text: string };

/** The question before a run that would replace the saved one: the words of the menu's New game. */
export const PLAY_REPLACE = {
  title: 'Start a new game?',
  body: 'Your saved run will be replaced when the new game starts.',
};

/** The address a link to a tank has, with the page's own origin in front. */
export function tankLink(origin: string, id: string, version: number | null): string {
  return `${origin}/workshop${workshopTail({ page: 'tank', id, version })}`;
}

/** The line "Remix of <name>" a card or a page prints, with the tank it links to, if any. */
export interface RemixLine {
  /** "Remix of Striker". The mark's own sign is drawn beside it. */
  text: string;
  /** The exact version of the Workshop original to open, or null: plain text (decision 80). */
  link: { id: string; version: number } | null;
}

/**
 * The line of a remix as the Workshop's server shows it (a card or a tank page; decisions 72, 80,
 * 81): a built-in by its catalog name, a Workshop tank by the stored name, linked to the exact
 * version unless the original was removed. None for no mark.
 */
export function remixLineOfWorkshop(mark: WorkshopRemixOf | undefined): RemixLine | null {
  if (!mark) return null;
  const text = `Remix of ${remixLabel(mark)}`;
  if (mark.kind === 'builtin' || mark.removed) return { text, link: null };
  return { text, link: { id: mark.id, version: mark.version } };
}

/**
 * The line of a remix on a card of My tanks (decision 80): the link only once the original version
 * is known to be reachable (`reachable`); plain text until then, offline, or when it is gone.
 */
export function remixLineOfOwn(mark: RemixMark | undefined, reachable: boolean): RemixLine | null {
  if (!mark) return null;
  const text = `Remix of ${remixLabel(mark)}`;
  if (mark.kind === 'builtin' || !reachable) return { text, link: null };
  return { text, link: { id: mark.id, version: mark.version } };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A time in milliseconds as a date, "14 Nov 2026", in UTC so every player reads the same day. */
export function dateText(ms: number): string {
  const date = new Date(ms);
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

export interface VersionRow {
  version: number;
  /** "v3". */
  label: string;
  latest: boolean;
  /** The version the page shows. */
  shown: boolean;
  date: string;
  /** The change note, or "No change note" (never an empty line). */
  note: string;
  hasNote: boolean;
}

/** The versions newest first, each with its date and its change note (decision 129). */
export function versionRows(
  versions: readonly WorkshopVersionSummary[],
  latest: number,
  shown: number,
): VersionRow[] {
  return [...versions]
    .sort((a, b) => b.version - a.version)
    .map((v) => ({
      version: v.version,
      label: `v${v.version}`,
      latest: v.version === latest,
      shown: v.version === shown,
      date: dateText(v.publishedAt),
      note: v.changeNote?.trim() || 'No change note',
      hasNote: !!v.changeNote?.trim(),
    }));
}

/** What the page says about the version it shows when that is not the latest. */
export function olderVersionText(shown: number, latest: number): string | null {
  return shown === latest
    ? null
    : `You are looking at version ${shown}. The latest is version ${latest}.`;
}
