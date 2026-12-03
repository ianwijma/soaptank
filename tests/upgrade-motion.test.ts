import { describe, expect, test } from 'bun:test';
import { UPGRADE_PROGRESS_LAST, UpgradeMenuMotion } from '../src/game/core/upgrade-motion';

function advance(menu: UpgradeMenuMotion, count: number) {
  return Array.from({ length: count }, () => menu.advance()).flat();
}

function openingSteps(count = 39) {
  const menu = new UpgradeMenuMotion();
  const commands = advance(menu, count);
  return { menu, commands };
}

describe('UpgradeMenu retained presentation clock', () => {
  test('starts opaque and keeps loaded cards independent of delayed bottom controls', () => {
    const menu = new UpgradeMenuMotion();
    expect(menu.foregroundAlpha).toBe(1);
    expect(menu.counter).toBe(0);
    expect(menu.cardInputEnabled).toBe(true);
    expect(menu.bottomInputEnabled).toBe(false);
    const commands = advance(menu, 38);
    expect(menu.foregroundAlpha).toBe(1);
    expect(menu.counter).toBe(38);
    expect(menu.bottomInputEnabled).toBe(false);
    expect(commands.some((command) => command.type === 'write-foreground-alpha')).toBe(false);
    expect(menu.advance()).toEqual([{ type: 'attach-bottom-handlers' }]);
    expect(menu.counter).toBe(39);
    expect(menu.bottomInputEnabled).toBe(true);
    expect(advance(menu, 5)).toEqual([]);
  });

  test('the counter runs 0 to 39 over the opening and holds, and its fraction drives the dim', () => {
    const menu = new UpgradeMenuMotion();
    expect([menu.counter, menu.progressFraction]).toEqual([0, 0]);
    advance(menu, 20);
    expect(menu.counter).toBe(20);
    expect(menu.progressFraction).toBeCloseTo(20 / UPGRADE_PROGRESS_LAST, 12);
    advance(menu, 19);
    expect([menu.counter, menu.progressFraction]).toEqual([39, 1]);
    advance(menu, 10);
    expect([menu.counter, menu.progressFraction]).toEqual([39, 1]);
    expect(menu.foregroundAlpha).toBe(1);
    menu.beginClosing();
    advance(menu, 40);
    expect([menu.counter, menu.progressFraction]).toEqual([-1, 0]);
  });

  test('selection counts a partial opening back down instead of inventing a completed one', () => {
    const { menu } = openingSteps(7);
    expect(menu.beginClosing()).toBe(true);
    expect(menu.cardInputEnabled).toBe(false);
    expect(menu.bottomInputEnabled).toBe(false);
    expect(menu.beginClosing()).toBe(false);
    const frames = Array.from({ length: 8 }, () => menu.advance());
    expect(frames.flat().map((command) => command.type)).toEqual(
      Array(8).fill('write-foreground-alpha'),
    );
    expect(menu.counter).toBe(-1);
    expect(menu.finished).toBe(false);
    expect(menu.advance()).toEqual([{ type: 'finish' }]);
  });

  test('a two-frame opening closes in three writes and finishes one frame later', () => {
    const { menu } = openingSteps(2);
    menu.beginClosing();
    expect(menu.advance().map((command) => command.type)).toEqual(['write-foreground-alpha']);
    expect(menu.counter).toBe(1);
    expect(menu.advance()).toEqual([
      { type: 'write-foreground-alpha', value: 249 / 256 - 0.025, alpha: 242 / 256 },
    ]);
    expect(menu.counter).toBe(0);
    expect(menu.advance().map((command) => command.type)).toEqual(['write-foreground-alpha']);
    expect(menu.counter).toBe(-1);
    expect(menu.advance()).toEqual([{ type: 'finish' }]);
  });

  test('a selection before the first clock step still performs its one closing write', () => {
    const menu = new UpgradeMenuMotion();
    menu.beginClosing();
    expect(menu.advance()).toEqual([
      { type: 'write-foreground-alpha', value: 0.975, alpha: 249 / 256 },
    ]);
    expect(menu.counter).toBe(-1);
    expect(menu.finished).toBe(false);
    expect(menu.advance()).toEqual([{ type: 'finish' }]);
  });

  test('steady closing writes forty times, retains signed alpha and finishes one frame later', () => {
    const { menu } = openingSteps();
    menu.beginClosing();
    const frames = Array.from({ length: 40 }, () => menu.advance());
    expect(
      frames.flat().filter((command) => command.type === 'write-foreground-alpha'),
    ).toHaveLength(40);
    expect(frames[0]).toEqual([{ type: 'write-foreground-alpha', value: 0.975, alpha: 249 / 256 }]);
    expect(frames[35][0]).toMatchObject({ alpha: 4 / 256 });
    expect(frames[36][0]).toMatchObject({ alpha: -2 / 256 });
    expect(frames[37][0]).toMatchObject({ alpha: -8 / 256 });
    expect(frames[38][0]).toMatchObject({ alpha: -14 / 256 });
    expect(frames[39][0]).toMatchObject({ alpha: -20 / 256 });
    expect(menu.foregroundAlpha).toBe(-20 / 256);
    expect(menu.counter).toBe(-1);
    expect(menu.finished).toBe(false);
    expect(menu.bottomInputEnabled).toBe(true);
    expect(menu.advance()).toEqual([{ type: 'finish' }]);
    expect(menu.finished).toBe(true);
    expect(menu.bottomInputEnabled).toBe(false);
    expect(menu.advance()).toEqual([]);
  });

  test('an already enabled bottom action remains usable while cards are closing', () => {
    const { menu } = openingSteps();
    menu.beginClosing();
    expect(menu.bottomInputEnabled).toBe(true);
    expect(menu.showChild('creator')).toBe(true);
    expect(menu.bottomHandlersAttached).toBe(true);
    expect(menu.bottomInputEnabled).toBe(false);
    advance(menu, 3);
    expect(menu.returnToOffers()).toBe(true);
    expect(menu.bottomInputEnabled).toBe(true);
    expect(menu.cardInputEnabled).toBe(false);
    expect(menu.counter).toBe(36);
  });

  test('creator and viewer visits keep the same clock and alpha', () => {
    const { menu } = openingSteps(10);
    menu.showChild('creator');
    expect(menu.cardInputEnabled).toBe(false);
    advance(menu, 3);
    expect(menu.returnToOffers()).toBe(true);
    expect(menu.counter).toBe(13);
    menu.showChild('viewer');
    expect(menu.advance()).toEqual([{ type: 'update-viewer' }]);
    menu.returnToOffers();
    expect(menu.counter).toBe(14);
    expect(menu.foregroundAlpha).toBe(1);
    expect(menu.advance()).toEqual([]);
    expect(menu.counter).toBe(15);
  });

  test('bottom listeners attach while a child is displayed without restarting on return', () => {
    const { menu } = openingSteps(38);
    menu.showChild('creator');
    expect(menu.advance()).toEqual([{ type: 'attach-bottom-handlers' }]);
    expect(menu.bottomHandlersAttached).toBe(true);
    expect(menu.bottomInputEnabled).toBe(false);
    menu.returnToOffers();
    expect(menu.bottomInputEnabled).toBe(true);
    expect(menu.counter).toBe(39);
    expect(menu.advance()).toEqual([]);
  });

  test('a retained viewer updates before the closing completion callback', () => {
    const { menu } = openingSteps();
    menu.beginClosing();
    menu.showChild('viewer');
    expect(menu.advance()).toEqual([
      { type: 'update-viewer' },
      { type: 'write-foreground-alpha', value: 0.975, alpha: 249 / 256 },
    ]);
    advance(menu, 39);
    expect(menu.finished).toBe(false);
    expect(menu.advance()).toEqual([{ type: 'update-viewer' }, { type: 'finish' }]);
    expect(menu.child).toBeNull();
    expect(menu.showChild('creator')).toBe(false);
    expect(menu.returnToOffers()).toBe(false);
    expect(menu.advance()).toEqual([]);
  });
});
