import { expect, test } from 'bun:test';
import type { TankDesign } from '../src/game/core/types';
import { AVATARS } from '../src/game/data/catalog';
import {
  EDITOR_UID,
  editorRequest,
  fitRequest,
  iconRequest,
  lookUid,
} from '../src/game/render/photoreal/picture-request';
import { fixedGunRadius } from '../src/game/render/photoreal/gun-rest';
import { FILM_R, FILM_X } from '../src/game/render/tank-film-hook';
import { tankBubbles } from '../src/game/render/tank-shapes';

// The pictures of the editor: the pure parts of its canvas and its part icons.

const design = AVATARS.find((t) => t.parts.length > 1) as TankDesign;
const sand = { width: 400, height: 800, pixelRatio: 3, offsetX: 10, offsetY: 120 };

const request = (parts = design.parts, zoom = 2) =>
  editorRequest({
    design: { parts },
    bubbles: tankBubbles({ parts }),
    view: { zoom, centerX: 5, centerY: -5 },
    width: 380,
    height: 300,
    pixelRatio: 3,
    sand,
    time: 0,
  });

test('the edited tank keeps one uid while its layout follows its parts', () => {
  const moved = design.parts.map((p, i) => (i ? p : { ...p, x: p.x + 9 }));
  expect(request().uid).toBe(EDITOR_UID);
  expect(request(moved).uid).toBe(EDITOR_UID);
  expect(request(moved).layout).not.toBe(request().layout);
  expect(request(design.parts, 3).layout).toBe(request().layout);
});

test('no card shares the uid of the editor', () => {
  // `lookUid` gives 1 to 99991.
  expect(EDITOR_UID).toBeGreaterThan(99991);
  expect(lookUid('anything')).toBeLessThanOrEqual(99991);
});

test('the view places the tank, on the sand of the screen', () => {
  const made = request();
  expect(made.scale).toBe(2);
  expect([made.originX, made.originY]).toEqual([190 - 10, 150 + 10]);
  expect(made.background).toBe(sand);
});

test('an icon has the part’s own origin in the middle', () => {
  const one = { key: 'icon', type: 2001, x: 0, y: 0, rotation: 0, scale: 1, radius: 0, twin: '' };
  const made = iconRequest({ ...design, parts: [one] }, 44, 3);
  expect([made.originX, made.originY, made.width]).toEqual([22, 22, 44]);
  expect(made.scale).toBeGreaterThan(0);
  expect(made.scale).toBeLessThanOrEqual(2.2);
  expect(made.thicken).toBe(true);
});

test('an icon whose gun would cross the edge is centred and made smaller, others stay', () => {
  const one = { key: 'icon', type: 2001, x: 0, y: 0, rotation: 0, scale: 1, radius: 0, twin: '' };
  const made = iconRequest({ ...design, parts: [one] }, 44, 3);
  expect(fitRequest(made, () => ({ minX: 0, maxX: 0, minY: 0, maxY: 0 })).scale).toBe(made.scale);
  const long = () => ({ minX: -1, maxX: 6, minY: -1, maxY: 1 });
  const fitted = fitRequest(made, long);
  expect(fitted.scale).toBeLessThan(made.scale);
  // Its barrel ends inside the icon, on the right.
  const { circles } = fitted.circles,
    at = (field: number) => circles[field]!,
    end = fitted.originX + (at(FILM_X) + 6 * fixedGunRadius(2001, 1, at(FILM_R))) * fitted.scale;
  expect(end).toBeLessThanOrEqual(41.001);
});
