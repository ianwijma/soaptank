import { describe, expect, test } from 'bun:test';
import { publishedVersionLabel } from '../src/game/core/published';

// The version label under the editor's tank name (plan, workstream E, "Top left": "The tank's name
// and its current version … A tank that was never published shows 'Not published'").
describe('publishedVersionLabel', () => {
  test('a published tank shows its newest published version, as the tank page writes one', () => {
    expect(publishedVersionLabel(1)).toBe('v1');
    expect(publishedVersionLabel(2)).toBe('v2');
    expect(publishedVersionLabel(37)).toBe('v37');
  });

  test('a tank with no published version shows "Not published"', () => {
    expect(publishedVersionLabel(undefined)).toBe('Not published');
    expect(publishedVersionLabel(null)).toBe('Not published');
  });

  test('anything that is no version number shows "Not published" too, never "v0" or "vNaN"', () => {
    for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])
      expect(publishedVersionLabel(bad)).toBe('Not published');
    expect(publishedVersionLabel('2' as unknown as number)).toBe('Not published');
  });
});
