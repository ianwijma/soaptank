import { TERMS_VERSION } from '@/components/legal-text';
import { buildOfDesign } from './tank-code-build';
import { encodeBuildCode } from '../core/tank-code-v2';
import { isWorkshopId } from '../core/workshop-api';
import { tidy, type PublishRoles } from '../core/publish';
import type { RemixMark, TankDesign } from '../core/types';
import { AccountError, type AccountClient } from './account-client';

/**
 * Publishing, from the game's side (plan G3; decisions 120 to 126, 137). Two calls of the account
 * client: a new tank (`POST /me/tanks`, version 1, with the handle the first time) and a new
 * version of one's own tank (`POST /me/tanks/<id>/versions`). The code is the tank's build with
 * the role marks the player ticked (decision 40); the tier, the stats and the rule "at least one
 * role" are the server's, which checks them again. A refusal comes back as `PublishFailure`, with
 * the server's own words for a name or handle it turned away.
 */

export interface Published {
  id: string;
  name: string;
  version: number;
  publishedAt: number;
  /** The handle the tank is published under. */
  handle: string | null;
  publishesLeftToday: number | null;
}

/** The code of a design's build, marked for the roles the player chose. Throws the build's message. */
export function codeForPublish(design: TankDesign, roles: PublishRoles): string {
  return encodeBuildCode({ ...buildOfDesign(design), enemy: roles.enemy, player: roles.player });
}

function readPublished(answer: unknown): Published {
  const bad = () =>
    new AccountError('bad-answer', 'The workshop gave an answer the game cannot read.');
  if (typeof answer !== 'object' || answer === null) throw bad();
  const o = answer as Record<string, unknown>;
  if (typeof o.id !== 'string' || !isWorkshopId(o.id)) throw bad();
  if (!Number.isInteger(o.version) || (o.version as number) < 1) throw bad();
  const publisher = o.publisher;
  const handle =
    typeof publisher === 'object' && publisher !== null
      ? ((publisher as Record<string, unknown>).handle ?? null)
      : null;
  return {
    id: o.id,
    name: typeof o.name === 'string' ? o.name : '',
    version: o.version as number,
    publishedAt: typeof o.publishedAt === 'number' ? o.publishedAt : 0,
    handle: typeof handle === 'string' ? handle : null,
    publishesLeftToday: Number.isInteger(o.publishesLeftToday)
      ? (o.publishesLeftToday as number)
      : null,
  };
}

export interface NewTank {
  name: string;
  code: string;
  note: string;
  /** Only the first time an account publishes. */
  handle?: string;
  /** The tank's remix mark; sent only when it has one, set once at the first publish (decision 71). */
  remixOf?: RemixMark;
}

/** `note` is left out when empty: the server keeps none. */
export async function publishNewTank(
  client: Pick<AccountClient, 'request'>,
  tank: NewTank,
): Promise<Published> {
  const note = tidy(tank.note);
  return readPublished(
    await client.request('POST', '/me/tanks', {
      name: tidy(tank.name),
      code: tank.code,
      termsVersion: TERMS_VERSION,
      ...(note ? { changeNote: note } : {}),
      ...(tank.handle !== undefined ? { handle: tidy(tank.handle, 'NFKC') } : {}),
      ...(tank.remixOf ? { remixOf: tank.remixOf } : {}),
    }),
  );
}

export async function publishNewVersion(
  client: Pick<AccountClient, 'request'>,
  id: string,
  version: { code: string; note: string },
): Promise<Published> {
  if (!isWorkshopId(id)) throw new AccountError('refused', 'There is no such tank.');
  const note = tidy(version.note);
  return readPublished(
    await client.request('POST', `/me/tanks/${id}/versions`, {
      code: version.code,
      termsVersion: TERMS_VERSION,
      ...(note ? { changeNote: note } : {}),
    }),
  );
}

/** What the flow shows when a publish did not go through, and where the player goes to fix it. */
export interface PublishFailure {
  kind:
    | 'login'
    | 'banned'
    | 'unreachable'
    | 'daily-cap'
    | 'handle'
    | 'name'
    | 'note'
    | 'tank'
    | 'gone'
    | 'handle-set'
    | 'other';
  message: string;
  /** The step that holds the field the server blames. */
  step?: 'handle' | 'details';
}

/**
 * `onVersion`: the call was a new version of a tank the player linked to. The workshop then
 * saying the tank is not there (or not the player's) means the link leads nowhere.
 */
export function publishFailure(
  error: unknown,
  options: { onVersion?: boolean } = {},
): PublishFailure {
  if (
    options.onVersion &&
    error instanceof AccountError &&
    error.kind === 'refused' &&
    (error.status === 404 || (error.status === 403 && !error.field))
  )
    return {
      kind: 'gone',
      message:
        'The workshop has no tank of yours under this link any more. Press Publish again to publish it as a new tank.',
      step: 'details',
    };
  if (!(error instanceof AccountError))
    return { kind: 'other', message: 'This tank could not be published.' };
  switch (error.kind) {
    case 'not-logged-in':
      return { kind: 'login', message: 'You are not logged in any more.' };
    case 'banned':
      return { kind: 'banned', message: 'Publishing is switched off for this account.' };
    case 'off':
    case 'unreachable':
    case 'server':
      return { kind: 'unreachable', message: 'The workshop cannot be reached right now.' };
    case 'bad-answer':
      return { kind: 'other', message: 'The workshop gave an answer the game cannot read.' };
    case 'refused':
      break;
  }
  if (error.code === 'daily_cap') return { kind: 'daily-cap', message: error.message };
  if (error.code === 'banned') return { kind: 'banned', message: error.message };
  const message = error.message || 'The workshop refused this tank.';
  // The account has a handle already (a first try that went through, or another device).
  if (error.code === 'handle_already_set')
    return {
      kind: 'handle-set',
      message:
        'Your account has a handle already. If your last try went through, the tank is in the workshop: look on your page before you publish again.',
      step: 'details',
    };
  if (error.field === 'handle' || error.code?.startsWith('handle'))
    return { kind: 'handle', message, step: 'handle' };
  if (error.field === 'name' || error.code?.startsWith('name'))
    return { kind: 'name', message, step: 'details' };
  if (error.field === 'changeNote' || error.code?.startsWith('change_note'))
    return { kind: 'note', message, step: 'details' };
  if (error.field === 'code' || error.code === 'bad_tank')
    return { kind: 'tank', message, step: 'details' };
  return { kind: 'other', message };
}
