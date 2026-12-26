import { expect, test } from 'bun:test';
import { FoamTitle } from '../src/game/render/foam-title';
import {
  DROPLET_SECONDS,
  homeObstacles,
  LooseBubbles,
  RING_SECONDS,
  type LooseBubble,
} from '../src/game/render/loose-bubbles';
import { homeLayout, homeSeats } from '../src/game/render/menu-foam';

// What there is to play with on home (decision 293): loose bubbles, droplets and the name in suds.

/** The same numbers every time. */
function seeded(seed = 7) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}
function home(width: number, height: number) {
  const place = homeLayout(width, height),
    bubbles = new LooseBubbles(seeded());
  bubbles.layout(width, height, homeObstacles(width, height, place, homeSeats(true)));
  return { place, bubbles };
}
const run = (bubbles: LooseBubbles, seconds: number, calm = false) => {
  let moved = false;
  for (let t = 0; t < seconds; t += 1 / 60) moved = bubbles.step(1 / 60, t, null, calm);
  return moved;
};

test('loose bubbles start clear of the name and the menu, and drift round them', () => {
  for (const [width, height, wanted] of [
    [1280, 800, 13],
    [390, 844, 7],
  ] as const) {
    const { bubbles } = home(width, height);
    expect(bubbles.loose.length).toBeGreaterThan(wanted / 2);
    expect(bubbles.loose.length).toBeLessThanOrEqual(wanted);
    const inside = (slack: number) =>
      bubbles.loose.filter(({ x, y, r }) =>
        bubbles.obstacles.some((one) => {
          const nx = Math.min(one.x + one.halfWidth, Math.max(one.x - one.halfWidth, x)),
            ny = Math.min(one.y + one.halfHeight, Math.max(one.y - one.halfHeight, y));
          return Math.hypot(x - nx, y - ny) < r + one.pad - slack;
        }),
      );
    expect(inside(0)).toEqual([]);
    run(bubbles, 60);
    expect(inside(10)).toEqual([]);
    expect(bubbles.loose.length).toBeGreaterThan(wanted / 2);
  }
});

test('a burst gives droplets and a ring, which go; another bubble is blown after a while', () => {
  const { bubbles } = home(1280, 800);
  run(bubbles, 20);
  const one = bubbles.loose[0]!,
    count = bubbles.loose.length;
  expect(bubbles.at(one.x + one.r, one.y)).toBe(one);
  bubbles.take(one);
  bubbles.burst(one);
  expect(bubbles.loose).not.toContain(one);
  expect(bubbles.rings).toHaveLength(1);
  expect(bubbles.droplets.length).toBeGreaterThanOrEqual(5);
  run(bubbles, RING_SECONDS + 0.05);
  expect(bubbles.rings).toHaveLength(0);
  run(bubbles, DROPLET_SECONDS);
  expect(bubbles.droplets).toHaveLength(0);
  run(bubbles, 20);
  expect(bubbles.loose.length).toBeGreaterThanOrEqual(count);
});

test('calm, nothing moves but what is blown anew; never too many droplets', () => {
  const { bubbles } = home(1280, 800);
  run(bubbles, 60, true);
  const before = JSON.stringify(bubbles.loose);
  if (bubbles.loose.length === 13) {
    expect(run(bubbles, 1, true)).toBe(false);
    expect(JSON.stringify(bubbles.loose)).toBe(before);
  }
  // What is still small, or in the way of something new, does not stay so.
  const [small, covered] = bubbles.loose as [LooseBubble, LooseBubble];
  small.r = 1;
  bubbles.layout(1280, 800, [
    ...bubbles.obstacles,
    { x: covered.x, y: covered.y, halfWidth: 0, halfHeight: 0, pad: 1 },
  ]);
  expect(bubbles.step(1 / 60, 0, null, true)).toBe(true);
  expect(small.r).toBe(small.full);
  expect(bubbles.loose).not.toContain(covered);
  for (let i = 0; i < 50; i++) bubbles.burst({ x: 100, y: 100, r: 50 });
  expect(bubbles.droplets.length).toBeLessThanOrEqual(160);
});

test('the name is blown once, bursts a few bubbles at a time and is whole again', () => {
  const place = homeLayout(1280, 800),
    title = new FoamTitle(false),
    one = title.bubbles[0]!,
    k = place.title.width / 900,
    x = place.x + (one.x - 450) * k,
    y = place.title.y + (one.y - 115) * k;
  expect(title.has(x, y, place)).toBe(false);
  for (let t = 0; t < 2; t += 0.05) title.step(0.05);
  expect(title.step(0.05)).toBe(false);
  expect(title.has(x, y, place)).toBe(true);
  expect(title.has(place.x, place.y, place)).toBe(false);
  const burst = title.popAt(x, y, place, () => 0.5);
  expect(burst.length).toBeGreaterThan(1);
  expect(burst.length).toBeLessThan(30);
  expect(title.has(x, y, place)).toBe(false);
  expect(title.popAt(x, y, place)).toEqual([]);
  // It looks different at once, and then only when it grows back.
  expect(title.step(0.05)).toBe(true);
  expect(title.step(0.05)).toBe(false);
  // Whatever can be pressed while it grows bursts.
  for (let t = 0; t < 4; t += 0.02) {
    title.step(0.02);
    if (title.bubbles[0]!.gone > 0 && title.has(x, y, place)) {
      expect(title.popAt(x, y, place, () => 0.5).length).toBeGreaterThan(0);
      break;
    }
  }
  for (let t = 0; t < 4; t += 0.05) title.step(0.05);
  expect(title.has(x, y, place)).toBe(true);
  // Where less movement is asked for it is there at once.
  expect(new FoamTitle(true).has(x, y, place)).toBe(true);
});
