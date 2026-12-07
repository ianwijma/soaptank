import { expect, test } from 'bun:test';
import { STARTER } from '../src/game/data/catalog';
import { upgradeWeaponSummary } from '../src/game/core/upgrade-screen';

test('upgrade weapon summaries sort IDs, choose plurals, and keep the unassigned substring trims', () => {
  const tank = {
    ...STARTER,
    parts: [
      { ...STARTER.parts[1], type: 2002 },
      { ...STARTER.parts[1], key: 'second', type: 2001 },
      { ...STARTER.parts[1], key: 'third', type: 2001 },
    ],
  };
  expect(upgradeWeaponSummary(tank, 2)).toBe('2 Basic Cannons, 1 Heavy Cannon, ');
  expect(upgradeWeaponSummary(STARTER, 3)).toBe('N/A');
  tank.parts.push({ ...STARTER.parts[1], key: 'fourth', type: 2003 });
  expect(upgradeWeaponSummary(tank, 2)).toBe("2 BC's, 1 HC's, 1 MG's, ");
});
