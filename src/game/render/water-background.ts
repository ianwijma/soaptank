/**
 * The water of the new look: the approved mock background of boards 23-25, ported 1:1 from
 * `background(g, d, ctx)` in design/style-lab/styles/_film-kit.js (the non-radial case) with its
 * numbers from `dewdropPalette(light)`. Pure canvas-2D drawing: no Pixi, no state. Render only:
 * nothing in core, simulation or rules may import this file. Decisions 143 and 148, plan
 * docs/art-direction-plan.md section 4.
 *
 * The seed is local to the picture and fixed (the mock's `kind.length * 13 + round(w)` with kind
 * 'game'): the rules' random numbers are never used.
 */
import { clamp } from '../core/math';
import { dewdropPalette, type ColorAlpha } from './dewdrop-palette';

const TAU = Math.PI * 2;
/** The mock's `d.kind` is 'game'. */
const KIND_LENGTH = 4;

/** The mock's seeded `rng` (lib/util.js). */
function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hsl = (h: number, s: number, l: number, a = 1) =>
  `hsla(${((h % 360) + 360) % 360},${s}%,${l}%,${a})`;

const channels = (color: number) => [(color >> 16) & 255, (color >> 8) & 255, color & 255] as const;
const css = (color: number) => {
  const [r, g, b] = channels(color);
  return `rgb(${r},${g},${b})`;
};
const rgba = ({ color, alpha }: ColorAlpha, scale = 1) => {
  const [r, g, b] = channels(color);
  return `rgba(${r},${g},${b},${alpha * scale})`;
};
const triple = (color: number) => channels(color).join(',');

let blurSupported: boolean | undefined;
/** Whether a 2D context draws through `filter = 'blur(..)'`: tested once. */
function canBlur(): boolean {
  blurSupported ??=
    typeof CanvasRenderingContext2D !== 'undefined' &&
    'filter' in CanvasRenderingContext2D.prototype;
  return blurSupported;
}

type Caustic = NonNullable<ReturnType<typeof dewdropPalette>['bg']['caustic']>;

