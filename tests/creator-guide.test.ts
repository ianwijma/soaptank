import { expect, test } from 'bun:test';
import { CREATOR_GUIDE, advanceCreatorGuide } from '../src/game/core/creator-guide';

test('creator tutorial keeps six authored pages, offscreen initial Back, and its parent offset', () => {
  expect(CREATOR_GUIDE.symbol).toBe(968);
  expect(CREATOR_GUIDE.frames.map((f) => f.frame)).toEqual([2, 3, 4, 5, 6, 7]);
  expect(CREATOR_GUIDE.parent).toMatchObject({ tx: -213, ty: -280 });
  const first = CREATOR_GUIDE.frames[0];
  expect(first.buttons.find((b) => b.name === 'back_tut')!.matrix.ty).toBeLessThan(0);
  expect(first.text.replace(/\s+/g, ' ')).toContain('Tank Editor/Creator');
  expect(CREATOR_GUIDE.frames[5].text).toContain('symmetric mode');
});

test('Next and Back follow frame stepping and final Next selects off', () => {
  expect(advanceCreatorGuide(2)).toBe(3);
  expect(advanceCreatorGuide(3, true)).toBe(2);
  expect(advanceCreatorGuide(7)).toBe(1);
  expect(advanceCreatorGuide(1)).toBe(1);
});

test('guide declared text bounds retain their seven authored parent placements', () => {
  // Independently checked against raw tutorial placement matrices.
  expect(
    CREATOR_GUIDE.frames.flatMap((page) =>
      page.art
        .filter((piece) => piece.kind === 'text')
        .map((piece) => [page.frame, piece.id, piece.boundsMatrix?.tx, piece.boundsMatrix?.ty]),
    ),
  ).toEqual([
    [2, 948, 1760, 3819],
    [3, 950, 2762, 2280],
    [4, 954, 3080, 5479],
    [5, 957, 1435, 3287],
    [6, 961, 1141, 2318],
    [7, 965, 1880, 6010],
    [7, 967, 820, 1810],
  ]);
});
