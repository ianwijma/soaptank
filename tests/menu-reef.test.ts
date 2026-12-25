import { expect, test } from 'bun:test';
import sharp from 'sharp';
import {
  LOADING_REEF_UPRIGHT,
  LOADING_REEF_WIDE,
  LOADING_LOOK,
} from '../src/components/loading-pictures';
import {
  MENU_REEF_BLEED,
  MENU_REEF_SHAPES,
  menuReefPlace,
  menuReefSway,
  reefTooSlow,
  softwareGraphics,
  TIMED_FRAMES,
} from '../src/game/render/menu-reef';

// The live reef behind the menus lies exactly where the loading screen's still picture lies.

const windows = [
  [390, 844],
  [360, 640],
  [844, 390],
  [1280, 800],
  [2560, 1080],
  [800, 800],
] as const;

test('the window shows the part of the reef that the picture shows, cover-fitted and centred', () => {
  for (const [width, height] of windows) {
    const place = menuReefPlace(width, height),
      shape = MENU_REEF_SHAPES[width >= height ? 1 : 0]!,
      // Where `object-fit: cover` puts the picture's corner, in a box that sticks out on every side.
      box = { width: width + 2 * MENU_REEF_BLEED, height: height + 2 * MENU_REEF_BLEED },
      scale = Math.max(box.width / shape.stage.width, box.height / shape.stage.height),
      left = -MENU_REEF_BLEED + (box.width - shape.stage.width * scale) / 2,
      top = -MENU_REEF_BLEED + (box.height - shape.stage.height * scale) / 2;
    expect(place.scale).toBeCloseTo(scale, 9);
    expect(place.width * scale).toBeCloseTo(width, 6);
    expect(place.height * scale).toBeCloseTo(height, 6);
    for (const [live, still] of [
      [place.origin, shape.origin],
      [place.arena, shape.arena],
    ] as const) {
      expect(live.x * scale).toBeCloseTo(left + still.x * scale, 6);
      expect(live.y * scale).toBeCloseTo(top + still.y * scale, 6);
    }
    expect(place.arena.radius).toBe(shape.arena.radius);
  }
});

test('the still pictures have the shapes of the table', async () => {
  for (const [address, shape] of [
    [LOADING_REEF_UPRIGHT, MENU_REEF_SHAPES[0]!],
    [LOADING_REEF_WIDE, MENU_REEF_SHAPES[1]!],
  ] as const) {
    const { width, height } = await sharp(`public${address}`).metadata();
    expect(width! / height!).toBeCloseTo(shape.stage.width / shape.stage.height, 2);
  }
  // The blur of the picture stays inside what it sticks out.
  expect(LOADING_LOOK.blur * 3).toBeLessThan(MENU_REEF_BLEED);
});

test('a device is too slow by its middle frame, not by a hitch or a pause', () => {
  const frames = (ms: number, count = TIMED_FRAMES) => Array<number>(count).fill(ms);
  expect(reefTooSlow(frames(80, TIMED_FRAMES - 1))).toBeNull();
  expect(reefTooSlow(frames(17))).toBe(false);
  expect(reefTooSlow([900, 1500, ...frames(17, TIMED_FRAMES - 2)])).toBe(false);
  expect(reefTooSlow(frames(90))).toBe(true);
  // Slower than a second a frame counts too.
  expect(reefTooSlow(frames(1400))).toBe(true);
  // Five in a row that crawl are enough; four, or five with a good one between, are not.
  expect(reefTooSlow([17, ...frames(200, 5)])).toBe(true);
  expect(reefTooSlow([17, ...frames(200, 4)])).toBeNull();
  expect(reefTooSlow([200, 200, 17, 200, 200, 200])).toBeNull();
});

test('graphics worked out by the processor are known by their name', () => {
  for (const name of [
    'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
    'llvmpipe (LLVM 17.0.6, 256 bits)',
    'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'Apple Software Renderer',
  ])
    expect(softwareGraphics(name)).toBe(true);
  for (const name of [
    '',
    'Apple GPU',
    'Adreno (TM) 740',
    'Mali-G78',
    'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)',
  ])
    expect(softwareGraphics(name)).toBe(false);
});

test('the camera starts on the picture and never strays far', () => {
  expect(menuReefSway(0, { x: 1, y: -1 })).toEqual({ x: 0, y: -0 });
  let last = menuReefSway(0, { x: 1, y: 1 });
  for (let t = 0; t < 120; t += 1 / 60) {
    const now = menuReefSway(t, { x: 1, y: 1 });
    expect(Math.abs(now.x)).toBeLessThanOrEqual(20);
    expect(Math.abs(now.y)).toBeLessThanOrEqual(20);
    // Slow: under half a pixel a frame.
    expect(Math.hypot(now.x - last.x, now.y - last.y)).toBeLessThan(0.5);
    last = now;
  }
});
