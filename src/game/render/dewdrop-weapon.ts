/**
 * The weapon bubble of the Dewdrop look: a thick gold ring around a clear, gold-tinted centre
 * (decision 161). Baked into the atlas as its own set, so weapon sprites are drawn untinted like
 * every other bubble (#157). Pure canvas drawing; it never imports the atlas, so the atlas can
 * import it. Render only. Plan: docs/art-direction-plan.md section 3.
 */
import { dewdropPalette, mixColor } from './dewdrop-palette';

type Ctx = CanvasRenderingContext2D;
const TAU = Math.PI * 2;
/** Same key light as the atlas: up and to the left. */
const LIGHT_ANGLE = -2.3;
const UX = Math.cos(LIGHT_ANGLE);
const UY = Math.sin(LIGHT_ANGLE);

/** First part type of the weapons: their bubbles use the gold-ring set (#161), on every side. */
export const FIRST_WEAPON_TYPE = 2000;
export const isWeaponPart = (type: number) => type >= FIRST_WEAPON_TYPE;

/** Ring thickness as a share of the radius. */
export const WEAPON_RING_WIDTH = 0.3;

const rgba = (c: number, a: number) => `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${a})`;
const lighten = (c: number, t: number) => mixColor(c, 0xffffff, t);
const darken = (c: number, t: number) => mixColor(c, 0, t);
const disc = (g: Ctx, x: number, y: number, r: number) => {
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
};

/** The gold ring's three tones, lit from the key light: bright, body, shade. Shared with the design tool. */
export function weaponRingTones(color: number) {
  return { lit: lighten(color, 0.38), body: color, shade: darken(color, 0.22) };
}

/** Weapon body layer, centred on (x, y) with radius r at 1:1, in the weapon gold `color`. */
export function drawWeaponRingBody(
  g: Ctx,
  x: number,
  y: number,
  r: number,
  light: number,
  color: number,
) {
  const wL = dewdropPalette(light).lightMix;
  g.save();
  // the faint contact shadow ring, light water only (as the Dewdrop body)
  if (wL > 0.02) {
    const sx = x + r * 0.05,
      sy = y + r * 0.09,
      sg = g.createRadialGradient(sx, sy, 0, sx, sy, r * 1.3);
    sg.addColorStop(0, 'rgba(4,30,55,0)');
    sg.addColorStop(0.66, 'rgba(4,30,55,0)');
    sg.addColorStop(0.8, `rgba(4,30,55,${0.1 * wL})`);
    sg.addColorStop(1, 'rgba(4,30,55,0)');
    g.fillStyle = sg;
    disc(g, sx, sy, r * 1.3);
    g.fill();
  }
  // tinted centre: a clear drop with a gold whisper
  const tint = g.createRadialGradient(x - UX * r * 0.15, y - UY * r * 0.15, 0, x, y, r);
  tint.addColorStop(0, rgba(lighten(color, 0.4), 0.14));
  tint.addColorStop(1, rgba(color, 0.3));
  g.fillStyle = tint;
  disc(g, x, y, r * 0.985);
  g.fill();
  // the ring, lit from the key light
  const w = r * WEAPON_RING_WIDTH,
    tones = weaponRingTones(color),
    lg = g.createLinearGradient(x + UX * r, y + UY * r, x - UX * r, y - UY * r);
  lg.addColorStop(0, rgba(tones.lit, 0.97));
  lg.addColorStop(0.5, rgba(tones.body, 0.97));
  lg.addColorStop(1, rgba(tones.shade, 0.97));
  g.strokeStyle = lg;
  g.lineWidth = w;
  disc(g, x, y, r * 0.99 - w / 2);
  g.stroke();
  // thin dark inner line, pale outer edge
  g.lineWidth = Math.max(0.8, r * 0.03);
  g.strokeStyle = rgba(darken(color, 0.45), 0.55 + 0.2 * wL);
  disc(g, x, y, r * 0.99 - w);
  g.stroke();
  const edge = lighten(color, 0.6 - 0.25 * wL),
    fr = g.createRadialGradient(x, y, r * 0.9, x, y, r);
  fr.addColorStop(0, rgba(edge, 0));
  fr.addColorStop(0.5, rgba(edge, 0.15));
  fr.addColorStop(0.85, rgba(edge, 0.39));
  fr.addColorStop(1, rgba(edge, 0.6));
  g.fillStyle = fr;
  disc(g, x, y, r);
  g.fill();
  g.lineWidth = Math.max(0.9, r * 0.02);
  g.strokeStyle = rgba(lighten(color, 0.72 - 0.3 * wL), 0.8);
  disc(g, x, y, r * 0.99);
  g.stroke();
  g.restore();
}
