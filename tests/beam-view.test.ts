import { expect, test } from 'bun:test';
import {
  BEAM_W,
  DAMAGE_BEAM_COLOR,
  HEAL_BEAM_COLOR,
  SPLASH_LINGER_MS,
  beamColor,
  beamStyle,
  centreOffset,
  halfWidth,
  hslColor,
  lightWaterColor,
  splashColor,
  splashHeld,
  strandOffset,
} from '../src/game/render/beam-view';
import { mixColor } from '../src/game/render/dewdrop-palette';

test('the style switches from dark to mid at light 0.35', () => {
  expect(beamStyle(0).name).toBe('dark');
  expect(beamStyle(0.349).name).toBe('dark');
  expect(beamStyle(0.35).name).toBe('mid');
  expect(beamStyle(1).name).toBe('mid');
  // dark adds, mid draws over
  expect(beamStyle(0).over).toBe(false);
  expect(beamStyle(1).over).toBe(true);
});

test('both styles have 3 strands with the mock hues', () => {
  for (const light of [0, 1]) expect(beamStyle(light).strands).toHaveLength(3);
  expect(beamStyle(0).strands.map((s) => s.hue)).toEqual([190, 262, 44]);
  expect(beamStyle(1).strands.map((s) => s.hue)).toEqual([190, 262, 44]);
});

test('the shell changes are folded into the config', () => {
  const dark = beamStyle(0);
  expect(dark.sa).toBeCloseTo(0.5);
  expect(dark.membrane).toBeCloseTo(0.05);
  expect(dark.halo).toBeCloseTo(0.7 * 1.15);
  expect(dark.wob).toBeCloseTo(0.7 * 1.25);
  expect(beamStyle(1).membrane).toBeCloseTo(0.1);
});

test('half-width stays inside the mock bounds', () => {
  for (let i = 0; i <= 200; i++)
    for (const t of [0, 1.7, 5.3, 12]) {
      const h = halfWidth(i / 200, t, BEAM_W);
      expect(h).toBeGreaterThan(BEAM_W * 0.5 * 0.7 * 0.55);
      expect(h).toBeLessThan(BEAM_W * 0.5 * 1.01);
    }
});

test('the centre wobble is bounded by the width and roughly zero-mean', () => {
  const style = beamStyle(0.5);
  let sum = 0,
    count = 0;
  for (let ti = 0; ti < 200; ti++)
    for (let i = 0; i <= 40; i++) {
      const o = centreOffset(i / 40, ti * 0.37, BEAM_W, style.wob);
      expect(Math.abs(o)).toBeLessThan(BEAM_W);
      sum += o;
      count++;
    }
  expect(Math.abs(sum / count)).toBeLessThan(BEAM_W * 0.05);
  // pinned at the ends it is smaller than in the middle
  expect(Math.abs(centreOffset(0, 1, BEAM_W, 1))).toBeLessThan(BEAM_W * 0.12 * 0.6);
});

test('strands follow the mock helix', () => {
  const style = beamStyle(0);
  const h = 4;
  expect(strandOffset(style, 0, 3, 0, 0, h)).toBeCloseTo(0);
  expect(strandOffset(style, 1, 3, 0, 0, h)).toBeCloseTo(
    Math.sin((1 / 3) * Math.PI * 2) * h * style.amp,
  );
  for (let k = 0; k < 3; k++)
    expect(Math.abs(strandOffset(style, k, 3, 0.37, 2, h))).toBeLessThanOrEqual(h * style.amp);
});

test('heal beams keep their art colour, damage beams are pink', () => {
  expect(beamColor('healBeam')).toBe(HEAL_BEAM_COLOR);
  expect(beamColor('beam')).toBe(DAMAGE_BEAM_COLOR);
  expect(DAMAGE_BEAM_COLOR).toBe(0xff8fb8);
  // the heal colour is the cyan of today's heal-beam art, not pink
  expect((HEAL_BEAM_COLOR & 255) > HEAL_BEAM_COLOR >> 16 && true).toBe(true);
});

test('the splash lingers 160 ms after contact was last seen', () => {
  expect(SPLASH_LINGER_MS).toBe(160);
  expect(splashHeld(1000, 1000)).toBe(true);
  expect(splashHeld(1000, 1150)).toBe(true);
  expect(splashHeld(1000, 1170)).toBe(false);
  expect(splashHeld(-Infinity, 1000)).toBe(false);
});

test('light water darkens the colour by 0.2 and washes the splash', () => {
  expect(lightWaterColor(0xff8fb8)).toBe(mixColor(0xff8fb8, 0, 0.2));
  expect(lightWaterColor(0xff8fb8) >> 16).toBeLessThan(0xff);
  expect(splashColor(0xff8fb8, 0)).toBe(0xff8fb8);
  expect(splashColor(0xff8fb8, 1)).toBe(mixColor(0xff8fb8, 0xcdeef7, 0.62));
});

test('hsl converts like css', () => {
  expect(hslColor(0, 100, 50)).toBe(0xff0000);
  expect(hslColor(120, 100, 50)).toBe(0x00ff00);
  expect(hslColor(240, 100, 50)).toBe(0x0000ff);
  expect(hslColor(0, 0, 100)).toBe(0xffffff);
});
