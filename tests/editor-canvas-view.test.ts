import { describe, expect, test } from 'bun:test';
import { pinchStep, touchMiddle, wheelZoomFactor } from '../src/game/render/editor-canvas-input';
import type { EditorView } from '../src/game/core/editor-view';
import type { TankPart } from '../src/game/core/types';
import { STARTER } from '../src/game/data/catalog';
import {
  artworkReach,
  drawBackdrop,
  drawHitRings,
  drawInvalidOutlines,
  drawMarquee,
  drawSelection,
  hitRingRadius,
} from '../src/game/render/editor-canvas-view';
import { canvasPixelRatio } from '../src/game/render/sharpness';
import { tankShapes, type TankShape } from '../src/game/render/tank-shapes';

describe('canvas pixel ratio', () => {
  const ratioFor = (devicePixelRatio: unknown) => {
    const had = Object.getOwnPropertyDescriptor(globalThis, 'window');
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { devicePixelRatio },
    });
    try {
      return canvasPixelRatio();
    } finally {
      if (had) Object.defineProperty(globalThis, 'window', had);
      else Reflect.deleteProperty(globalThis, 'window');
    }
  };
  test('follows the screen between 1 and 3, and is 1 without a window or a number', () => {
    expect(canvasPixelRatio()).toBe(1);
    expect(ratioFor(2)).toBe(2);
    expect(ratioFor(1.5)).toBe(1.5);
    expect(ratioFor(0.5)).toBe(1);
    expect(ratioFor(5)).toBe(3);
    expect(ratioFor(NaN)).toBe(1);
    expect(ratioFor(undefined)).toBe(1);
  });
});

describe('wheel and pinch', () => {
  test('a wheel pushed away zooms in, one pulled in zooms out, by the same amount', () => {
    expect(wheelZoomFactor(0)).toBe(1);
    expect(wheelZoomFactor(-100)).toBeGreaterThan(1);
    expect(wheelZoomFactor(100)).toBeLessThan(1);
    expect(wheelZoomFactor(-100) * wheelZoomFactor(100)).toBeCloseTo(1, 12);
  });

  test('a line or a page of wheel counts for more than a pixel, and one event is limited', () => {
    expect(wheelZoomFactor(-1, 1)).toBeGreaterThan(wheelZoomFactor(-1, 0));
    expect(wheelZoomFactor(-1, 2)).toBeGreaterThan(wheelZoomFactor(-1, 1));
    expect(wheelZoomFactor(-100000)).toBe(wheelZoomFactor(-240));
    expect(wheelZoomFactor(100000)).toBe(wheelZoomFactor(240));
    expect(wheelZoomFactor(NaN)).toBe(1);
    expect(wheelZoomFactor(Infinity)).toBe(1);
  });

  test('two fingers spreading zoom, and moving together pan', () => {
    const before = [
      { x: 100, y: 100 },
      { x: 200, y: 100 },
    ] as const;
    const spread = pinchStep(before, [
      { x: 50, y: 100 },
      { x: 250, y: 100 },
    ]);
    expect(spread.factor).toBe(2);
    expect(spread.dx).toBe(0);
    expect(spread.dy).toBe(0);
    expect(spread.at).toEqual({ x: 150, y: 100 });
    const moved = pinchStep(before, [
      { x: 110, y: 130 },
      { x: 210, y: 130 },
    ]);
    expect(moved.factor).toBe(1);
    expect([moved.dx, moved.dy]).toEqual([10, 30]);
    expect(touchMiddle(before)).toEqual({ x: 150, y: 100 });
  });

  test('fingers on one spot change nothing', () => {
    const together = [
      { x: 5, y: 5 },
      { x: 5, y: 5 },
    ] as const;
    expect(pinchStep(together, together).factor).toBe(1);
    expect(
      pinchStep(together, [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ]).factor,
    ).toBe(1);
  });
});

const ellipse = (x: number, rx: number) => ({
  x,
  y: 0,
  rx,
  ry: rx,
  rotation: 0,
  fill: [0, 0, 0] as const,
});

