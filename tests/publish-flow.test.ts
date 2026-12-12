import { describe, expect, test } from 'bun:test';
import {
  BOTH_ROLES,
  PUBLISH_HANDLE_MAX,
  PUBLISH_NAME_MAX,
  PUBLISH_NOTE_MAX,
  handleProblem,
  nameProblem,
  noteProblem,
  publishSteps,
  rolesProblem,
  suggestedName,
} from '../src/game/core/publish';
import { decodeBuildCode, encodeBuildCode } from '../src/game/core/tank-code-v2';
import { AccountError, type AccountClient } from '../src/game/services/account-client';
import {
  codeForPublish,
  publishFailure,
  publishNewTank,
  publishNewVersion,
} from '../src/game/services/account-publish';
import { designFromBuild, savedRoles, withRoles } from '../src/game/services/tank-code-build';
import { encodeTankCode } from '../src/game/services/tank-code';
import { defaultProfile, saveCreatedTank } from '../src/game/services/profile';

const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
const CODE = encodeBuildCode({ enemy: true, player: true, parts: [part(1003), part(2001, 500)] });
const design = () => designFromBuild(decodeBuildCode(CODE), CODE);

describe('the rules the flow checks before it asks the server', () => {
  test('both roles are ticked to begin with, and at least one must stay ticked (decisions 40, 120)', () => {
    expect(BOTH_ROLES).toEqual({ enemy: true, player: true });
    expect(rolesProblem(BOTH_ROLES)).toBeNull();
    expect(rolesProblem({ enemy: true, player: false })).toBeNull();
    expect(rolesProblem({ enemy: false, player: true })).toBeNull();
    expect(rolesProblem({ enemy: false, player: false })).toContain('Choose who can use');
  });

  test('a name is 1 to 24 characters, a note up to 140, a handle 1 to 32 with spaces (121, 123)', () => {
    expect(nameProblem('Foam Fortress')).toBeNull();
    expect(nameProblem('   ')).not.toBeNull();
    expect(nameProblem('x'.repeat(PUBLISH_NAME_MAX))).toBeNull();
    expect(nameProblem('x'.repeat(PUBLISH_NAME_MAX + 1))).toContain('24');
    expect(noteProblem('')).toBeNull();
    expect(noteProblem('x'.repeat(PUBLISH_NOTE_MAX))).toBeNull();
    expect(noteProblem('x'.repeat(PUBLISH_NOTE_MAX + 1))).toContain('140');
    expect(handleProblem('foam wright')).toBeNull();
    expect(handleProblem('')).not.toBeNull();
    expect(handleProblem('x'.repeat(PUBLISH_HANDLE_MAX + 1))).toContain('32');
  });

  test('characters are counted as a person counts them, not in UTF-16 units', () => {
    expect(nameProblem('🙂'.repeat(PUBLISH_NAME_MAX))).toBeNull();
    expect(nameProblem('🙂'.repeat(PUBLISH_NAME_MAX + 1))).not.toBeNull();
  });

  test('a letter written in two pieces counts once, as the server counts it', () => {
    const decomposed = 'é'.repeat(PUBLISH_NAME_MAX);
    expect(nameProblem(decomposed)).toBeNull();
    expect(nameProblem('é'.repeat(PUBLISH_NAME_MAX + 1))).not.toBeNull();
    // A full-width handle is the plain one (NFKC), so it fits the same limit.
    expect(handleProblem('Ａ'.repeat(32))).toBeNull();
  });

  test('the library name is offered, tidied and cut to a published name', () => {
    expect(suggestedName('  Foam   Fortress ')).toBe('Foam Fortress');
    expect(suggestedName('y'.repeat(100))).toHaveLength(PUBLISH_NAME_MAX);
  });

  test('the handle step is only for the first publish', () => {
    expect(publishSteps({ needsHandle: true })).toEqual(['handle', 'details', 'confirm']);
    expect(publishSteps({ needsHandle: false })).toEqual(['details', 'confirm']);
  });
});

describe('the code that is published', () => {
  test('carries the roles the player ticked, whatever role the library tank has', () => {
    const tank = design();
    const decoded = (enemy: boolean, player: boolean) =>
      decodeBuildCode(codeForPublish(tank, { enemy, player }));
    expect(decoded(true, true)).toMatchObject({ enemy: true, player: true });
    expect(decoded(true, false)).toMatchObject({ enemy: true, player: false });
    expect(decoded(false, true)).toMatchObject({ enemy: false, player: true });
    expect(decoded(true, true).parts).toHaveLength(2);
  });
});

