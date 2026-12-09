import { describe, expect, test } from 'bun:test';
import {
  changedSincePublished,
  ownShare,
  partsIdentity,
  publishedVersionLabel,
  rolesOf,
} from '../src/game/core/published';
import type { TankDesign } from '../src/game/core/types';
import { STARTER } from '../src/game/data/catalog';
import { withRoles } from '../src/game/services/tank-code-build';

// The version label under the editor's tank name (plan, workstream E, "Top left": "The tank's name
// and its current version … A tank that was never published shows 'Not published'"; decision 182:
// a tank changed since shows the last published version with a "changed" mark).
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

  test('a tank changed since its last publish shows the version and "changed" (decision 182)', () => {
    expect(publishedVersionLabel(3, true)).toBe('v3, changed');
    expect(publishedVersionLabel(3, false)).toBe('v3');
    // Never published: nothing was published, so nothing changed.
    expect(publishedVersionLabel(undefined, true)).toBe('Not published');
    expect(publishedVersionLabel(0, true)).toBe('Not published');
  });
});

describe('changedSincePublished: one test for Share and the version label (decision 182)', () => {
  const tank: TankDesign = { ...STARTER, id: 'L1', name: 'L1' };
  const link = { id: 'pops', version: 3, identity: partsIdentity(tank), roles: rolesOf(tank) };
  const moved: TankDesign = {
    ...tank,
    parts: tank.parts.map((part, at) => (at === 0 ? { ...part, x: part.x + 5 } : part)),
  };
  const otherRoles = withRoles(tank, { enemy: true, player: !tank.avatar });

  test('the tank as it was published is no change; no link is none either', () => {
    expect(changedSincePublished(link, tank)).toBe(false);
    expect(changedSincePublished(undefined, moved)).toBe(false);
    // The name is no part of it.
    expect(changedSincePublished(link, { ...tank, name: 'Renamed' })).toBe(false);
  });

  test('a changed part is a change, and undoing it back is none', () => {
    expect(changedSincePublished(link, moved)).toBe(true);
    expect(changedSincePublished(link, { ...moved, parts: tank.parts })).toBe(false);
  });

  test('a change of only the roles is a change (decision 177), and ticking it back is none', () => {
    expect(rolesOf(otherRoles)).not.toBe(link.roles);
    expect(partsIdentity(otherRoles)).toBe(link.identity);
    expect(changedSincePublished(link, otherRoles)).toBe(true);
    expect(changedSincePublished(link, tank)).toBe(false);
  });

  test('a link made before identity and roles were kept counts as unchanged', () => {
    expect(changedSincePublished({}, moved)).toBe(false);
    expect(changedSincePublished({ identity: link.identity }, otherRoles)).toBe(false);
  });

  test('Share and the label can never disagree: Share gives the link exactly when nothing changed', () => {
    for (const held of [tank, moved, otherRoles, { ...tank, name: 'Renamed' }]) {
      const changed = changedSincePublished(link, held);
      expect(ownShare(link, held).kind).toBe(changed ? 'code' : 'link');
    }
  });
});
