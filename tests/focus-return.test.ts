import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { FOCUS_FALLBACK_ATTRIBUTE, focusAfterDialog } from '../src/components/focus-return';

// Where the focus goes when a dialog closes (`Dialog` in components/ui.tsx). The loading screen's
// report dialog can close after loading finished: the "Report a problem" button that opened it is
// gone, and Play stands where it was.

const button = (name: string, isConnected = true) => ({ name, isConnected });

test('focus goes back to the control that opened the dialog while it is on the page', () => {
  const report = button('report');
  const play = button('play');
  expect(focusAfterDialog(report, () => play)).toBe(report);
});

test('when that control is gone, the marked fallback (Play) takes the focus', () => {
  const removed = button('report', false);
  const play = button('play');
  expect(focusAfterDialog(removed, () => play)).toBe(play);
  // Nothing had focus when the dialog opened: the fallback again.
  expect(focusAfterDialog(null, () => play)).toBe(play);
});

test('without a fallback on the page nobody takes the focus', () => {
  expect(focusAfterDialog(button('report', false), () => null)).toBeNull();
});

test('the fallback is looked for only when it is needed', () => {
  let looked = 0;
  const find = () => (looked++, null);
  focusAfterDialog(button('report'), find);
  expect(looked).toBe(0);
  focusAfterDialog(button('report', false), find);
  expect(looked).toBe(1);
});

test('Play carries the mark, and the dialog looks for that mark', () => {
  const read = (path: string) => readFileSync(`${import.meta.dir}/../${path}`, 'utf8');
  expect(read('src/components/asset-gate.tsx')).toContain('FOCUS_FALLBACK_ATTRIBUTE');
  expect(read('src/components/ui.tsx')).toContain('focusAfterDialog');
  expect(FOCUS_FALLBACK_ATTRIBUTE).toBe('data-focus-fallback');
});
