/**
 * The new look's Pixi HUD: glass capsules (mock `glassCapsule` and `hud` in
 * design/style-lab/styles/_film-kit.js) and the light-aware ink. Render only. The classic look
 * never builds a skin, so its HUD is drawn exactly as before.
 * Plan: docs/art-direction-plan.md sections 4 and 7, step 11. Decisions 143, 147, 148, 153.
 */
import { FillGradient, type Graphics } from 'pixi.js';
import type { Look } from '../core/types';
import type { World } from '../simulation/world';
import { PANEL_RGB, dewdropPalette, type ColorAlpha } from './dewdrop-palette';
import { fieldLight } from './world-light-source';

export type HudSkin = {
  /** The water behind is light: ink on the bare water is dark. */
  uiLight: boolean;
  /** Dark glass body of the bars, weapons and map plates. */
  plate: ColorAlpha;
  /** The map's glass (mock `mapFill`): deep navy, the same for the compact and the large map. */
  mapPlate: ColorAlpha;
  /** Hairline round a plate. */
  plateStroke: ColorAlpha;
  hairWidth: number;
  /** Edge glow colour of the capsule. */
  edge: number;
  /** Text and bars on a plate (the plates are dark at every light, as in the mock). */
  ink: number;
  /** Corner brackets and map marks (mock `tick`). */
  mark: number;
  /** The growth bar's colour in the classic look; the new look uses the rainbow. */
  growth: number;
  /** Ink on the bare water (the tactical HUD has no plate). */
  waterInk: number;
};

const MAP_RGB = 0x061020;
const EDGE_RGB = 0xc8e6ff;
const STROKE_RGB = 0xa0c8f0;
const PLATE_INK = 0xe8f2fc;
const MARK_RGB = 0xbedcfa;

/** Stroke width of a plate hairline in stage pixels: the mock's 1.2 to 1.6, scaled to the stage. */
const HAIR_DARK = 0.6;
const HAIR_LIGHT = 0.8;

/** The skin for one world light (1 = lightest, 0 = darkest). */
export function hudSkin(light: number): HudSkin {
  const palette = dewdropPalette(light);
  const t = Math.max(0, Math.min(1, light));
  return {
    uiLight: palette.uiLight,
    plate: { color: PANEL_RGB, alpha: palette.ui.plate },
    mapPlate: { color: MAP_RGB, alpha: 0.78 },
    plateStroke: { color: STROKE_RGB, alpha: 0.4 },
    hairWidth: HAIR_DARK + (HAIR_LIGHT - HAIR_DARK) * t,
    edge: EDGE_RGB,
    ink: PLATE_INK,
    mark: MARK_RGB,
    growth: 0xffe680,
    waterInk: palette.ui.text,
  };
}

/** The light is quantised to this many steps for the cache: finer than the eye sees. */
const LIGHT_STEPS = 64;
const skins = new Map<number, HudSkin>();

/** The same skin object for the same quantised light, so a view can tell when it changed. */
export function cachedHudSkin(light: number): HudSkin {
  const step = Math.round(Math.max(0, Math.min(1, light)) * LIGHT_STEPS);
  let skin = skins.get(step);
  if (!skin) {
    skin = hudSkin(step / LIGHT_STEPS);
    skins.set(step, skin);
  }
  return skin;
}

/** What the renderer gives the HUD views: a skin in the new look, nothing in the classic one. */
export function hudSkinFor(look: Look, world: World): HudSkin | null {
  return look === 'new' ? cachedHudSkin(fieldLight(world)) : null;
}

const HIGHLIGHT = new FillGradient({
  type: 'linear',
  start: { x: 0, y: 0 },
  end: { x: 0, y: 1 },
  colorStops: [
    { offset: 0, color: 'rgba(255,255,255,0.16)' },
    { offset: 1, color: 'rgba(255,255,255,0)' },
  ],
  textureSpace: 'local',
});

