import { describe, expect, test } from 'bun:test';
import { versionLabel } from '../src/components/version-label';

describe('versionLabel', () => {
  const commit = 'abc1234def5678abc1234def5678abc1234def56';
  test('a release shows only the version', () => {
    expect(versionLabel('0.1.1', commit, true)).toBe('v0.1.1');
  });
  test('any other build adds the short commit', () => {
    expect(versionLabel('0.1.1', commit, false)).toBe('v0.1.1 · abc1234');
  });
  test('no commit known shows only the version', () => {
    expect(versionLabel('0.1.1', '', false)).toBe('v0.1.1');
  });
});
