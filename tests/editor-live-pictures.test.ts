import { afterEach, beforeEach, expect, test } from 'bun:test';
import { EditorTankPicture, type TankFrame } from '../src/components/editor/editor-tank-picture';
import { MinimapTankPicture } from '../src/components/editor/minimap-tank-picture';
import type { LivePictures } from '../src/components/photoreal-pictures';
import { AVATARS } from '../src/game/data/catalog';
import { tankBubbles } from '../src/game/render/tank-shapes';

// The editor's two live pictures hold the guns of their last paint in the maker. They must let them
// go when they show no tank: such a hold is outside the maker's budget for spare guns.

const tank = AVATARS.find((design) => design.parts.some((part) => part.type >= 2000))!;

const page = globalThis as { document?: unknown; requestAnimationFrame?: unknown };
const before = { document: page.document, requestAnimationFrame: page.requestAnimationFrame };
beforeEach(() => {
  page.document = { createElement: () => ({ width: 0, height: 0 }) };
  page.requestAnimationFrame = () => 1;
});
afterEach(() => {
  page.document = before.document;
  page.requestAnimationFrame = before.requestAnimationFrame;
});

/** A live picture that notes whether it holds guns. */
function fakeLive() {
  const state = { holds: false, paints: 0 };
  const live: LivePictures = {
    paint: () => {
      state.holds = true;
      state.paints++;
      return 'ready';
    },
    sand: () => 'ready',
    subscribe: () => () => {},
    clear: () => void (state.holds = false),
    spent: () => false,
    gaveUp: () => false,
    release: () => void (state.holds = false),
  };
  return { live, state };
}

test("the canvas's tank lets its guns go when the last part is deleted", () => {
  const { live, state } = fakeLive();
  const picture = new EditorTankPicture(() => {}, live);
  const context = {
    save() {},
    restore() {},
    setTransform() {},
    drawImage() {},
  } as unknown as CanvasRenderingContext2D;
  const frame: TankFrame = {
    parts: tank.parts,
    bubbles: tankBubbles(tank),
    view: { zoom: 1, centerX: 0, centerY: 0 },
    viewport: { width: 100, height: 100 },
    dpr: 1,
    moving: false,
    time: 0,
    sand: { width: 100, height: 100, offsetX: 0, offsetY: 0 },
  };
  picture.draw(context, frame);
  expect(state).toEqual({ holds: true, paints: 1 });
  picture.draw(context, { ...frame, parts: [], bubbles: [] });
  expect(state).toEqual({ holds: false, paints: 1 });
});

test("the map's tank lets its guns go when the tank is empty or the map is hidden", () => {
  const { live, state } = fakeLive();
  const map = new MinimapTankPicture(live),
    world = { xMin: -50, yMin: -50, xMax: 50, yMax: 50 },
    size = { width: 132, height: 112 };
  map.paint(tank.parts, world, size, 1, true);
  expect(state.holds).toBe(true);
  expect(map.picture).not.toBeNull();
  // Hidden: no paint, no guns; the picture stays for when the map shows again.
  map.paint(tank.parts, world, size, 1, false);
  expect(state).toEqual({ holds: false, paints: 1 });
  expect(map.picture).not.toBeNull();
  map.paint(tank.parts, world, size, 1, true);
  expect(state).toEqual({ holds: true, paints: 2 });
  map.paint([], world, size, 1, true);
  expect(state).toEqual({ holds: false, paints: 2 });
  expect(map.picture).toBeNull();
});