describe('artwork reach', () => {
  test('is how far the drawn ellipses stand from the part, in tank units', () => {
    const shape: TankShape = {
      part: 'a',
      // Scaled by 2 and moved to (100, 50): the part's own matrix.
      matrix: [2, 0, 0, 2, 100, 50],
      alpha: 1,
      ellipses: [ellipse(0, 5), ellipse(10, 5)],
    };
    const reach = artworkReach([shape], [{ key: 'a', x: 100, y: 50 }]);
    // The far ellipse: 10 along x is 20 tank units away, and 5 across is 10 more.
    expect(reach.get('a')).toBe(30);
  });

  test('takes the largest over the leaves of a part and counts a stroke', () => {
    const near: TankShape = {
      part: 'a',
      matrix: [1, 0, 0, 1, 0, 0],
      alpha: 1,
      ellipses: [{ ...ellipse(0, 4), stroke: { color: [0, 0, 0], width: 2 } }],
    };
    const far: TankShape = { ...near, ellipses: [ellipse(20, 1)] };
    expect(artworkReach([near], [{ key: 'a', x: 0, y: 0 }]).get('a')).toBe(5);
    expect(artworkReach([near, far], [{ key: 'a', x: 0, y: 0 }]).get('a')).toBe(21);
  });

  test('has nothing for a part it has no shape for, and ignores shapes of unknown parts', () => {
    const shape: TankShape = {
      part: 'gone',
      matrix: [1, 0, 0, 1, 0, 0],
      alpha: 1,
      ellipses: [ellipse(0, 4)],
    };
    const reach = artworkReach([shape], [{ key: 'a', x: 0, y: 0 }]);
    expect(reach.size).toBe(0);
  });

  test('a real tank has a finite reach for every part, at least its centre to its edge', () => {
    const parts = STARTER.parts,
      reach = artworkReach(tankShapes({ parts }), parts);
    expect(reach.size).toBeGreaterThan(0);
    for (const [, value] of reach) {
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThan(0);
    }
  });
});

/** A canvas context that only writes down what it is asked to draw. */
function recorder() {
  const calls: { name: string; args: unknown[] }[] = [];
  const ctx = new Proxy(
    {},
    {
      get:
        (_, name: string) =>
        (...args: unknown[]) =>
          calls.push({ name, args }),
      set: () => true,
    },
  ) as unknown as CanvasRenderingContext2D;
  return { ctx, calls, named: (name: string) => calls.filter((c) => c.name === name) };
}
const view: EditorView = { zoom: 2, centerX: 10, centerY: 0 };
const viewport = { width: 400, height: 300 };

describe('canvas backdrop', () => {
  test('draws a ring for each tier at the zoom and one mirror line for each line of the mode', () => {
    const { ctx, named } = recorder();
    drawBackdrop(ctx, view, viewport, 1, { rings: [35, 55], tier: 1, lines: ['y'] });
    const arcs = named('arc');
    expect(arcs.map((c) => c.args[2])).toEqual([70, 110]);
    // The tank's centre is at 200 - 10 * 2 across and in the middle down.
    expect(arcs[0].args.slice(0, 2)).toEqual([180, 150]);
    expect(named('moveTo').map((c) => c.args)).toEqual([[0, 150]]);
    expect(named('lineTo').map((c) => c.args)).toEqual([[400, 150]]);
  });

  test('four-way has both lines, and no mirror has none', () => {
    const both = recorder();
    drawBackdrop(both.ctx, view, viewport, 1, { rings: [], tier: 1, lines: ['y', 'x'] });
    expect(both.named('moveTo').map((c) => c.args)).toEqual([
      [0, 150],
      [180, 0],
    ]);
    const none = recorder();
    drawBackdrop(none.ctx, view, viewport, 1, { rings: [], tier: 1, lines: [] });
    expect(none.named('moveTo')).toHaveLength(0);
    expect(none.named('fillText')).toHaveLength(0);
  });
});

