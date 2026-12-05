import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DRAW_SIZE_DESKTOP, DRAW_SIZE_PHONE, PHONE_SHORT_SIDE } from '../src/game/core/draw-size';

const css = readFileSync(join(resolve(import.meta.dir, '..'), 'src', 'app', 'globals.css'), 'utf8');

// The rule itself is pinned in tests/draw-size.test.ts. A phone has a coarse primary pointer and a
// shorter side under 600, so the media query tests each side on its own: either one under 600 is
// enough, in portrait (390x844) and in landscape (844x390), and a tablet (820x1180) matches neither.
test('globals.css repeats the core rule for the first paint', () => {
  expect(css).toContain(`--draw-size: ${DRAW_SIZE_DESKTOP};`);
  expect(css).toContain(`--draw-size: ${DRAW_SIZE_PHONE};`);
  const limit = `${PHONE_SHORT_SIDE - 1}px`;
  expect(css).toContain(`(pointer: coarse) and (max-device-width: ${limit})`);
  expect(css).toContain(`(pointer: coarse) and (max-device-height: ${limit})`);
});
