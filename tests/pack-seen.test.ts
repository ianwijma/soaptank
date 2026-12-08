import { describe, expect, test } from 'bun:test';
import { asksForPacks, unseenWeek, weekToMarkSeen } from '../src/game/core/pack-seen';

// The weekly pack the main menu advertises (row G12, "Advertised").
const pack = (week: string, tanks = 60) => ({ week, tanks });
const weeks = [pack('2026-12-04'), pack('2026-11-27'), pack('2026-11-20')];

describe('unseenWeek', () => {
  test('a player who never opened the packs page is told about the newest pack', () => {
    expect(unseenWeek(weeks, null)).toBe('2026-12-04');
  });

  test('a newest pack the player has opened is not advertised', () => {
    expect(unseenWeek(weeks, '2026-12-04')).toBeNull();
    // Nor is one that is older than what they opened.
    expect(unseenWeek(weeks, '2026-12-11')).toBeNull();
  });

  test('a pack newer than the one opened is advertised', () => {
    expect(unseenWeek(weeks, '2026-11-27')).toBe('2026-12-04');
  });

  test('the newest is found whatever the order of the list', () => {
    expect(unseenWeek([...weeks].reverse(), '2026-11-27')).toBe('2026-12-04');
  });

  test('no packs, or a newest pack with no tank in it, is not advertised', () => {
    expect(unseenWeek([], null)).toBeNull();
    expect(unseenWeek([pack('2026-12-04', 0), pack('2026-11-27')], null)).toBeNull();
  });
});

describe('asksForPacks', () => {
  test('only a player who opened the packs page before, or holds a pack, is asked about', () => {
    expect(asksForPacks(null, null)).toBe(false);
    expect(asksForPacks('2026-11-27', null)).toBe(true);
    expect(asksForPacks(null, '2026-11-27')).toBe(true);
    expect(asksForPacks('2026-12-04', '2026-11-27')).toBe(true);
  });
});

describe('weekToMarkSeen', () => {
  test('is the newest week of the list, or none', () => {
    expect(weekToMarkSeen(weeks)).toBe('2026-12-04');
    expect(weekToMarkSeen([...weeks].reverse())).toBe('2026-12-04');
    expect(weekToMarkSeen([])).toBeNull();
  });
});