/**
 * A glass capsule: the dark body, the edge falloff (three inner strokes), the soft top highlight
 * and a hairline. `plate` is the body colour; `radius` is clamped to half the height.
 */
export function glassCapsule(
  g: Graphics,
  skin: HudSkin,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  plate: ColorAlpha = skin.plate,
  alpha = 0.8,
) {
  const r = Math.min(radius, height / 2, width / 2);
  g.roundRect(x, y, width, height, r).fill(plate);
  // The mock strokes on the edge and clips to the shape: the inner half is what shows.
  for (const [w, a] of [
    [Math.min(5, height * 0.4), 0.07],
    [Math.min(2.5, height * 0.2), 0.1],
    [1, 0.16],
  ] as const) {
    g.roundRect(x + w / 4, y + w / 4, width - w / 2, height - w / 2, Math.max(0, r - w / 4)).stroke(
      {
        color: skin.edge,
        alpha: a * alpha,
        width: w / 2,
      },
    );
  }
  const hh = Math.min(5, height * 0.26);
  const inset = Math.max(r, Math.min(5.4, height * 0.4));
  if (width - 2 * inset > 2)
    g.roundRect(x + inset, y + 1, width - 2 * inset, hh, 1).fill(HIGHLIGHT);
  g.roundRect(x + 0.5, y + 0.5, width - 1, height - 1, Math.max(0, r - 0.5)).stroke({
    ...skin.plateStroke,
    width: skin.hairWidth,
  });
}

/** Corner brackets inside a panel (the mock's map frame), `inset` in from each corner. */
export function cornerBrackets(
  g: Graphics,
  skin: HudSkin,
  width: number,
  height: number,
  inset = 3,
  length = 6,
) {
  for (const [cx, cy, sx, sy] of [
    [inset, inset, 1, 1],
    [width - inset, inset, -1, 1],
    [inset, height - inset, 1, -1],
    [width - inset, height - inset, -1, -1],
  ] as const)
    g.moveTo(cx, cy + sy * length)
      .lineTo(cx, cy)
      .lineTo(cx + sx * length, cy)
      .stroke({ color: skin.mark, alpha: 0.7, width: 0.8 });
}

/** The mock's `rainbowBar` stops: pink, violet, cyan, gold. */
const RAINBOW: [number, number, number, number][] = [
  [0, 255, 112, 186],
  [0.4, 168, 112, 255],
  [0.7, 112, 214, 255],
  [1, 255, 224, 112],
];
const rainbowAt = (p: number): number => {
  for (let i = 1; i < RAINBOW.length; i++) {
    const [p1, r1, g1, b1] = RAINBOW[i]!;
    const [p0, r0, g0, b0] = RAINBOW[i - 1]!;
    if (p <= p1) {
      const k = (p - p0) / (p1 - p0);
      const mix = (a: number, b: number) => Math.round(a + (b - a) * k);
      return (mix(r0, r1) << 16) | (mix(g0, g1) << 8) | mix(b0, b1);
    }
  }
  return 0xffe070;
};

const rainbows = new Map<number, FillGradient>();

/**
 * The rainbow fill of a bar filled to `fraction` (0..1): the first part of the full bar's
 * gradient, stretched over the filled width (the gradient is in the shape's own space).
 */
export function rainbowFill(fraction: number): FillGradient {
  const step = Math.max(1, Math.min(100, Math.round(fraction * 100)));
  let gradient = rainbows.get(step);
  if (!gradient) {
    const f = step / 100;
    gradient = new FillGradient({
      type: 'linear',
      start: { x: 0, y: 0 },
      end: { x: 1, y: 0 },
      colorStops: [0, 0.25, 0.5, 0.75, 1].map((offset) => ({
        offset,
        color: rainbowAt(offset * f),
      })),
      textureSpace: 'local',
    });
    rainbows.set(step, gradient);
  }
  return gradient;
}