function caustics(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  r: () => number,
  o: Caustic & { mode: GlobalCompositeOperation },
) {
  g.save();
  g.globalCompositeOperation = o.mode;
  g.lineCap = 'round';
  for (let i = 0; i < o.n; i++) {
    const y0 = r() * h * 1.1 - h * 0.05,
      amp = 10 + r() * 34,
      f = 0.004 + r() * 0.011,
      ph = r() * TAU;
    const hue = o.hues[i % o.hues.length]!,
      a = o.alpha * (0.4 + r() * 0.6),
      lw = 1 + r() * 2.2;
    g.save();
    if (i % 2) {
      g.translate(w / 2, h / 2);
      g.rotate(0.9);
      g.translate(-w / 2, -h / 2);
    }
    g.beginPath();
    for (let x = -w * 0.4; x <= w * 1.4; x += 8) {
      const y = y0 + Math.sin(x * f + ph) * amp + Math.sin(x * f * 2.7 + ph * 1.7) * amp * 0.4;
      if (x === -w * 0.4) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.lineWidth = lw * 5;
    g.strokeStyle = hsl(hue, o.sat, o.l, a * 0.22);
    g.stroke();
    g.lineWidth = lw;
    g.strokeStyle = hsl(hue, o.sat, o.l + 10, a);
    g.stroke();
    g.restore();
  }
  g.restore();
}

function sparkle(g: CanvasRenderingContext2D, x: number, y: number, s: number, a: number) {
  g.fillStyle = `rgba(255,255,255,${a})`;
  g.beginPath();
  g.moveTo(x, y - s);
  g.quadraticCurveTo(x, y, x + s * 0.18, y);
  g.quadraticCurveTo(x, y, x, y + s);
  g.quadraticCurveTo(x, y, x - s * 0.18, y);
  g.quadraticCurveTo(x, y, x, y - s);
  g.moveTo(x - s * 1.6, y);
  g.quadraticCurveTo(x, y, x, y - s * 0.16);
  g.quadraticCurveTo(x, y, x + s * 1.6, y);
  g.quadraticCurveTo(x, y, x, y + s * 0.16);
  g.quadraticCurveTo(x, y, x - s * 1.6, y);
  g.fill();
}

/**
 * Paints the water at `light` (0 darkest, 1 lightest) over `width` x `height` stage pixels, with the
 * origin at the top-left. The caller scales the context to canvas pixels.
 */
export function paintWater(
  g: CanvasRenderingContext2D,
  width: number,
  height: number,
  light: number,
): void {
  const w = width,
    h = height,
    palette = dewdropPalette(light),
    B = palette.bg;
  const gradient = g.createLinearGradient(0, 0, 0, h);
  for (const stop of B.stops) gradient.addColorStop(stop.at, css(stop.color));
  g.fillStyle = gradient;
  g.fillRect(0, 0, w, h);

  const overlay = (mode: GlobalCompositeOperation, aScale: number) => {
    g.save();
    g.globalAlpha = aScale;
    g.globalCompositeOperation = mode;
    const bloom = g.createRadialGradient(
      w * 0.2,
      -h * 0.1,
      0,
      w * 0.2,
      -h * 0.1,
      Math.max(w, h) * 0.95,
    );
    bloom.addColorStop(0, rgba(B.bloom));
    bloom.addColorStop(1, rgba(B.bloom, 0));
    g.fillStyle = bloom;
    g.fillRect(0, 0, w, h);
    g.save();
    g.rotate(0.38);
    const ray = triple(B.ray);
    for (let i = 0; i < 4; i++) {
      const sx = (i - 0.5) * w * 0.34,
        sw = w * (0.12 + 0.05 * (i % 2));
      const shaft = g.createLinearGradient(sx, 0, sx + sw, 0);
      shaft.addColorStop(0, `rgba(${ray},0)`);
      shaft.addColorStop(0.5, `rgba(${ray},${B.rayA})`);
      shaft.addColorStop(1, `rgba(${ray},0)`);
      g.fillStyle = shaft;
      g.fillRect(sx, -h * 0.2, sw, h * 1.4);
    }
    g.restore();
    const r = rng(KIND_LENGTH * 13 + Math.round(w));
    if (B.caustic)
      caustics(g, w, h, r, {
        ...B.caustic,
        // The mock's `ADD`: set by the light flag (`on`), whatever the overlay's mode.
        mode: palette.uiLight ? 'source-over' : 'lighter',
        n: Math.round(B.caustic.n * clamp((w * h) / 400000, 0.45, 1.6)),
      });
    // Out-of-focus bubbles: bigger ones softer, each a faint ring of film colour.
    const n = Math.round(clamp((w * h) / 52000, 4, 22)),
      blurs = canBlur();
    for (let i = 0; i < n; i++) {
      const rad = 14 + Math.pow(r(), 2.2) * Math.min(120, w * 0.2),
        x = r() * w,
        y = r() * h;
      const blur = 1.5 + (rad / 120) * 9;
      const hue = B.bokeh[i % B.bokeh.length]!;
      if (blurs) g.filter = `blur(${blur.toFixed(1)}px)`;
      const bk = g.createRadialGradient(x, y, 0, x, y, rad);
      const bl = B.bokehL,
        ba = B.bokehA;
      bk.addColorStop(0, hsl(hue, 80, bl, 0.015 * ba));
      bk.addColorStop(0.75, hsl(hue, 80, bl, 0.035 * ba));
      bk.addColorStop(0.96, hsl(hue, 90, bl + 7, 0.13 * ba));
      bk.addColorStop(1, hsl(hue, 90, bl + 7, 0));
      g.fillStyle = bk;
      g.beginPath();
      g.arc(x, y, rad, 0, TAU);
      g.fill();
      if (blurs) g.filter = 'none';
      g.fillStyle = `rgba(255,255,255,${B.bokehGlint})`;
      g.beginPath();
      g.ellipse(x - rad * 0.38, y - rad * 0.4, rad * 0.14, rad * 0.07, -0.7, 0, TAU);
      g.fill();
    }
    const speck = triple(B.speck);
    for (let i = 0; i < (w * h) / 14000; i++) {
      g.fillStyle = `rgba(${speck},${(0.05 + r() * 0.12) * B.speckA})`;
      g.beginPath();
      g.arc(r() * w, r() * h, 0.6 + r() * 1.4, 0, TAU);
      g.fill();
    }
    if (B.glints > 0) {
      // Sun glints on the water.
      const gn = Math.round(clamp((w * h) / 42000, 3, 22));
      for (let i = 0; i < gn; i++) {
        const x = r() * w,
          y = r() * h * 0.8,
          s = 4 + r() * 11;
        sparkle(g, x, y, s, (0.55 + r() * 0.4) * B.glints);
        g.fillStyle = `rgba(255,255,255,${0.14 * B.glints})`;
        g.beginPath();
        g.arc(x, y, s * 1.5, 0, TAU);
        g.fill();
      }
    }
    g.restore();
  };
  // Cross-fade between the additive (dark water) and the normal (light water) look of the light layers.
  if (palette.bgBlend < 1) overlay('lighter', 1 - palette.bgBlend);
  if (palette.bgBlend > 0) overlay('source-over', palette.bgBlend);

  const vg = g.createRadialGradient(
    w / 2,
    h / 2,
    Math.min(w, h) * 0.35,
    w / 2,
    h / 2,
    Math.hypot(w, h) * 0.62,
  );
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, rgba(B.vignette));
  g.fillStyle = vg;
  g.fillRect(0, 0, w, h);
}
