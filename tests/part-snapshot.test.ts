import { expect, test } from 'bun:test';
import { partSnapshot } from '../src/game/assets/part-snapshot';
import { buildDisplayList } from '../src/game/core/art/display-list';
import type { SpriteInfo } from '../src/game/core/art/art-types';
import type { ClipSource } from '../src/game/core/art/art-clip';

const matrix = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
const sprites: Record<number, SpriteInfo> = {
  721: {
    id: 721,
    frameCount: 1,
    placements: [
      { depth: 1, charId: 720, matrix, frame: 1, name: 'bullet_mc' },
      { depth: 2, charId: 22, matrix, frame: 1, ratio: 177, clipDepth: 3 },
    ],
  },
  720: { id: 720, frameCount: 27, placements: [{ depth: 1, charId: 718, matrix, frame: 2 }] },
  22: { id: 22, frameCount: 40, placements: [{ depth: 1, charId: 21, matrix, frame: 1 }] },
  680: { id: 680, frameCount: 40, placements: [] },
  20: { id: 20, frameCount: 100, placements: [] },
};
const source: ClipSource = {
  spriteInfo: (id) => sprites[id],
  displayList: (id, frame) => (sprites[id] ? buildDisplayList(sprites[id], frame) : []),
};

test('fresh posters honor independent stopped descendants and retain placement metadata', () => {
  const pose = partSnapshot({ id: 3008, symbol: 721 }, source);
  expect(pose.frame).toBe(1);
  expect(pose.children.get(1)!.clip.frame).toBe(1);
  expect(pose.children.get(1)!.clip.placements).toEqual([]);
  expect(source.displayList(720, 2)).toHaveLength(1);
  expect(pose.children.get(2)!.placement).toMatchObject({ ratio: 177, clipDepth: 3 });
  const other = partSnapshot({ id: 3008, symbol: 721 }, source);
  expect(other.children.get(2)!.clip.frame).toBe(pose.children.get(2)!.clip.frame);
  expect(other).not.toBe(pose);
});

test('body class snapshots select root frame2 before its random first-frame action', () => {
  const pose = partSnapshot({ id: 1001, symbol: 680 }, source, 'class');
  expect(pose.frame).toBe(2);
  pose.advance(20);
  expect(pose.frame).toBe(2);
  expect(() => partSnapshot({ id: 2001, symbol: 680 }, source, 'class')).toThrow('body');
});

test('poster Y branches stay separate from the stopped class measurement pose', () => {
  expect(partSnapshot({ id: 1501, symbol: 20 }, source, 'poster', 0).frame).toBe(1);
  expect(partSnapshot({ id: 1501, symbol: 20 }, source, 'poster', 1).frame).toBe(51);
  expect(partSnapshot({ id: 1501, symbol: 20 }, source, 'class', 1).frame).toBe(2);
});
