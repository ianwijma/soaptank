import { describe, expect, test } from 'bun:test';
import { SKEW_MS } from '../src/game/core/library-sync';
import {
  planSubscriptionSync,
  sameState,
  type LocalSub,
  type RemoteSub,
  type SubRecord,
  type SubState,
} from '../src/game/core/subscription-sync';

/**
 * The pure part of the subscription sync (decision 185): the own tanks' rules (decision 168) with a
 * tank's id as its identity. Every case is a thing a player does on one of two devices.
 */

const state = (version = 1, seenVersion = version, pack: string | null = null): SubState => ({
  version,
  seenVersion,
  pack,
});
const local = (id: string, s: SubState, changedAt = 0): LocalSub => ({ id, state: s, changedAt });
const remote = (id: string, s: SubState, changedAt = 0): RemoteSub => ({
  id,
  state: s,
  changedAt,
});
const record = (agreed: Record<string, SubState> = {}): SubRecord => ({ account: 'a', agreed });
const T = 1_700_000_000_000;

describe('the plan of the subscription sync', () => {
  test('nothing differs: nothing to do', () => {
    expect(
      planSubscriptionSync({
        record: record({ x: state(2, 3) }),
        locals: [local('x', state(2, 3))],
        remotes: [remote('x', state(2, 3))],
      }),
    ).toEqual([]);
  });

  test('a subscription on one side only and never agreed is new: it goes to the other side', () => {
    const ops = planSubscriptionSync({
      record: record(),
      locals: [local('mine', state())],
      remotes: [remote('theirs', state(2))],
    });
    expect(ops).toEqual([
      { kind: 'push', id: 'mine' },
      { kind: 'pull', id: 'theirs' },
    ]);
  });

  test('the same on both sides and never agreed: only linked', () => {
    expect(
      planSubscriptionSync({
        record: record(),
        locals: [local('x', state(2, 2, '2026-12-04'))],
        remotes: [remote('x', state(2, 2, '2026-12-04'))],
      }),
    ).toEqual([{ kind: 'link', id: 'x' }]);
  });

  test('one side changed: the other follows (a picked version, a version seen, the pack mark off)', () => {
    const agreed = record({ x: state(1, 1, '2026-12-04') });
    expect(
      planSubscriptionSync({
        record: agreed,
        locals: [local('x', state(3, 3, null), T)],
        remotes: [remote('x', state(1, 1, '2026-12-04'), T - 1)],
      }),
    ).toEqual([{ kind: 'push', id: 'x' }]);
    expect(
      planSubscriptionSync({
        record: agreed,
        locals: [local('x', state(1, 1, '2026-12-04'))],
        remotes: [remote('x', state(1, 4, '2026-12-04'), T)],
      }),
    ).toEqual([{ kind: 'pull', id: 'x' }]);
  });

  test('a subscription removed on one side is removed on the other, when the other did not change it', () => {
    const agreed = record({ x: state(2) });
    expect(
      planSubscriptionSync({ record: agreed, locals: [], remotes: [remote('x', state(2))] }),
    ).toEqual([{ kind: 'push-delete', id: 'x' }]);
    expect(
      planSubscriptionSync({ record: agreed, locals: [local('x', state(2))], remotes: [] }),
    ).toEqual([{ kind: 'pull-delete', id: 'x' }]);
    expect(planSubscriptionSync({ record: agreed, locals: [], remotes: [] })).toEqual([
      { kind: 'unlink', id: 'x' },
    ]);
  });

  test('a delete against a change keeps the changed one, whichever side it is on', () => {
    const agreed = record({ x: state(2) });
    expect(
      planSubscriptionSync({ record: agreed, locals: [], remotes: [remote('x', state(3), T)] }),
    ).toEqual([{ kind: 'pull', id: 'x' }]);
    expect(
      planSubscriptionSync({ record: agreed, locals: [local('x', state(3), T)], remotes: [] }),
    ).toEqual([{ kind: 'push', id: 'x' }]);
  });

  test('both changed to different things: the clearly newer change wins', () => {
    const agreed = record({ x: state(1) });
    const plan = (localAt: number, remoteAt: number) =>
      planSubscriptionSync({
        record: agreed,
        locals: [local('x', state(2), localAt)],
        remotes: [remote('x', state(3), remoteAt)],
      });
    expect(plan(T + SKEW_MS + 1, T)).toEqual([{ kind: 'push', id: 'x' }]);
    expect(plan(T, T + SKEW_MS + 1)).toEqual([{ kind: 'pull', id: 'x' }]);
  });

  test('both changed and no clear newest (close times, or no time): the account side goes (UNCONFIRMED adaptation)', () => {
    const agreed = record({ x: state(1) });
    for (const [localAt, remoteAt] of [
      [T, T + SKEW_MS],
      [0, T],
      [T, 0],
    ])
      expect(
        planSubscriptionSync({
          record: agreed,
          locals: [local('x', state(2), localAt)],
          remotes: [remote('x', state(3), remoteAt)],
        }),
      ).toEqual([{ kind: 'pull', id: 'x' }]);
  });

  test('both changed to the same thing: only linked', () => {
    expect(
      planSubscriptionSync({
        record: record({ x: state(1) }),
        locals: [local('x', state(2))],
        remotes: [remote('x', state(2))],
      }),
    ).toEqual([{ kind: 'link', id: 'x' }]);
  });

  test('a device that held subscriptions logs in to an account that holds others: they merge', () => {
    const ops = planSubscriptionSync({
      record: record(),
      locals: [local('both', state(2), T), local('only-here', state(1), T)],
      remotes: [remote('both', state(3), T + 10 * SKEW_MS), remote('only-there', state(1), T)],
    });
    // The common tank differs and was never agreed: the newer change wins (here the account's).
    expect(ops).toEqual([
      { kind: 'pull', id: 'both' },
      { kind: 'push', id: 'only-here' },
      { kind: 'pull', id: 'only-there' },
    ]);
  });

  test('an account that answers with nothing is followed, unlike for own tanks: leaving a pack with nothing kept must stick', () => {
    // UNCONFIRMED adaptation: the own tanks put everything back here (an account may have lost it).
    const agreed = record({ a: state(1, 1, '2026-12-04'), b: state(1, 1, '2026-12-04') });
    expect(
      planSubscriptionSync({
        record: agreed,
        locals: [local('a', state(1, 1, '2026-12-04')), local('b', state(1, 1, '2026-12-04'))],
        remotes: [],
      }),
    ).toEqual([
      { kind: 'pull-delete', id: 'a' },
      { kind: 'pull-delete', id: 'b' },
    ]);
    // A tank the player changed meanwhile is still kept, and goes up again.
    expect(
      planSubscriptionSync({
        record: agreed,
        locals: [local('a', state(2, 2, null), T), local('b', state(1, 1, '2026-12-04'))],
        remotes: [],
      }),
    ).toEqual([
      { kind: 'push', id: 'a' },
      { kind: 'pull-delete', id: 'b' },
    ]);
  });

  test('the pack mark is part of the state', () => {
    expect(sameState(state(1, 1, '2026-12-04'), state(1, 1, null))).toBe(false);
    expect(sameState(state(1, 1, '2026-12-04'), state(1, 1, '2026-12-04'))).toBe(true);
  });
});