describe('the roles of the Save step (decision 40)', () => {
  // A design with no code of its own: one role, the library's tank before any box was ticked.
  const plain = (avatar: boolean) => {
    const { sourceCode: _code, ...rest } = design();
    return { ...rest, avatar };
  };

  test('a tank that never had its boxes ticked holds no roles', () => {
    expect(savedRoles(plain(false))).toBeNull();
    expect(savedRoles(plain(true))).toBeNull();
  });

  test('saving with both roles puts both marks in its code, and the stats role follows "player"', () => {
    const tank = withRoles(plain(false), { enemy: true, player: true });
    expect(tank.avatar).toBe(true);
    expect(decodeBuildCode(tank.sourceCode!)).toMatchObject({ enemy: true, player: true });
    expect(savedRoles(tank)).toEqual({ enemy: true, player: true });
  });

  test('one role only: its mark alone, and the role of the tank follows it', () => {
    const asEnemy = withRoles(plain(true), { enemy: true, player: false });
    expect(asEnemy.avatar).toBe(false);
    expect(savedRoles(asEnemy)).toEqual({ enemy: true, player: false });
    const asPlayer = withRoles(plain(false), { enemy: false, player: true });
    expect(asPlayer.avatar).toBe(true);
    expect(savedRoles(asPlayer)).toEqual({ enemy: false, player: true });
  });

  test('the roles follow the code only while its parts and role are the tank’s', () => {
    const tank = withRoles(plain(false), { enemy: true, player: true });
    // Another part: the code no longer describes the tank, so no roles are read from it.
    expect(savedRoles({ ...tank, parts: tank.parts.slice(1) })).toBeNull();
    // Another role: the same.
    expect(savedRoles({ ...tank, avatar: false })).toBeNull();
  });

  test('the library keeps the code of a tank with both roles, and none of a tank with one', () => {
    const profile = defaultProfile();
    const both = saveCreatedTank(profile, withRoles(plain(false), { enemy: true, player: true }));
    expect(savedRoles(both.tank)).toEqual({ enemy: true, player: true });
    expect(both.tank.avatar).toBe(true);
    const one = saveCreatedTank(profile, withRoles(plain(false), { enemy: true, player: false }));
    expect(one.tank.sourceCode).toBeUndefined();
    expect(one.tank.avatar).toBe(false);
    // A code of other parts than the tank's is not kept.
    const stale = saveCreatedTank(profile, {
      ...withRoles(plain(false), { enemy: true, player: true }),
      parts: plain(false).parts.slice(1),
    });
    expect(stale.tank.sourceCode).toBeUndefined();
  });

  test('the code written for a tank saved with roles keeps its marks, and no role the tank lacks', async () => {
    const both = withRoles(plain(false), { enemy: true, player: true });
    expect(decodeBuildCode(await encodeTankCode(both))).toMatchObject({
      enemy: true,
      player: true,
    });
    // A tank saved as an enemy only is never written with the player's mark.
    const enemy = withRoles(plain(true), { enemy: true, player: false });
    expect(decodeBuildCode(await encodeTankCode(enemy))).toMatchObject({
      enemy: true,
      player: false,
    });
  });

  test('the draft of the editor holds the roles in the design it is handed', () => {
    // The editor hands its draft `withRoles(design, roles)`: a resumed draft reads the roles back,
    // also when a role was unticked on a tank whose code marked both (finding of the review).
    const both = withRoles(plain(false), { enemy: true, player: true });
    const enemyOnly = withRoles(both, { enemy: true, player: false });
    expect(savedRoles(enemyOnly)).toEqual({ enemy: true, player: false });
    expect(enemyOnly.avatar).toBe(false);
    const playerOnly = withRoles(enemyOnly, { enemy: false, player: true });
    expect(savedRoles(playerOnly)).toEqual({ enemy: false, player: true });
    expect(playerOnly.avatar).toBe(true);
  });
});

/** A fake account client that records the calls and answers what it is told. */
function fake(answer: (method: string, path: string, body: unknown) => unknown) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  const client: Pick<AccountClient, 'request'> = {
    request: async (method, path, body) => {
      calls.push({ method, path, body });
      const result = answer(method, path, body);
      if (result instanceof Error) throw result;
      return result;
    },
  };
  return { client, calls };
}
const created = (version = 1) => ({
  id: 'abc_DEF-123',
  name: 'Foam Fortress',
  version,
  publishedAt: 5,
  publisher: { handle: 'foamwright' },
  publishesLeftToday: 9,
});

