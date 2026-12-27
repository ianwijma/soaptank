/**
 * The colours of the Pixi HUD (decisions 294, 295, 311): those of the UI kit on its glass
 * (`hud-glass`), and an ink that follows the light on the bare water. Render only.
 */
import { FillGradient } from 'pixi.js';
import type { World } from '../simulation/world';
import { dewdropPalette } from './dewdrop-palette';
import { fieldLight } from './world-light-source';

export const HUD_INK = 0xeffbfb;
export const HUD_SOFT = 0xcfe6e8;
/** What is chosen or here, and a weapon that is loaded. */
export const HUD_SUN = 0xffdc85;
/** The empty part of a bar. */
export const HUD_TRACK = { color: 0x04141c, alpha: 0.65 };

const liquid = (top: string, bottom: string) =>
  new FillGradient({
    type: 'linear',
    start: { x: 0, y: 0 },
    end: { x: 0, y: 1 },
    colorStops: [
      { offset: 0, color: top },
      { offset: 1, color: bottom },
    ],
    textureSpace: 'local',
  });
export const HEALTH_FILL = liquid('#bfeaff', '#5fb4e2');
export const GROWTH_FILL = liquid('#b8f3b0', '#63c26a');

export interface HudSkin {
  /** The water behind is light: ink on the bare water is dark. */
  uiLight: boolean;
  /** Ink on the bare water (the tactical HUD has no glass). */
  waterInk: number;
}

/** The skin for one world light (1 = lightest, 0 = darkest). */
export function hudSkin(light: number): HudSkin {
  const { uiLight, ui } = dewdropPalette(light);
  return { uiLight, waterInk: ui.text };
}

/** The light is quantised to this many steps for the cache: finer than the eye sees. */
const LIGHT_STEPS = 64;
const skins = new Map<number, HudSkin>();

/** The same skin object for the same quantised light. */
export function cachedHudSkin(light: number): HudSkin {
  const step = Math.round(Math.max(0, Math.min(1, light)) * LIGHT_STEPS);
  let skin = skins.get(step);
  if (!skin) {
    skin = hudSkin(step / LIGHT_STEPS);
    skins.set(step, skin);
  }
  return skin;
}

/** What the renderer gives the HUD views: the skin in the light of the world's field. */
export function hudSkinFor(world: World): HudSkin {
  return cachedHudSkin(fieldLight(world));
}
