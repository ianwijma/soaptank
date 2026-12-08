import { expect, test } from 'bun:test';
import { STARTER, costs } from '../src/game/data/catalog';
import { tankStats } from '../src/game/simulation/tank-stats';
import { REPORT_REASONS as SERVER_REASONS } from '../src/game/core/report-reasons';
import { isReportReason, REPORT_REASONS, tankPageFacts } from '../src/game/core/workshop-tank';

// What a tank's page says: the numbers come from the tank's own parts with the game's formulas.

test("the facts are the game's own numbers for the parts", () => {
  const facts = tankPageFacts(STARTER, { usableByPlayer: true, usableAsEnemy: false });
  const stats = tankStats({ parts: STARTER.parts, role: 'player' });
  expect(facts).toMatchObject({
    role: 'player',
    parts: STARTER.parts.length,
    tier: stats.tier,
    health: stats.health,
    turnRate: String(stats.turnRate),
    reward: stats.reward,
    ...costs(STARTER.parts),
  });
  expect(facts.speed).toBe(`${Math.round(stats.speed * 100)}%`);
  expect(facts.usableFrom).toBeGreaterThanOrEqual(0);
  expect(facts.weapons.map((line) => line.label)).toEqual(['Primary', 'Secondary', 'Passive']);
});

test("a tank marked for both shows the player's numbers; one for enemies only shows the enemy's", () => {
  const both = tankPageFacts(STARTER, { usableByPlayer: true, usableAsEnemy: true });
  expect(both.role).toBe('player');
  const enemy = tankPageFacts(STARTER, { usableByPlayer: false, usableAsEnemy: true });
  expect(enemy.role).toBe('enemy');
  // An enemy has no level to be used from, and its speed is pixels a frame.
  expect(enemy.usableFrom).toBeNull();
  expect(enemy.speed).not.toContain('%');
  expect(enemy.health).toBe(tankStats({ parts: STARTER.parts, role: 'enemy' }).health);
});

test('there are four report reasons, with no "other" and no free text (decision 132)', () => {
  expect(REPORT_REASONS.map((reason) => reason.label)).toEqual([
    'Offensive name or note',
    'Offensive drawing',
    'Broken or unfair tank',
    'Spam or copy',
  ]);
  expect(isReportReason('spam_or_copy')).toBe(true);
  // The page's ids are the server's, and only those (it once had ids of its own, all refused).
  expect(REPORT_REASONS.map((reason) => reason.id)).toEqual([...SERVER_REASONS]);
  expect(isReportReason('spam')).toBe(false);
  expect(isReportReason('other')).toBe(false);
  expect(isReportReason(undefined)).toBe(false);
  expect(new Set(REPORT_REASONS.map((reason) => reason.id)).size).toBe(4);
});