describe('invalid outlines', () => {
  const part = (key: string, x: number): TankPart => ({
    key,
    type: 1001,
    twin: '',
    x,
    y: 0,
    radius: 5,
    scale: 1,
    rotation: 0,
  });
  test('outlines each part it is given, round its reach and not smaller than the part', () => {
    const { ctx, named } = recorder();
    drawInvalidOutlines(
      ctx,
      view,
      viewport,
      1,
      [part('a', 10), part('b', 20)],
      new Map([['a', 12]]),
    );
    const arcs = named('arc');
    expect(arcs).toHaveLength(2);
    // 'a' reaches 12 tank units: 24 pixels at zoom 2, and 4 more round it.
    expect(arcs[0].args.slice(0, 3)).toEqual([200, 150, 28]);
    // 'b' has no reach of its own: radius times scale.
    expect(arcs[1].args.slice(0, 3)).toEqual([220, 150, 14]);
    drawInvalidOutlines(ctx, view, viewport, 1, [], new Map());
    expect(named('arc')).toHaveLength(2);
  });
});

describe('hit rings', () => {
  const part = (key: string, x: number, over: Partial<TankPart> = {}): TankPart => ({
    key,
    type: 1101,
    twin: '',
    x,
    y: 0,
    radius: 7,
    scale: 1,
    rotation: 0,
    ...over,
  });
  test('a part with a hit size larger than its art gets a ring at its hit circle, others none', () => {
    const { ctx, named } = recorder();
    drawHitRings(ctx, view, viewport, 1, [
      part('plain', 0),
      part('big', 10, { hit: 1.5, radius: 10.5, scale: 2 }),
      part('exact', 20, { hit: 1 }),
    ]);
    const arcs = named('arc');
    // Radius 10.5 x scale 2 = 21 tank units: 42 pixels at zoom 2, round the part's own spot.
    expect(arcs).toHaveLength(1);
    expect(arcs[0].args.slice(0, 3)).toEqual([200, 150, 42]);
    // Its dark edge, then the ring.
    expect(named('stroke')).toHaveLength(2);
    expect(hitRingRadius(part('a', 0))).toBe(0);
    expect(hitRingRadius(part('a', 0, { hit: 2, radius: 14, scale: -0.5 }))).toBe(7);
  });
});

describe('selection and marquee', () => {
  const part = (key: string, x: number): TankPart => ({
    key,
    type: 1001,
    twin: '',
    x,
    y: 0,
    radius: 5,
    scale: 1,
    rotation: 0,
  });
  test('rings each selected part: solid for the leader, dashed for a copy', () => {
    const { ctx, named, calls } = recorder();
    drawSelection(
      ctx,
      view,
      viewport,
      1,
      [part('a', 10), part('b', 20)],
      new Set(['b']),
      new Map([['a', 12]]),
    );
    const arcs = named('arc');
    // 'a' reaches 12 tank units: 24 pixels at zoom 2, and 5 more round it; 'b' falls back to 5 * 2.
    expect(arcs.map((c) => c.args.slice(0, 3))).toEqual([
      [200, 150, 29],
      [220, 150, 15],
    ]);
    const dashes = calls.filter((c) => c.name === 'setLineDash').map((c) => c.args[0]);
    expect(dashes).toEqual([[], [4, 4]]);
  });

  test('draws nothing for an empty selection', () => {
    const { ctx, named } = recorder();
    drawSelection(ctx, view, viewport, 1, [], new Set(), new Map());
    expect(named('arc')).toHaveLength(0);
  });

  test('the marquee is the rectangle between two points, whichever corner it starts at', () => {
    const { ctx, named } = recorder();
    drawMarquee(ctx, 1, { x: 100, y: 80 }, { x: 40, y: 20 });
    expect(named('rect').map((c) => c.args)).toEqual([[40, 20, 60, 60]]);
    expect(named('fillRect').map((c) => c.args)).toEqual([[40, 20, 60, 60]]);
  });
});