describe('publishing with a fake server', () => {
  test('a new tank goes with its name, code, note and, the first time, the handle', async () => {
    const { client, calls } = fake(() => created());
    const out = await publishNewTank(client, {
      name: '  Foam   Fortress ',
      code: CODE,
      note: ' First one ',
      handle: ' foam wright ',
    });
    expect(calls).toEqual([
      {
        method: 'POST',
        path: '/me/tanks',
        body: {
          name: 'Foam Fortress',
          code: CODE,
          termsVersion: '1',
          changeNote: 'First one',
          handle: 'foam wright',
        },
      },
    ]);
    expect(out).toEqual({
      id: 'abc_DEF-123',
      name: 'Foam Fortress',
      version: 1,
      publishedAt: 5,
      handle: 'foamwright',
      publishesLeftToday: 9,
    });
  });

  test('an empty note and no handle are left out of the request', async () => {
    const { client, calls } = fake(() => created());
    await publishNewTank(client, { name: 'Pops', code: CODE, note: '   ' });
    expect(calls[0]!.body).toEqual({ name: 'Pops', code: CODE, termsVersion: '1' });
  });

  test('a new version goes to the tank, with no name', async () => {
    const { client, calls } = fake(() => created(2));
    const out = await publishNewVersion(client, 'abc_DEF-123', { code: CODE, note: 'Faster' });
    expect(calls[0]).toEqual({
      method: 'POST',
      path: '/me/tanks/abc_DEF-123/versions',
      body: { code: CODE, termsVersion: '1', changeNote: 'Faster' },
    });
    expect(out.version).toBe(2);
    await expect(
      publishNewVersion(client, '../x', { code: CODE, note: '' }),
    ).rejects.toBeInstanceOf(AccountError);
    expect(calls).toHaveLength(1);
  });

  test('an answer that is not a published tank is a bad answer, never a half result', async () => {
    for (const answer of [null, {}, { id: 'bad id!', version: 1 }, { id: 'abc', version: 0 }]) {
      const { client } = fake(() => answer);
      await expect(
        publishNewTank(client, { name: 'a', code: CODE, note: '' }),
      ).rejects.toMatchObject({
        kind: 'bad-answer',
      });
    }
  });
});

describe('what a failed publish says and where the player goes to fix it', () => {
  const refused = (code: string, message: string, field?: string, status = 400) =>
    new AccountError('refused', message, status, code, field);

  test('a name the server turned away is shown in the server words, on the Details step (137)', () => {
    expect(publishFailure(refused('name_refused', 'This name is not allowed.', 'name'))).toEqual({
      kind: 'name',
      message: 'This name is not allowed.',
      step: 'details',
    });
  });

  test('a taken or refused handle sends the player back to the Handle step', () => {
    expect(
      publishFailure(refused('handle_taken', 'Someone else has this handle.', 'handle', 409)),
    ).toMatchObject({ kind: 'handle', step: 'handle' });
  });

  test('a note too long, or a tank the server refuses, stay on Details', () => {
    expect(
      publishFailure(refused('change_note_too_long', 'A change note is at most 140 characters.')),
    ).toMatchObject({ kind: 'note', step: 'details' });
    expect(publishFailure(refused('bad_tank', 'No role is marked.', 'code'))).toMatchObject({
      kind: 'tank',
    });
  });

  test('the daily cap says so in the server words (125)', () => {
    const cap = new AccountError(
      'refused',
      'You have published as much as is allowed today. Try again tomorrow (UTC).',
      429,
      'daily_cap',
      undefined,
      3600,
    );
    expect(publishFailure(cap)).toEqual({
      kind: 'daily-cap',
      message: 'You have published as much as is allowed today. Try again tomorrow (UTC).',
    });
  });

  test('a handle the account already has says to look before publishing again, on Details', () => {
    const failure = publishFailure(
      refused('handle_already_set', 'This account has a handle.', 'handle'),
    );
    expect(failure).toMatchObject({ kind: 'handle-set', step: 'details' });
    expect(failure.message).toContain('look on your page');
  });

  test('a tank the workshop does not know is a dead link only on a new version', () => {
    const missing = refused('not_found', 'No such tank.', undefined, 404);
    expect(publishFailure(missing, { onVersion: true })).toMatchObject({
      kind: 'gone',
      step: 'details',
    });
    expect(
      publishFailure(refused('forbidden', 'x', undefined, 403), { onVersion: true }).kind,
    ).toBe('gone');
    // A new tank has no link to lose: the same answer is plain, and a blamed field still routes.
    expect(publishFailure(missing).kind).toBe('other');
    expect(
      publishFailure(refused('name_refused', 'x', 'name', 403), { onVersion: true }).kind,
    ).toBe('name');
  });

  test('not logged in, banned and an unreachable workshop each have a kind of their own', () => {
    expect(publishFailure(new AccountError('not-logged-in', 'x', 401)).kind).toBe('login');
    expect(publishFailure(new AccountError('banned', 'x', 403, 'banned')).kind).toBe('banned');
    for (const kind of ['unreachable', 'off', 'server'] as const)
      expect(publishFailure(new AccountError(kind, 'x')).kind).toBe('unreachable');
    expect(publishFailure(new Error('boom')).kind).toBe('other');
  });
});
