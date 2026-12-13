// Helpers shared by the harness and every style (ctx.util). Pure, no DOM except where a canvas is passed in.

export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => t * t * (3 - 2 * t);
export const TAU = Math.PI * 2;

/** Small seeded generator: const r = rng(7); r() -> [0,1). Same seed, same board. */
export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function rgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
/** '#rrggbb' + alpha -> 'rgba(...)'. */
export function rgba(hex, a = 1) {
  const [r, g, b] = Array.isArray(hex) ? hex : rgb(hex);
  return `rgba(${r | 0},${g | 0},${b | 0},${a})`;
}
export function hexOf([r, g, b]) {
  return '#' + [r, g, b].map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('');
}
export function mix(a, b, t) {
  const A = rgb(a), B = rgb(b);
  return hexOf(A.map((v, i) => lerp(v, B[i], t)));
}
export const lighten = (hex, t) => mix(hex, '#ffffff', t);
export const darken = (hex, t) => mix(hex, '#000000', t);
/** Hue (deg), saturation and lightness (0..100) -> css colour. */
export const hsl = (h, s, l, a = 1) => `hsla(${((h % 360) + 360) % 360},${s}%,${l}%,${a})`;
export function hueOf(hex) {
  const [r, g, b] = rgb(hex).map((v) => v / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (!d) return 0;
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

export function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

/** Draw text; opts: font (css family), size, weight, color, align, baseline, spacing (px). */
export function text(g, str, x, y, o = {}) {
  g.save();
  g.font = `${o.weight ?? 400} ${o.size ?? 16}px ${o.font ?? 'sans-serif'}`;
  g.textAlign = o.align ?? 'left';
  g.textBaseline = o.baseline ?? 'alphabetic';
  g.letterSpacing = `${o.spacing ?? 0}px`;
  g.fillStyle = o.color ?? '#fff';
  if (o.alpha != null) g.globalAlpha *= o.alpha;
  g.fillText(str, x, y);
  g.restore();
}

/** Wrap text into lines no wider than maxW (call with g font already set via text opts). */
export function wrap(g, str, maxW, font) {
  g.save();
  g.font = font;
  const words = str.split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    const t = line ? line + ' ' + w : w;
    if (g.measureText(t).width > maxW && line) {
      lines.push(line);
      line = w;
    } else line = t;
  }
  if (line) lines.push(line);
  g.restore();
  return lines;
}

/**
 * The seven menu icons as strokes, centred on (cx, cy), `size` px across.
 * names: play settings parts creator arena workshop sources
 */
export function icon(g, name, cx, cy, size, color = '#fff', lw = 2) {
  const s = size / 2;
  g.save();
  g.translate(cx, cy);
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineWidth = lw;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const circle = (x, y, r, fill) => {
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    fill ? g.fill() : g.stroke();
  };
  switch (name) {
    case 'play':
      g.beginPath();
      g.moveTo(-s * 0.5, -s * 0.75);
      g.lineTo(s * 0.8, 0);
      g.lineTo(-s * 0.5, s * 0.75);
      g.closePath();
      g.fill();
      break;
    case 'parts': // plus
      g.beginPath();
      g.moveTo(-s * 0.7, 0);
      g.lineTo(s * 0.7, 0);
      g.moveTo(0, -s * 0.7);
      g.lineTo(0, s * 0.7);
      g.stroke();
      break;
    case 'settings': {
      circle(0, 0, s * 0.32);
      g.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        g.moveTo(Math.cos(a) * s * 0.62, Math.sin(a) * s * 0.62);
        g.lineTo(Math.cos(a) * s * 0.88, Math.sin(a) * s * 0.88);
      }
      g.stroke();
      circle(0, 0, s * 0.62);
      break;
    }
    case 'creator': {
      const pts = [[-0.6, -0.5], [0.6, -0.5], [0.6, 0.55], [-0.6, 0.55]];
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x * s, y * s) : g.moveTo(x * s, y * s)));
      g.closePath();
      g.stroke();
      for (const [x, y] of pts) {
        g.save();
        g.fillStyle = 'rgba(0,0,0,0)';
        circle(x * s, y * s, s * 0.22);
        g.restore();
      }
      break;
    }
    case 'arena':
      circle(0, 0, s * 0.85);
      circle(0, 0, s * 0.5);
      circle(0, 0, s * 0.14, true);
      break;
    case 'workshop':
      g.beginPath();
      g.moveTo(-s * 0.8, -s * 0.2);
      g.lineTo(-s * 0.6, -s * 0.8);
      g.lineTo(s * 0.6, -s * 0.8);
      g.lineTo(s * 0.8, -s * 0.2);
      g.moveTo(-s * 0.65, -s * 0.2);
      g.lineTo(-s * 0.65, s * 0.8);
      g.lineTo(s * 0.65, s * 0.8);
      g.lineTo(s * 0.65, -s * 0.2);
      g.moveTo(-s * 0.2, s * 0.8);
      g.lineTo(-s * 0.2, s * 0.2);
      g.lineTo(s * 0.2, s * 0.2);
      g.lineTo(s * 0.2, s * 0.8);
      g.stroke();
      break;
    case 'sources':
      for (const [y, k] of [[-0.55, 0.5], [0, -0.3], [0.55, 0.3]]) {
        g.beginPath();
        g.moveTo(-s * 0.8, y * s);
        g.lineTo(s * 0.8, y * s);
        g.stroke();
        g.save();
        g.fillStyle = 'rgba(0,0,0,0)';
        circle(k * s, y * s, s * 0.2);
        g.restore();
      }
      break;
  }
  g.restore();
}
