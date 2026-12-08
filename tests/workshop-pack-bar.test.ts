import { describe, expect, test } from 'bun:test';
import { newestPack, packBarFacts, PACK_BAR_TITLE } from '../src/game/core/workshop-packs';

// What the bar at the foot of Browse says about this week's pack (step 9, row G5e).
const FRIDAY = Date.UTC(2026, 11, 4, 6, 0);
const pack = (week: string, tanks = 53) => ({ week, perTier: 10, builtAt: FRIDAY, tanks });

describe('the pack bar of Browse', () => {
  test('the newest pack of the list is the one it advertises, whatever order the list is in', () => {
    const list = [pack('2026-11-27'), pack('2026-12-04'), pack('2026-11-20')];
    expect(newestPack(list)?.week).toBe('2026-12-04');
    expect(newestPack([...list].reverse())?.week).toBe('2026-12-04');
  });

  test('no pack, no bar', () => {
    expect(newestPack([])).toBeNull();
  });

  test('it names the week, the tanks and when the server built it, as the packs page does', () => {
    expect(PACK_BAR_TITLE).toBe("This week's pack");
    expect(packBarFacts(pack('2026-12-04'))).toBe(
      'Week 49 · 53 tanks · built Fri 4 Dec 2026, 06:00 UTC',
    );
    expect(packBarFacts(pack('2026-12-04', 1))).toContain('1 tank ·');
    expect(packBarFacts(pack('2026-12-04', 0))).toContain('No tanks');
  });
});
