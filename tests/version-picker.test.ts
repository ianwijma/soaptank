import { describe, expect, test } from 'bun:test';
import type { Subscription } from '../src/game/core/subscriptions';
import {
  NO_FACT,
  PICKER_ROWS,
  pickerBanner,
  pickerCells,
  pickerColumns,
  pickerDate,
  versionButtonLabel,
} from '../src/game/core/version-picker';
import type { WorkshopVersionSummary } from '../src/game/core/workshop-api';
import { STARTER } from '../src/game/data/catalog';

const held = (over: Partial<Subscription> = {}): Subscription => ({
  id: 'held',
  version: 2,
  code: 'ST2.x',
  name: 'Held',
  handle: 'ann',
  latestVersion: 4,
  seenVersion: 2,
  uses: 0,
  ...over,
});
const summary = (version: number, note: string | null = null): WorkshopVersionSummary => ({
  version,
  changeNote: note,
  publishedAt: Date.UTC(2026, 11, version),
  tier: 1,
  usableAsEnemy: true,
  usableByPlayer: true,
});

describe('the version picker table', () => {
  test('a readable tank fills every row, the weapon lines first', () => {
    const cells = pickerCells(STARTER);
    expect(PICKER_ROWS.slice(0, 3).map((row) => row.key)).toEqual([
      'primary',
      'secondary',
      'passive',
    ]);
    for (const row of PICKER_ROWS) expect(cells[row.key]).not.toBe('');
    expect(cells.tier).toMatch(/^Tier \d$/);
    expect(cells.parts).toBe(String(STARTER.parts.length));
    expect(cells.health).toMatch(/^\d+$/);
  });

  test('a tank the game cannot read has a dash in every row', () => {
    const cells = pickerCells(null);
    for (const row of PICKER_ROWS) expect(cells[row.key]).toBe(NO_FACT);
  });

  test('the same tank gives the same cells, and an enemy has no usable-from level', () => {
    expect(pickerCells(STARTER)).toEqual(pickerCells(structuredClone(STARTER)));
    expect(pickerCells({ ...STARTER, avatar: false }).usableFrom).toBe(NO_FACT);
  });

  test('a date reads the same on every device', () => {
    expect(pickerDate(Date.UTC(2026, 11, 6, 23, 59))).toBe('6 Dec 2026');
    expect(pickerDate(Date.UTC(2026, 0, 31))).toBe('31 Jan 2026');
    expect(pickerDate(Number.NaN)).toBe('');
  });
});

describe('the columns', () => {
  const versions = [summary(1), summary(2, 'Fixes the gun'), summary(3), summary(4, '  ')];

  test('newest on the left, the version held marked, the unseen ones new', () => {
    const columns = pickerColumns(held(), versions);
    expect(columns.map((c) => c.label)).toEqual(['v4', 'v3', 'v2', 'v1']);
    expect(columns.filter((c) => c.yours).map((c) => c.version)).toEqual([2]);
    expect(columns.filter((c) => c.isNew).map((c) => c.version)).toEqual([4, 3]);
    expect(columns[2].changeNote).toBe('Fixes the gun');
    // A blank note is no note.
    expect(columns[0].changeNote).toBeNull();
    expect(columns[0].date).toBe('4 Dec 2026');
  });

  test('versions the player has seen are not new, and a version older than the one held never is', () => {
    const columns = pickerColumns(held({ seenVersion: 4, version: 3 }), versions);
    expect(columns.some((c) => c.isNew)).toBe(false);
    expect(columns.find((c) => c.version === 3)?.yours).toBe(true);
  });

  test('the version held is a column even when the workshop leaves it out', () => {
    const columns = pickerColumns(held(), []);
    expect(columns).toHaveLength(1);
    expect(columns[0]).toMatchObject({ version: 2, yours: true, isNew: false, date: '' });
  });
});

describe('the banner and the button', () => {
  const columns = pickerColumns(held(), [summary(2), summary(4)]);

  test('a newer version the player had not seen is announced, and the tank stays put', () => {
    expect(pickerBanner(held(), 2, columns)).toBe(
      'v4 is new (4 Dec 2026). Your tank stays on v2 until you pick another.',
    );
  });

  test('nothing is announced when the newest was seen before or is the one held', () => {
    expect(pickerBanner(held(), 4, columns)).toBeNull();
    expect(pickerBanner(held({ version: 4, latestVersion: 4 }), 2, columns)).toBeNull();
  });

  test('the library button says Upgrade only while a newer version is unseen', () => {
    expect(versionButtonLabel(held())).toBe('Upgrade');
    expect(versionButtonLabel(held({ seenVersion: 4 }))).toBe('Pick a version');
    expect(versionButtonLabel(held({ latestVersion: 2 }))).toBe('Pick a version');
  });
});
