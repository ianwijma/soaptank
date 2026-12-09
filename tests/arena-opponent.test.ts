import { describe, expect, test } from 'bun:test';
import { decodeArenaOpponent, encodeArenaOpponent } from '../src/game/core/arena-opponent';

describe('the arena opponent kept for a reload', () => {
  test('a kept opponent comes back for the same profile and the same driven tank', () => {
    const text = encodeArenaOpponent('p1', 'local:tank-a', 'draft-key');
    expect(decodeArenaOpponent(text, 'p1', 'local:tank-a')).toBe('draft-key');
  });

  test('a driven tank that is no tank of the address (null) matches only null', () => {
    const text = encodeArenaOpponent('p1', null, 'draft-key');
    expect(decodeArenaOpponent(text, 'p1', null)).toBe('draft-key');
    expect(decodeArenaOpponent(text, 'p1', 'local:tank-a')).toBeNull();
  });

  test('another driven tank, or another profile, gets nothing', () => {
    const text = encodeArenaOpponent('p1', 'local:tank-a', 'draft-key');
    expect(decodeArenaOpponent(text, 'p1', 'local:tank-b')).toBeNull();
    expect(decodeArenaOpponent(text, 'p1', null)).toBeNull();
    expect(decodeArenaOpponent(text, 'p2', 'local:tank-a')).toBeNull();
    expect(decodeArenaOpponent(text, undefined, 'local:tank-a')).toBeNull();
  });

  test('nothing kept, damaged text, a wrong version or an empty draft give nothing', () => {
    expect(decodeArenaOpponent(null, 'p1', null)).toBeNull();
    expect(decodeArenaOpponent('', 'p1', null)).toBeNull();
    expect(decodeArenaOpponent('{not json', 'p1', null)).toBeNull();
    expect(decodeArenaOpponent('null', 'p1', null)).toBeNull();
    expect(decodeArenaOpponent('7', 'p1', null)).toBeNull();
    const old = JSON.stringify({ version: 2, profileId: 'p1', driven: null, draft: 'k' });
    expect(decodeArenaOpponent(old, 'p1', null)).toBeNull();
    const empty = JSON.stringify({ version: 1, profileId: 'p1', driven: null, draft: '' });
    expect(decodeArenaOpponent(empty, 'p1', null)).toBeNull();
    const wrongType = JSON.stringify({ version: 1, profileId: 'p1', driven: null, draft: 5 });
    expect(decodeArenaOpponent(wrongType, 'p1', null)).toBeNull();
  });
});
