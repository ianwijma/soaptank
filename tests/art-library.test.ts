import { expect, test } from 'bun:test';
import { ArtLibrary, catalogArt } from '../src/game/core/art/art-library';
import { leafContact, partLeafContact } from '../src/game/core/art/leaf-contact';
import { PARTS } from '../src/game/data/catalog';
import attachmentGeometry from '../src/game/data/attachment-geometry.json';
import partLeaves from '../src/game/data/part-leaves.json';
import partTimelines from '../src/game/data/part-timelines.json';

// The numeric shapes answer every hit and size question. These tests pin the data facts that
// make the old raster fallbacks (an alpha pixel test, a poster size) unreachable.

const leafIds = Object.keys(partLeaves).map(Number);
const timelineShapes = partTimelines.shapes.map((shape) => shape.id);
const attachmentShapes = attachmentGeometry.shapes.map((shape) => shape.id);

test('every catalog part has a timeline symbol, so no part is sized or hit from a poster', () => {
  expect(PARTS).toHaveLength(100);
  expect(
    PARTS.filter((part) => !catalogArt.hasPartTimeline(part.id)).map((part) => part.id),
  ).toEqual([]);
});

test('every leaf shape has numeric leaf contact, is the muzzle helper 23, or is an attachment shape', () => {
  const unanswered = [...timelineShapes, ...attachmentShapes].filter(
    (id) => !leafIds.includes(id) && id !== 23 && !attachmentShapes.includes(id),
  );
  expect(unanswered).toEqual([]);
  // The authored leaves belong to the part timelines, never to the attachment geometry.
  expect(leafIds.filter((id) => !timelineShapes.includes(id))).toEqual([]);
  expect(
    attachmentShapes.filter((id) => leafIds.includes(id) || timelineShapes.includes(id)),
  ).toEqual([]);
});

test('leaf contact answers for authored leaves and the muzzle helper, and for nothing else', () => {
  for (const id of timelineShapes) {
    const answered = id === 23 || leafIds.includes(id);
    expect(leafContact(id, 0, 0) !== undefined).toBe(answered);
  }
  for (const id of attachmentShapes) expect(leafContact(id, 0, 0)).toBeUndefined();
  expect(partLeafContact(23, 0, 0)).toBeUndefined();
  expect(leafContact(23, 1.4, 0)).toBe(true);
  expect(leafContact(23, 1.5, 0)).toBe(false);
});

test('the catalog library carries every timeline and attachment sprite and shape', () => {
  for (const sprite of [...partTimelines.sprites, ...attachmentGeometry.sprites])
    expect(catalogArt.spriteInfo(sprite.id)?.frameCount).toBe(sprite.frameCount);
  for (const id of [...timelineShapes, ...attachmentShapes])
    expect(catalogArt.shapeBounds(id)).toBeDefined();
  expect(new ArtLibrary().spriteInfo(PARTS[0].symbol)).toBeUndefined();
});
