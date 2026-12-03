import { expect, test } from 'bun:test';
import { WIN_PROGRESS_LAST, WIN_SCREEN, WinScreenState } from '../src/game/core/win-screen';

test('win preparation takes forty frames, with the dim progress at 39, before the fade', () => {
  const state = new WinScreenState();
  expect([state.contentFrame, state.alpha, state.progress, state.progressFraction]).toEqual([
    1, 0, 0, 0,
  ]);
  for (let i = 0; i < 20; i++) state.advance();
  expect(state.progressFraction).toBeCloseTo(20 / WIN_PROGRESS_LAST, 12);
  for (let i = 0; i < 19; i++) state.advance();
  expect([state.contentFrame, state.alpha, state.progress, state.progressFraction]).toEqual([
    1, 0, 39, 1,
  ]);
  state.advance();
  expect([state.contentFrame, state.alpha, state.progress]).toEqual([2, 0, 39]);
  state.advance();
  expect([state.contentFrame, state.alpha]).toEqual([3, 22 / 256]);
  for (let i = 0; i < 21; i++) state.advance();
  expect([state.contentFrame, state.alpha, state.complete]).toEqual([24, 1, false]);
  state.advance();
  expect([state.age, state.contentFrame, state.complete]).toEqual([63, 25, true]);
  state.advance();
  expect(state.age).toBe(63);
});

test('win retains the authored active controls and static title while omitting the parts-pack promotion', () => {
  expect(WIN_SCREEN.pieces.filter((p) => p.name).map((p) => [p.symbol, p.x, p.y])).toEqual([
    [2260, 275, 191.2],
    [2263, 275.05, 393.75],
  ]);
  expect(WIN_SCREEN.pieces.find((p) => p.symbol === 2273)?.text).toBe(
    "You've Proven Yourself The Greatest!",
  );
  for (const id of WIN_SCREEN.omittedSymbols)
    expect(WIN_SCREEN.pieces.some((p) => p.symbol === id)).toBe(false);
});
