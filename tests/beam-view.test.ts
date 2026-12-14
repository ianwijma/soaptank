import { expect, test } from 'bun:test';
import {
  BEAM_W,
  DAMAGE_BEAM_COLOR,
  HEAL_BEAM_COLOR,
  CONTACT_HOLD_MS,
  beamColor,
  beamStyle,
  centreOffset,
  contactHeld,
  contactMatch,
  dropsShown,
  halfWidth,
  hslColor,
  lightWaterColor,
  motionTime,
  ringColor,
  ringRadius,
  splashColor,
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

test('dark water has 3 strands, mid water the mock 4, with the mock hues', () => {
  expect(beamStyle(0).strands.map((s) => s.hue)).toEqual([190, 262, 44]);
  expect(beamStyle(1).strands.map((s) => s.hue)).toEqual([190, 262, 44, 322]);
  expect(beamStyle(1).strands.every((s) => s.l === 62)).toBe(true);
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

test('heal beams are green, damage beams are pink', () => {
  expect(beamColor('healBeam')).toBe(HEAL_BEAM_COLOR);
  expect(beamColor('beam')).toBe(DAMAGE_BEAM_COLOR);
  expect(DAMAGE_BEAM_COLOR).toBe(0xff8fb8);
  expect(HEAL_BEAM_COLOR).toBe(0x7dffad);
  const [r, g, b] = [HEAL_BEAM_COLOR >> 16, (HEAL_BEAM_COLOR >> 8) & 255, HEAL_BEAM_COLOR & 255];
  expect(g).toBeGreaterThan(r);
  expect(g).toBeGreaterThan(b);
  expect(DAMAGE_BEAM_COLOR >> 16).toBeGreaterThan((DAMAGE_BEAM_COLOR >> 8) & 255);
});

const record = (x: number, y: number, angle: number, field = '0,0') => ({ x, y, angle, field });

test('a contact record matches the beam of its field, angle and end point', () => {
  // beam ends at (100, 50) pointing at 30 degrees
  expect(contactMatch(record(100, 50, 30), '0,0', 100, 50, 30)).toBe(true);
  expect(contactMatch(record(105, 54, 30), '0,0', 100, 50, 30)).toBe(true);
  // another field, another heading, or far from the end: not this beam
  expect(contactMatch(record(100, 50, 30, '1,0'), '0,0', 100, 50, 30)).toBe(false);
  expect(contactMatch(record(100, 50, 90), '0,0', 100, 50, 30)).toBe(false);
  expect(contactMatch(record(60, 50, 30), '0,0', 100, 50, 30)).toBe(false);
  // headings compare around the turn
  expect(contactMatch(record(0, 0, 359.995), '0,0', 0, 0, -0.005)).toBe(true);
});

test('contact holds for 60 ms of render time after the last match', () => {
  expect(CONTACT_HOLD_MS).toBe(60);
  expect(contactHeld(1000, 1000)).toBe(true);
  expect(contactHeld(1000, 1060)).toBe(true);
  expect(contactHeld(1000, 1061)).toBe(false);
  // never matched (a beam that ends at a wall): no splash
  expect(contactHeld(-Infinity, 1000)).toBe(false);
});

test('light water darkens the colour by 0.2 and washes the splash', () => {
  expect(lightWaterColor(0xff8fb8)).toBe(mixColor(0xff8fb8, 0, 0.2));
  expect(lightWaterColor(0xff8fb8) >> 16).toBeLessThan(0xff);
  expect(splashColor(0xff8fb8, 0)).toBe(0xff8fb8);
  expect(splashColor(0xff8fb8, 1)).toBe(mixColor(0xff8fb8, 0xcdeef7, 0.62));
});

test('splash rings are pale aqua with a hint of the beam colour in every light', () => {
  for (const color of [DAMAGE_BEAM_COLOR, HEAL_BEAM_COLOR]) {
    expect(ringColor(color)).toBe(mixColor(color, 0xeefbff, 0.75));
    expect(ringColor(color)).not.toBe(color);
  }
});

test('the beam is wider than the 11 px of mock scale', () => {
  expect(BEAM_W).toBeGreaterThan(11);
});

test('reduced motion: no wobble, rings only fade, no droplets', () => {
  // geometry time freezes at 0
  expect(motionTime(5000, false)).toBeCloseTo(5);
  expect(motionTime(5000, true)).toBe(0);
  // a ring grows from 0.25 R to 0.9 R, or sits still
  expect(ringRadius(0, false)).toBeCloseTo(0.25);
  expect(ringRadius(1, false)).toBeCloseTo(0.9);
  expect(ringRadius(0, true)).toBe(ringRadius(0.9, true));
  expect(dropsShown(false)).toBe(true);
  expect(dropsShown(true)).toBe(false);
  // with t frozen the centre line does not move between frames
  const style = beamStyle(0.5);
  expect(centreOffset(0.4, motionTime(1000, true), BEAM_W, style.wob)).toBe(
    centreOffset(0.4, motionTime(9000, true), BEAM_W, style.wob),
  );
});

test('hsl converts like css', () => {
  expect(hslColor(0, 100, 50)).toBe(0xff0000);
  expect(hslColor(120, 100, 50)).toBe(0x00ff00);
  expect(hslColor(240, 100, 50)).toBe(0x0000ff);
  expect(hslColor(0, 0, 100)).toBe(0xffffff);
});
