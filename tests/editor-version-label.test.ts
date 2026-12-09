import { describe, expect, test } from 'bun:test';
import { versionLabel } from '../src/game/core/published';

// The version label under the editor's tank name (plan, workstream E, "Top left": "The tank's name
// and its current version … A tank that was never published shows 'Not published'").
describe('versionLabel', () => {
  test('a published tank shows its newest published version, as the tank page writes one', () => {
    expect(versionLabel(1)).toBe('v1');
    expect(versionLabel(2)).toBe('v2');
    expect(versionLabel(37)).toBe('v37');
  });

  test('a tank with no published version shows "Not published"', () => {
    expect(versionLabel(undefined)).toBe('Not published');
    expect(versionLabel(null)).toBe('Not published');
  });

  test('anything that is no version number shows "Not published" too, never "v0" or "vNaN"', () => {
    for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])
      expect(versionLabel(bad)).toBe('Not published');
    expect(versionLabel('2' as unknown as number)).toBe('Not published');
  });
});
