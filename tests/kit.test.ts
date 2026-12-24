import { describe, expect, test } from 'bun:test';
import { KIT_LOOKS, type KitTone } from '../src/game/render/kit/looks';
import { kick, restingMotion, stepMotion } from '../src/game/render/kit/motion';
import { KIT_MARGIN, layOut, pictureSize } from '../src/game/render/kit/painter';

describe('the colours of the kit', () => {
  test('clear parts cover less of the game than smoked ones; coloured parts are the same', () => {
    const { smoked, clear } = KIT_LOOKS;
    for (const tone of ['water', 'panel', 'window', 'tube', 'well'] as KitTone[])
      for (const place of ['inner', 'outer'] as const)
        expect(clear[tone][place][3], `${tone} ${place}`).toBeLessThan(smoked[tone][place][3]);
    expect(clear.sun).toEqual(smoked.sun);
    expect(clear.danger).toEqual(smoked.danger);
  });

  test('no part has the edge of a tank: every edge is pale, never blue or red', () => {
    for (const looks of Object.values(KIT_LOOKS))
      for (const { edge } of Object.values(looks))
        expect(Math.max(...edge) - Math.min(...edge)).toBeLessThan(0.2);
  });
});

describe('the movement of a part', () => {
  const settle = (at: number, frame = 1 / 60) => {
    const motion = restingMotion({ at: 0, half: 0 });
    let frames = 0,
      most = 0;
    kick(motion, 'over');
    while (stepMotion(motion, 'none', { at, half: 20 }, frame) && frames++ < 1000)
      most = Math.max(most, Math.abs(motion.sway));
    return { motion, frames, most };
  };

  test('a touched part wobbles, then lies still exactly at its goal', () => {
    const { motion, frames, most } = settle(1);
    expect(most).toBeGreaterThan(0.1);
    expect(frames).toBeGreaterThan(10);
    expect(frames).toBeLessThan(120);
    expect(motion).toEqual(restingMotion({ at: 1, half: 20 }));
  });

  test('a slow frame never makes it fly off', () => {
    const { motion, frames } = settle(1, 0.5);
    expect(frames).toBeLessThan(200);
    expect(motion.at).toBe(1);
  });

  test('a part at rest asks for no frame', () => {
    const goal = { at: 0.5, half: 10 };
    expect(stepMotion(restingMotion(goal), 'none', goal, 1 / 60)).toBe(false);
  });
});

describe('the sheet', () => {
  test('a picture is as sharp as the screen, with room round the part', () => {
    expect(pictureSize({ width: 100, height: 20, scale: 2 }, 2)).toEqual({
      width: (200 + 2 * KIT_MARGIN) * 2,
      height: (40 + 2 * KIT_MARGIN) * 2,
    });
  });

  test('pictures never overlap and all lie on the sheet', () => {
    const sizes = Array.from({ length: 40 }, (_, i) => ({
      width: 80 + ((i * 137) % 700),
      height: 40 + ((i * 53) % 300),
    }));
    const { spots, width, height } = layOut(sizes);
    for (const [i, a] of spots.entries()) {
      expect(a.x + a.width).toBeLessThanOrEqual(width);
      expect(a.y + a.height).toBeLessThanOrEqual(height);
      for (const b of spots.slice(i + 1))
        expect(
          a.x + a.width <= b.x ||
            b.x + b.width <= a.x ||
            a.y + a.height <= b.y ||
            b.y + b.height <= a.y,
        ).toBe(true);
    }
  });
});
