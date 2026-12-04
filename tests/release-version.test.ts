// The release version (tools/release/next-version.mjs, used by .github/workflows/release.yml).
import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  BUMPS,
  compareVersions,
  nextVersion,
  parseVersion,
  RELEASE_TYPES,
} from '../tools/release/next-version.mjs';

const root = path.resolve(import.meta.dirname, '..');
const script = path.join(root, 'tools', 'release', 'next-version.mjs');

describe('nextVersion', () => {
  // The same examples as .github/workflows/release.yml and docs/releasing.md.
  const cases = [
    ['1.2.3', 'patch', 'release', '1.2.4'],
    ['1.2.3', 'minor', 'release', '1.3.0'],
    ['1.2.3', 'major', 'release', '2.0.0'],
    ['1.2.3', 'patch', 'prerelease', '1.2.4-rc.0'],
    ['1.2.3', 'minor', 'prerelease', '1.3.0-rc.0'],
    ['1.2.3', 'major', 'prerelease', '2.0.0-rc.0'],
    ['1.3.0-rc.0', 'minor', 'prerelease', '1.3.0-rc.1'],
    ['1.3.0-rc.9', 'minor', 'prerelease', '1.3.0-rc.10'],
    ['1.3.0-rc.2', 'minor', 'release', '1.3.0'],
    ['1.2.4-rc.1', 'patch', 'release', '1.2.4'],
    ['2.0.0-rc.0', 'major', 'release', '2.0.0'],
    // A candidate of another version: the bump starts from its numbers.
    ['1.2.4-rc.1', 'minor', 'release', '1.3.0'],
    ['1.3.0-rc.2', 'major', 'prerelease', '2.0.0-rc.0'],
    ['1.3.0-rc.2', 'patch', 'release', '1.3.0'],
    // From this repository's first version, 0.1.0.
    ['0.1.0', 'patch', 'release', '0.1.1'],
    ['0.1.0', 'minor', 'prerelease', '0.2.0-rc.0'],
  ];
  for (const [current, bump, releaseType, expected] of cases) {
    test(`${current} + ${bump} ${releaseType} → ${expected}`, () => {
      expect(nextVersion(current, bump, releaseType)).toBe(expected);
    });
  }

  test('each prerelease run of the same bump makes the next release candidate', () => {
    let version = '0.2.0';
    const seen = [];
    for (let index = 0; index < 4; index++) {
      version = nextVersion(version, 'minor', 'prerelease');
      seen.push(version);
    }
    expect(seen).toEqual(['0.3.0-rc.0', '0.3.0-rc.1', '0.3.0-rc.2', '0.3.0-rc.3']);
    expect(nextVersion(version, 'minor', 'release')).toBe('0.3.0');
  });

  test('every bump and release type gives a newer, valid version', () => {
    for (const current of ['0.0.0', '1.2.3', '1.3.0-rc.1', '2.0.0-rc.0', '1.2.4-beta.7']) {
      for (const bump of BUMPS) {
        for (const releaseType of RELEASE_TYPES) {
          const next = nextVersion(current, bump, releaseType);
          const parsed = parseVersion(next);
          expect(parsed).not.toBeNull();
          expect(compareVersions(next, current)).toBeGreaterThan(0);
          expect((parsed?.prerelease.length ?? 0) > 0).toBe(releaseType === 'prerelease');
        }
      }
    }
  });

  test('another identifier starts a new series at .0', () => {
    expect(nextVersion('1.3.0-beta.3', 'minor', 'prerelease', 'rc')).toBe('1.3.0-rc.0');
    expect(nextVersion('1.2.3', 'minor', 'prerelease', 'beta')).toBe('1.3.0-beta.0');
    expect(nextVersion('1.2.3', 'minor', 'prerelease', '')).toBe('1.3.0-rc.0');
  });

  test('an identifier that would go backwards is refused', () => {
    expect(() => nextVersion('1.3.0-rc.2', 'minor', 'prerelease', 'beta')).toThrow(/not newer/);
  });

  test('bad input is refused', () => {
    expect(() => nextVersion('1.2', 'patch', 'release')).toThrow(/not a valid semver/);
    expect(() => nextVersion('v1.2.3', 'patch', 'release')).toThrow(/not a valid semver/);
    expect(() => nextVersion('1.2.3', 'huge', 'release')).toThrow(/Unknown version bump/);
    expect(() => nextVersion('1.2.3', 'patch', 'stable')).toThrow(/Unknown release type/);
    expect(() => nextVersion('1.2.3', 'patch', 'prerelease', 'r c')).toThrow(/identifier/);
    expect(() => nextVersion('1.2.3', 'patch', 'prerelease', 'rc.1')).toThrow(/identifier/);
    expect(() => nextVersion('1.2.3', 'patch', 'prerelease', '12')).toThrow(/identifier/);
    // Not used for a stable release, so not checked.
    expect(nextVersion('1.2.3', 'patch', 'release', 'r c')).toBe('1.2.4');
  });
});

describe('compareVersions', () => {
  test('orders versions by SemVer precedence', () => {
    // The example from semver.org, section 11.
    const ordered = [
      '1.0.0-alpha',
      '1.0.0-alpha.1',
      '1.0.0-alpha.beta',
      '1.0.0-beta',
      '1.0.0-beta.2',
      '1.0.0-beta.11',
      '1.0.0-rc.1',
      '1.0.0',
      '1.0.1',
      '1.1.0',
      '1.10.0',
      '2.0.0',
    ];
    for (let low = 0; low < ordered.length; low++) {
      expect(compareVersions(ordered[low], ordered[low])).toBe(0);
      for (let high = low + 1; high < ordered.length; high++) {
        expect(compareVersions(ordered[low], ordered[high])).toBeLessThan(0);
        expect(compareVersions(ordered[high], ordered[low])).toBeGreaterThan(0);
      }
    }
  });

  test('refuses versions it cannot parse', () => {
    expect(parseVersion('1.02.3')).toBeNull();
    expect(parseVersion('1.2.3-01')).toBeNull();
    expect(parseVersion('1.2.3+build')).toBeNull();
    expect(() => compareVersions('1.2.3', 'latest')).toThrow(/not a valid semver/);
  });
});

// The workflow runs the script with Node, without installing anything.
describe('as a script', () => {
  test('prints the version after the one in package.json', () => {
    const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
    const result = spawnSync('node', [script, 'minor', 'release'], { encoding: 'utf8' });
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe(nextVersion(version, 'minor', 'release'));
  });

  test('exits 1 with a message on bad input', () => {
    const result = spawnSync('node', [script, 'huge', 'release'], { encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/Unknown version bump/);
    expect(result.stdout).toBe('');
  });
});
