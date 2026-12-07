import { describe, expect, test } from 'bun:test';
import { STARTER } from '../src/game/data/catalog';
import { partAtPoint, partHitsPoint } from '../src/game/render/editor-canvas-hit';
import { tankShapes, type Ellipse, type TankShape } from '../src/game/render/tank-shapes';

const ellipse = (over: Partial<Ellipse> = {}): Ellipse => ({
  x: 0,
  y: 0,
  rx: 10,
  ry: 10,
  rotation: 0,
  fill: [0, 0, 0],
  ...over,
});
const shape = (part: string, matrix: TankShape['matrix'], ellipses: Ellipse[]): TankShape => ({
  part,
  matrix,
  alpha: 1,
  ellipses,
});

describe('which part lies under a point', () => {
  test('a point inside an ellipse hits its part, one outside does not', () => {
    const shapes = [shape('a', [1, 0, 0, 1, 100, 50], [ellipse()])];
    expect(partAtPoint(shapes, { x: 100, y: 50 })).toBe('a');
    expect(partAtPoint(shapes, { x: 109, y: 50 })).toBe('a');
    expect(partAtPoint(shapes, { x: 111, y: 50 })).toBeUndefined();
    expect(partAtPoint(shapes, { x: 100, y: 61 })).toBeUndefined();
  });

  test('the part drawn last is the one on top', () => {
    const shapes = [
      shape('back', [1, 0, 0, 1, 0, 0], [ellipse({ rx: 20, ry: 20 })]),
      shape('front', [1, 0, 0, 1, 5, 0], [ellipse()]),
    ];
    expect(partAtPoint(shapes, { x: 5, y: 0 })).toBe('front');
    // Only the back part reaches this far.
    expect(partAtPoint(shapes, { x: -15, y: 0 })).toBe('back');
  });

  test("follows the leaf's matrix: a turned, scaled leaf and a turned ellipse", () => {
    // Scaled by 2 and turned a quarter: the ellipse is 10 wide and 2 tall in the leaf, so it is
    // 20 tall and 4 wide on the tank.
    const shapes = [shape('a', [0, 2, -2, 0, 0, 0], [ellipse({ rx: 10, ry: 2 })])];
    expect(partAtPoint(shapes, { x: 0, y: 18 })).toBe('a');
    expect(partAtPoint(shapes, { x: 0, y: 22 })).toBeUndefined();
    expect(partAtPoint(shapes, { x: 3, y: 0 })).toBe('a');
    expect(partAtPoint(shapes, { x: 5, y: 0 })).toBeUndefined();
    // The ellipse's own turn: a long one turned a quarter lies along y.
    const turned = [
      shape('b', [1, 0, 0, 1, 0, 0], [ellipse({ rx: 10, ry: 2, rotation: Math.PI / 2 })]),
    ];
    expect(partAtPoint(turned, { x: 0, y: 9 })).toBe('b');
    expect(partAtPoint(turned, { x: 9, y: 0 })).toBeUndefined();
  });

  test('a stroke counts half outside, and slop widens every ellipse in tank units', () => {
    const stroked = [
      shape('a', [1, 0, 0, 1, 0, 0], [ellipse({ stroke: { color: [0, 0, 0], width: 4 } })]),
    ];
    expect(partAtPoint(stroked, { x: 11.5, y: 0 })).toBe('a');
    expect(partAtPoint(stroked, { x: 12.5, y: 0 })).toBeUndefined();
    const plain = [shape('a', [2, 0, 0, 2, 0, 0], [ellipse()])];
    expect(partAtPoint(plain, { x: 22, y: 0 })).toBeUndefined();
    expect(partAtPoint(plain, { x: 22, y: 0 }, 3)).toBe('a');
  });

  test('the art under the point wins over a part that is only within the slop', () => {
    // 'low' covers x -20 to 20; 'high' is drawn later and covers x 19 to 29.
    const shapes = [
      shape('low', [1, 0, 0, 1, 0, 0], [ellipse({ rx: 20, ry: 20 })]),
      shape('high', [1, 0, 0, 1, 24, 0], [ellipse({ rx: 5, ry: 5 })]),
    ];
    // At x 18 only 'low' has art; 'high' is 1 away from its edge, within the slop.
    expect(partAtPoint(shapes, { x: 18, y: 0 })).toBe('low');
    expect(partAtPoint(shapes, { x: 18, y: 0 }, 2)).toBe('low');
    // Where no art is, the slop finds the part (the later drawn one when both are near).
    expect(partAtPoint(shapes, { x: 30.5, y: 0 }, 2)).toBe('high');
    expect(partAtPoint(shapes, { x: 30.5, y: 0 })).toBeUndefined();
  });

  test('a leaf that cannot be inverted or an ellipse without size is never hit', () => {
    expect(
      partAtPoint([shape('a', [0, 0, 0, 0, 0, 0], [ellipse()])], { x: 0, y: 0 }),
    ).toBeUndefined();
    expect(
      partAtPoint([shape('a', [1, 0, 0, 1, 0, 0], [ellipse({ rx: 0 })])], { x: 0, y: 0 }),
    ).toBeUndefined();
  });

  test('partHitsPoint asks about one part, whatever lies over it', () => {
    const shapes = [
      shape('back', [1, 0, 0, 1, 0, 0], [ellipse()]),
      shape('front', [1, 0, 0, 1, 0, 0], [ellipse()]),
    ];
    expect(partAtPoint(shapes, { x: 0, y: 0 })).toBe('front');
    expect(partHitsPoint(shapes, 'back', { x: 0, y: 0 })).toBe(true);
    expect(partHitsPoint(shapes, 'back', { x: 50, y: 0 })).toBe(false);
    expect(partHitsPoint(shapes, 'nope', { x: 0, y: 0 })).toBe(false);
  });

  test('every part of the starter tank is hit at its own centre, by itself or by a part over it', () => {
    const shapes = tankShapes({ parts: STARTER.parts });
    const keys = new Set(STARTER.parts.map((p) => p.key));
    for (const part of STARTER.parts) {
      const hit = partAtPoint(shapes, { x: part.x, y: part.y });
      expect(hit === undefined || keys.has(hit)).toBe(true);
      expect(partHitsPoint(shapes, part.key, { x: part.x, y: part.y })).toBe(true);
    }
  });
});
