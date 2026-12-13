// Style 5: Bold Ink. Flat modern poster look: off-white paper with grain and halftone dots, confident navy
// outlines that get heavier on the shadow side, two-tone cel shading, one hard highlight per bubble,
// a punchy limited palette (coral, teal, mustard on navy ink). Hits are comic starbursts with speed lines.
import { mix, lighten, hueOf, rgba, clamp, lerp, TAU } from '../lib/util.js';

const LIGHT = -2.3; // world angle of the key light (up and to the left)
const INK = '#14213d';
const PAPER = '#f4ead5';
const CREAM = '#fffaf0';
const CORAL = '#ff6b57';
const TEAL = '#1fb5ad';
const MUSTARD = '#f5b82e';
const PLAYER = TEAL;
const TIER = ['#7cc96b', '#4f9ee8', '#9a7be0', '#ff6b57', '#ff8fab', '#f58a3b', '#e63946', '#b5179e'];

const hash = (a, b) => {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

function tintFor(b, pal) {
  const n = parseInt(b.base.slice(1), 16);
  const lum = (0.3 * ((n >> 16) & 255) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255)) / 255;
  const h = hueOf(b.base);
  const tint = b.team === 'player' ? PLAYER : b.team === 'enemy' ? TIER[clamp(b.tier - 1, 0, 7)] : null;
  if (!tint) return mix(b.base, '#ffffff', 0.15);
  if (h > 150 && h < 260) return mix(tint, INK, clamp(0.5 - lum, 0, 0.5) * 0.9);
  return MUSTARD;
}

/** Star / burst polygon. spikes alternate rOut / rIn; jit adds uneven lengths for a hand cut look. */
function starPath(g, cx, cy, rOut, rIn, n, rot = 0, jit = 0, seed = 1) {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const a = rot + (i / (n * 2)) * TAU;
    const j = 1 + (hash(i + seed, seed * 3.1) - 0.5) * jit;
    const r = (i % 2 ? rIn : rOut) * (i % 2 ? 1 : j);
    i ? g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r) : g.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  g.closePath();
}

/** One cel-shaded ink bubble: flat fill, crescent shadow with halftone, hard highlight, weighted outline. */
function cel(g, x, y, r, color, ctx, o = {}) {
  const px = ctx.px, rp = r * px, L = LIGHT - ctx.rot;
  const lw = clamp(rp * 0.11, 1.3, 5.2) / px;
  g.save();
  if (o.alpha != null) g.globalAlpha *= o.alpha;
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fillStyle = color;
  g.fill();
  if (rp > 4.5) {
    const ox = Math.cos(L) * r * 0.2, oy = Math.sin(L) * r * 0.2;
    g.save();
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.clip();
    g.beginPath();
    g.rect(x - r * 2, y - r * 2, r * 4, r * 4);
    g.moveTo(x + ox + r * 0.94, y + oy);
    g.arc(x + ox, y + oy, r * 0.94, 0, TAU);
    g.clip('evenodd');
    g.fillStyle = mix(color, INK, 0.34);
    g.fillRect(x - r, y - r, r * 2, r * 2);
    if (rp > 20) {
      const s = 4.4 / px, dr = s * 0.2;
      g.fillStyle = rgba(INK, 0.3);
      g.beginPath();
      for (let yy = y - r; yy < y + r; yy += s) {
        const row = Math.round((yy - y) / s);
        for (let xx = x - r + (row % 2) * s * 0.5; xx < x + r; xx += s) {
          g.moveTo(xx + dr, yy);
          g.arc(xx, yy, dr, 0, TAU);
        }
      }
      g.fill();
    }
    g.restore();
  }
  // weighted outline: a crescent that thickens on the shadow side, then the base line
  if (rp > 5) {
    const e = lw * 0.6, R1 = r + lw / 2;
    g.beginPath();
    g.arc(x, y, R1 + e, 0, TAU);
    g.moveTo(x + Math.cos(L) * e + R1, y + Math.sin(L) * e);
    g.arc(x + Math.cos(L) * e, y + Math.sin(L) * e, R1, 0, TAU);
    g.fillStyle = INK;
    g.fill('evenodd');
  }
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.lineWidth = lw;
  g.strokeStyle = INK;
  g.stroke();
  if (rp > 6) {
    g.beginPath();
    g.arc(x, y, r * 0.66, L - 0.55, L + 0.55);
    g.lineWidth = Math.max(1.5 / px, r * 0.13);
    g.strokeStyle = CREAM;
    g.stroke();
    if (rp > 26) {
      g.beginPath();
      g.arc(x + Math.cos(L + 0.92) * r * 0.66, y + Math.sin(L + 0.92) * r * 0.66, r * 0.07, 0, TAU);
      g.fillStyle = CREAM;
      g.fill();
    }
  }
  g.restore();
}

function ribbonPath(g, pts) {
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
}

function outlinedText(g, str, x, y, size, fill, ink, lw, font, weight = 900, spacing = 0, align = 'center') {
  g.save();
  g.font = `${weight} ${size}px ${font}`;
  g.textAlign = align;
  g.textBaseline = 'alphabetic';
  g.letterSpacing = `${spacing}px`;
  g.lineJoin = 'round';
  g.lineWidth = lw;
  g.strokeStyle = ink;
  g.strokeText(str, x, y);
  g.fillStyle = fill;
  g.fillText(str, x, y);
  g.restore();
}

export default {
  id: '05-bold-ink',
  name: 'Bold Ink',
  blurb: 'Flat poster look on warm paper: heavy navy outlines, two-tone cel shading with halftone shadows, one hard highlight per bubble. Coral, teal and mustard. Hits are comic starbursts.',
  fonts: { display: 'Lato, sans-serif', ui: 'Lato, sans-serif', displayWeight: 900 },
  palette: {
    bg: PAPER,
    text: INK,
    accent: TEAL,
    team: { player: PLAYER, enemy: TIER },
    swatches: [
      { name: 'paper', color: PAPER },
      { name: 'ink', color: INK },
      { name: 'coral', color: CORAL },
      { name: 'teal', color: TEAL },
      { name: 'mustard', color: MUSTARD },
      { name: 'sky', color: '#4f9ee8' },
      { name: 'violet', color: '#9a7be0' },
      { name: 'cream', color: CREAM },
    ],
  },

  background(g, d, ctx) {
    const { w, h } = ctx;
    const r = ctx.rng(d.kind.length * 17 + Math.round(w));
    g.fillStyle = PAPER;
    g.fillRect(0, 0, w, h);
    // flat wavy water bands, deeper and more teal toward the bottom
    const bands = 5;
    for (let i = 0; i < bands; i++) {
      const y0 = h * (0.12 + 0.18 * i), amp = 7 + i * 2, ph = i * 1.9 + (d.kind.length % 3);
      g.beginPath();
      g.moveTo(0, h);
      for (let x = 0; x <= w + 12; x += 12) g.lineTo(x, y0 + Math.sin(x / (w * 0.09 + 30) + ph) * amp);
      g.lineTo(w, h);
      g.closePath();
      g.fillStyle = mix(PAPER, '#4fbfb0', 0.08 + 0.06 * i);
      g.fill();
      g.lineWidth = 2.2;
      g.strokeStyle = rgba(INK, 0.16);
      g.stroke();
    }
    if (d.kind === 'menu') {
      g.save();
      g.translate(w * 0.5, h * 0.42);
      g.beginPath();
      g.arc(10, 10, w * 0.33, 0, TAU);
      g.fillStyle = rgba(INK, 0.9);
      g.fill();
      g.beginPath();
      g.arc(0, 0, w * 0.33, 0, TAU);
      g.fillStyle = '#fbd983';
      g.fill();
      g.lineWidth = 4;
      g.strokeStyle = INK;
      g.stroke();
      g.restore();
    }
    // halftone: navy dots growing toward the depths (45 degree grid)
    const s = 11;
    g.fillStyle = rgba(INK, 0.1);
    g.beginPath();
    for (let yy = 0, row = 0; yy < h + s; yy += s * 0.5, row++) {
      for (let xx = (row % 2) * s * 0.5; xx < w + s; xx += s) {
        const k = clamp((yy / h - 0.4) * 1.7, 0, 1);
        const dr = k * s * 0.34;
        if (dr < 0.5) continue;
        g.moveTo(xx + dr, yy);
        g.arc(xx, yy, dr, 0, TAU);
      }
    }
    g.fill();
    // paper grain
    const n = Math.round((w * h) / 240);
    for (let i = 0; i < n; i++) {
      g.fillStyle = r() < 0.7 ? `rgba(20,33,61,${0.03 + r() * 0.06})` : `rgba(255,250,235,${0.2 + r() * 0.3})`;
      g.fillRect(r() * w, r() * h, 1 + (r() < 0.2 ? 1 : 0), 1);
    }
    // sparse ink doodles: little plus marks and dashes
    for (let i = 0; i < (d.kind === 'closeup' ? 0 : Math.round((w * h) / 52000)); i++) {
      const x = r() * w, y = r() * h, s2 = 4 + r() * 4;
      g.strokeStyle = rgba(INK, 0.35);
      g.lineWidth = 2;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x - s2, y);
      g.lineTo(x + s2, y);
      g.moveTo(x, y - s2);
      g.lineTo(x, y + s2);
      g.stroke();
    }
  },

  arena(g, a, ctx) {
    g.save();
    g.beginPath();
    g.arc(a.cx, a.cy, a.r, 0, TAU);
    g.fillStyle = 'rgba(255,250,240,.3)';
    g.fill();
    g.lineWidth = 12;
    g.strokeStyle = rgba(INK, 0.92);
    g.beginPath();
    g.arc(a.cx, a.cy, a.r + 5, 0, TAU);
    g.stroke();
    g.lineWidth = 6;
    g.strokeStyle = CREAM;
    g.beginPath();
    g.arc(a.cx, a.cy, a.r, 0, TAU);
    g.stroke();
    g.lineWidth = 3.5;
    g.strokeStyle = MUSTARD;
    g.setLineDash([26, 18]);
    g.beginPath();
    g.arc(a.cx, a.cy, a.r - 14, 0, TAU);
    g.stroke();
    g.setLineDash([]);
    g.lineWidth = 2;
    g.strokeStyle = INK;
    g.beginPath();
    g.arc(a.cx, a.cy, a.r - 22, 0, TAU);
    g.stroke();
    g.restore();
  },

  tankUnder(g, t, ctx) {
    // halftone halo behind the tank, in the team colour
    const tint = t.team === 'player' ? PLAYER : TIER[clamp(t.tier - 1, 0, 7)];
    const R = t.extent * 1.12, s = 7.5 / ctx.px;
    g.save();
    g.fillStyle = rgba(mix(tint, INK, 0.35), 0.4);
    g.beginPath();
    for (let yy = -R, row = 0; yy < R; yy += s * 0.5, row++) {
      for (let xx = -R + (row % 2) * s * 0.5; xx < R; xx += s) {
        const d = Math.hypot(xx, yy) / R;
        if (d > 1) continue;
        const dr = (1 - d) * s * 0.3 + 0.2;
        g.moveTo(xx + dr, yy);
        g.arc(xx, yy, dr, 0, TAU);
      }
    }
    g.fill();
    g.restore();
  },

  bubble(g, b, ctx) {
    if (b.kind === 'free') {
      const rp = b.r * ctx.px;
      g.save();
      g.globalAlpha *= 0.5 + 0.5 * (b.depth ?? 0.5);
      g.beginPath();
      g.arc(b.x, b.y, b.r, 0, TAU);
      g.fillStyle = 'rgba(255,250,240,.5)';
      g.fill();
      g.lineWidth = clamp(rp * 0.2, 1.1, 2.4) / ctx.px;
      g.strokeStyle = INK;
      g.stroke();
      if (rp > 3.2) {
        const L = LIGHT - ctx.rot;
        g.beginPath();
        g.arc(b.x, b.y, b.r * 0.6, L - 0.5, L + 0.5);
        g.lineWidth = Math.max(1 / ctx.px, b.r * 0.2);
        g.lineCap = 'round';
        g.strokeStyle = CREAM;
        g.stroke();
      }
      g.restore();
      return;
    }
    const color = tintFor(b, ctx.palette);
    if (b.kind === 'debris') {
      // flung-off bubble: ink speed streaks trail behind it, back toward the hit
      const rp = b.r * ctx.px;
      if (rp > 3) {
        g.save();
        g.globalAlpha *= b.alpha ?? 1;
        g.strokeStyle = INK;
        g.lineCap = 'round';
        const a0 = 0.22 + (hash(b.r, 3.3) - 0.5) * 0.5;
        for (let i = -1; i <= 1; i++) {
          const off = i * b.r * 0.55, len = b.r * (2.5 - Math.abs(i) * 0.9);
          g.lineWidth = Math.max(1.4 / ctx.px, b.r * (i ? 0.1 : 0.16));
          g.beginPath();
          g.moveTo(Math.cos(a0) * b.r * 1.25 - Math.sin(a0) * off, Math.sin(a0) * b.r * 1.25 + Math.cos(a0) * off);
          g.lineTo(Math.cos(a0) * (b.r * 1.25 + len) - Math.sin(a0) * off, Math.sin(a0) * (b.r * 1.25 + len) + Math.cos(a0) * off);
          g.stroke();
        }
        g.restore();
      }
    }
    cel(g, b.x, b.y, b.r, color, ctx, { alpha: b.alpha });
  },

  pickup(g, p, ctx) {
    const R = p.r * 1.35;
    g.save();
    g.lineWidth = 2.5;
    g.strokeStyle = rgba(INK, 0.55);
    g.setLineDash([5, 5]);
    g.beginPath();
    g.arc(p.x, p.y, R * 1.55, 0, TAU);
    g.stroke();
    g.setLineDash([]);
    g.restore();
    cel(g, p.x, p.y, R, p.kind === 'health' ? '#5fd07a' : p.kind === 'ammo' ? MUSTARD : '#9a7be0', ctx);
    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    const s = R * 0.42;
    const sym = () => {
      g.beginPath();
      if (p.kind === 'health') {
        g.moveTo(p.x - s, p.y + s * 0.15);
        g.lineTo(p.x + s, p.y + s * 0.15);
        g.moveTo(p.x, p.y - s * 0.85);
        g.lineTo(p.x, p.y + s * 1.15);
      } else if (p.kind === 'ammo') {
        g.moveTo(p.x - s * 0.5, p.y + s * 0.2);
        g.lineTo(p.x + s * 0.5, p.y + s * 0.2);
        g.moveTo(p.x - s * 0.5, p.y + s * 0.9);
        g.lineTo(p.x + s * 0.5, p.y + s * 0.9);
        g.moveTo(p.x, p.y - s * 0.9);
        g.lineTo(p.x, p.y + s * 0.2);
      } else {
        starPath(g, p.x, p.y + s * 0.1, s * 1.1, s * 0.5, 5, -Math.PI / 2);
      }
    };
    g.lineWidth = s * 0.9 + 2.4;
    g.strokeStyle = INK;
    sym();
    g.stroke();
    g.lineWidth = s * 0.9;
    g.strokeStyle = CREAM;
    g.fillStyle = CREAM;
    sym();
    g.stroke();
    if (p.kind === 'upgrade') g.fill();
    g.restore();
  },

  projectile(g, p, ctx) {
    const big = p.kind === 'big';
    const tr = p.trail ?? [];
    const dark = mix(p.color, INK, 0.3);
    g.save();
    g.lineJoin = 'round';
    g.lineCap = 'round';
    if (tr.length > 1) {
      const pts = tr.concat([{ x: p.x, y: p.y, r: p.r * 0.9, a: 1 }]);
      const k = big ? 1.0 : 0.85;
      const top = pts.map((t) => [t.x - Math.sin(p.angle) * t.r * k, t.y + Math.cos(p.angle) * t.r * k]);
      const bot = pts.map((t) => [t.x + Math.sin(p.angle) * t.r * k, t.y - Math.cos(p.angle) * t.r * k]).reverse();
      ribbonPath(g, top.concat(bot));
      g.closePath();
      g.fillStyle = mix(p.color, '#ffffff', 0.3);
      g.fill();
      g.lineWidth = Math.max(1.6, p.r * 0.14);
      g.strokeStyle = INK;
      g.stroke();
      // streak lines beside the trail
      const t0 = tr[0], cs = Math.cos(p.angle), sn = Math.sin(p.angle);
      g.lineWidth = Math.max(1.5, p.r * 0.14);
      for (const o of [-1.9, 1.9]) {
        g.beginPath();
        g.moveTo(t0.x - cs * p.r * 1.6 - sn * o * p.r, t0.y - sn * p.r * 1.6 + cs * o * p.r);
        g.lineTo(t0.x + cs * p.r * (big ? 3.2 : 2.4) - sn * o * p.r, t0.y + sn * p.r * (big ? 3.2 : 2.4) + cs * o * p.r);
        g.stroke();
      }
      if (big) {
        for (let i = 2; i < tr.length; i += 3) {
          const t = tr[i];
          cel(g, t.x, t.y + (i % 2 ? 9 : -9), t.r * 0.32, p.color, ctx, { alpha: t.a });
        }
      }
    }
    g.restore();
    cel(g, p.x, p.y, p.r * 1.05, p.color, ctx);
    if (big) {
      // ring flash to sell the weight
      g.save();
      g.lineWidth = 2.2;
      g.strokeStyle = INK;
      g.setLineDash([7, 6]);
      g.beginPath();
      g.arc(p.x, p.y, p.r * 1.5, 0, TAU);
      g.stroke();
      g.restore();
    }
    void dark;
  },

  beam(g, b, ctx) {
    const dx = b.x1 - b.x0, dy = b.y1 - b.y0, len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
    const W = b.width * 1.45, t = b.t, N = 60;
    const centre = [], top = [], bot = [];
    const taper = (u) => (0.7 + 0.3 * Math.min(1, u * 6)) * (1 + 0.06 * Math.sin(u * 14 + t * 3));
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const wob = Math.sin(u * 10 + t * 2.7) * W * 0.06 * Math.sin(Math.PI * u);
      const cx = b.x0 + dx * u + nx * wob, cy = b.y0 + dy * u + ny * wob;
      centre.push([cx, cy]);
      const h = (W / 2) * taper(u);
      top.push([cx + nx * h, cy + ny * h]);
      bot.push([cx - nx * h, cy - ny * h]);
    }
    const scaled = (k, ox = 0, oy = 0) => {
      const a = top.map((p, i) => [centre[i][0] + (p[0] - centre[i][0]) * k + ox, centre[i][1] + (p[1] - centre[i][1]) * k + oy]);
      const c = bot.map((p, i) => [centre[i][0] + (p[0] - centre[i][0]) * k + ox, centre[i][1] + (p[1] - centre[i][1]) * k + oy]).reverse();
      return a.concat(c);
    };
    g.save();
    g.lineJoin = 'round';
    g.lineCap = 'round';
    // halftone falloff on both sides of the ribbon
    for (const side of [1, -1]) {
      for (let row = 0; row < 6; row++) {
        const off = W * (0.82 + row * 0.19) * side, step = 9 + row * 0.5, rad = W * 0.085 * (1 - row / 6.5);
        g.fillStyle = row % 2 ? rgba(CORAL, 0.8) : rgba(INK, 0.6);
        g.beginPath();
        for (let s = (row % 2) * step * 0.5 + 6; s < len - 8; s += step) {
          const u = s / len, e = Math.sin(Math.PI * clamp(u * 1.05, 0, 1)) ** 0.5;
          const r2 = rad * e;
          if (r2 < 0.6) continue;
          const cx = b.x0 + ux * s + nx * (off * (0.75 + 0.25 * e)), cy = b.y0 + uy * s + ny * (off * (0.75 + 0.25 * e));
          g.moveTo(cx + r2, cy);
          g.arc(cx, cy, r2, 0, TAU);
        }
        g.fill();
      }
    }
    // hard offset shadow, ink outline, coral body, mustard band, white core
    ribbonPath(g, scaled(1.2, 5, 6));
    g.closePath();
    g.fillStyle = rgba(INK, 0.95);
    g.fill();
    ribbonPath(g, scaled(1.2));
    g.closePath();
    g.fillStyle = INK;
    g.fill();
    ribbonPath(g, scaled(1));
    g.closePath();
    g.fillStyle = CORAL;
    g.fill();
    // lower half in a darker coral: two-tone cel
    ribbonPath(g, bot.concat(centre.slice().reverse().map((p) => [p[0] - nx * W * 0.08, p[1] - ny * W * 0.08])));
    g.closePath();
    g.fillStyle = '#e8503f';
    g.fill();
    ribbonPath(g, scaled(0.56));
    g.closePath();
    g.fillStyle = MUSTARD;
    g.fill();
    ribbonPath(g, scaled(0.22));
    g.closePath();
    g.fillStyle = CREAM;
    g.fill();
    // graphic cross ticks
    g.strokeStyle = rgba(INK, 0.85);
    g.lineWidth = 2.4;
    for (let i = 3; i < N - 1; i += 2) {
      const p = centre[i], h = (W / 2) * taper(i / N) * 0.98;
      g.beginPath();
      g.moveTo(p[0] + nx * h - ux * 4, p[1] + ny * h - uy * 4);
      g.lineTo(p[0] + nx * h * 0.62 + ux * 4, p[1] + ny * h * 0.62 + uy * 4);
      g.moveTo(p[0] - nx * h + ux * 4, p[1] - ny * h + uy * 4);
      g.lineTo(p[0] - nx * h * 0.62 - ux * 4, p[1] - ny * h * 0.62 - uy * 4);
      g.stroke();
    }
    // muzzle starburst
    starPath(g, b.x0, b.y0, W * 1.25, W * 0.5, 9, t * 0.5, 0.35, 4);
    g.fillStyle = MUSTARD;
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = INK;
    g.stroke();
    g.beginPath();
    g.arc(b.x0, b.y0, W * 0.32, 0, TAU);
    g.fillStyle = CREAM;
    g.fill();
    g.lineWidth = 2.5;
    g.stroke();
    g.restore();
  },

  impact(g, i, ctx) {
    const k = i.age;
    const alpha = 1 - clamp((k - 0.55) * 1.5, 0, 0.8);
    g.save();
    g.globalAlpha *= alpha;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    if (i.kind === 'beam') {
      const ang = i.angle, R = i.r * 0.82;
      // splash lobes thrown back along the beam, jagged
      g.save();
      g.translate(i.x, i.y);
      g.rotate(ang + Math.PI);
      g.beginPath();
      const n = 16;
      for (let n2 = 0; n2 < n * 2; n2++) {
        const a = (n2 / (n * 2)) * TAU, back = Math.cos(a) * 0.5 + 0.5;
        const r = (n2 % 2 ? 0.45 : 0.78 + 0.45 * hash(n2, 2.2)) * R * (0.6 + 0.7 * back);
        n2 ? g.lineTo(Math.cos(a) * r, Math.sin(a) * r) : g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      g.closePath();
      g.lineWidth = 5;
      g.strokeStyle = INK;
      g.fillStyle = CORAL;
      g.fill();
      g.stroke();
      g.scale(0.62, 0.62);
      g.beginPath();
      for (let n2 = 0; n2 < n * 2; n2++) {
        const a = (n2 / (n * 2)) * TAU + 0.1, back = Math.cos(a) * 0.5 + 0.5;
        const r = (n2 % 2 ? 0.4 : 0.8 + 0.4 * hash(n2, 5.1)) * R * (0.6 + 0.7 * back);
        n2 ? g.lineTo(Math.cos(a) * r, Math.sin(a) * r) : g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      g.closePath();
      g.fillStyle = MUSTARD;
      g.fill();
      g.lineWidth = 3;
      g.stroke();
      g.restore();
      g.beginPath();
      g.arc(i.x, i.y, R * 0.18, 0, TAU);
      g.fillStyle = CREAM;
      g.fill();
      g.lineWidth = 2.5;
      g.strokeStyle = INK;
      g.stroke();
      // ink droplets flung back
      g.fillStyle = INK;
      for (let n2 = 0; n2 < 7; n2++) {
        const a = ang + Math.PI + (n2 - 3) * 0.42, d = R * (1.15 + 0.3 * hash(n2, 8.8));
        g.beginPath();
        g.arc(i.x + Math.cos(a) * d, i.y + Math.sin(a) * d, 2 + (n2 % 3), 0, TAU);
        g.fill();
      }
      g.restore();
      return;
    }
    const big = i.kind === 'burst';
    const R = i.r * (0.58 + 0.4 * (1 - k * 0.7)) * (big ? 0.62 : 1);
    // speed lines
    const rays = big ? 18 : 12;
    g.fillStyle = INK;
    for (let n = 0; n < rays; n++) {
      const a = (n / rays) * TAU + 0.12 + (hash(n, 1.7) - 0.5) * 0.12, r0 = R * 1.12, r1 = R * (1.4 + 0.4 * hash(n, 4.2) + k * 0.3), hw = 0.07 + 0.03 * hash(n, 9.9);
      g.beginPath();
      g.moveTo(i.x + Math.cos(a - hw) * r0, i.y + Math.sin(a - hw) * r0);
      g.lineTo(i.x + Math.cos(a) * r1, i.y + Math.sin(a) * r1);
      g.lineTo(i.x + Math.cos(a + hw) * r0, i.y + Math.sin(a + hw) * r0);
      g.closePath();
      g.fill();
    }
    // two stacked starbursts: ink shadow, coral, mustard, cream core
    const sp = big ? 11 : 9, rot = 0.25;
    starPath(g, i.x + R * 0.06, i.y + R * 0.08, R, R * 0.58, sp, rot, 0.28, 3);
    g.fillStyle = INK;
    g.fill();
    starPath(g, i.x, i.y, R, R * 0.58, sp, rot, 0.28, 3);
    g.fillStyle = CORAL;
    g.fill();
    g.lineWidth = Math.max(3, R * 0.07);
    g.strokeStyle = INK;
    g.stroke();
    starPath(g, i.x, i.y, R * 0.68, R * 0.4, sp, rot + 0.2, 0.2, 7);
    g.fillStyle = MUSTARD;
    g.fill();
    g.lineWidth = Math.max(2, R * 0.045);
    g.stroke();
    g.beginPath();
    g.arc(i.x, i.y, R * 0.24, 0, TAU);
    g.fillStyle = CREAM;
    g.fill();
    g.stroke();
    if (big) {
      g.save();
      g.translate(i.x, i.y + R * 0.1);
      g.rotate(-0.16);
      outlinedText(g, 'POW!', 0, 0, R * 0.46, CREAM, INK, R * 0.1, ctx.fonts.display, 900, 1);
      g.restore();
    }
    g.restore();
  },

  particle(g, p, ctx) {
    const h = hash(p.x, p.y);
    g.save();
    g.globalAlpha *= clamp(p.alpha * 1.3, 0.3, 1);
    g.lineJoin = 'round';
    g.lineCap = 'round';
    const R = Math.max(1.8, p.r * 1.45);
    const a = h * TAU;
    // ink streak behind each fleck
    g.strokeStyle = INK;
    g.lineWidth = Math.max(1.3, R * 0.42);
    g.beginPath();
    g.moveTo(p.x + Math.cos(a) * R * 1.2, p.y + Math.sin(a) * R * 1.2);
    g.lineTo(p.x + Math.cos(a) * R * (2.6 + p.age * 3), p.y + Math.sin(a) * R * (2.6 + p.age * 3));
    g.stroke();
    if (h < 0.25) {
      // star confetti
      starPath(g, p.x, p.y, R * 1.6, R * 0.7, 4, a);
      g.fillStyle = MUSTARD;
    } else {
      g.beginPath();
      g.arc(p.x, p.y, R, 0, TAU);
      g.fillStyle = h < 0.55 ? CREAM : h < 0.8 ? CORAL : '#8fe3da';
    }
    g.fill();
    g.lineWidth = Math.max(1.2, R * 0.38);
    g.stroke();
    g.restore();
  },

  pop(g, p, ctx) {
    const k = p.age, R = p.r * (1.0 + k * 1.1);
    g.save();
    g.globalAlpha *= 1 - k * 0.6;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = INK;
    g.lineWidth = 3;
    g.setLineDash([R * 0.55, R * 0.3]);
    g.beginPath();
    g.arc(p.x, p.y, R, 0, TAU);
    g.stroke();
    g.setLineDash([]);
    g.lineWidth = 4;
    for (let n = 0; n < 8; n++) {
      const a = (n / 8) * TAU + 0.2, r0 = R * 1.28, r1 = R * (1.62 + 0.2 * (n % 2));
      g.beginPath();
      g.moveTo(p.x + Math.cos(a) * r0, p.y + Math.sin(a) * r0);
      g.lineTo(p.x + Math.cos(a) * r1, p.y + Math.sin(a) * r1);
      g.stroke();
    }
    g.restore();
  },

  hud(g, h, ctx) {
    const { w, h: H } = ctx, F = ctx.fonts.ui;
    const plate = (x, y, ww, hh, r, fill, sh = 5) => {
      g.beginPath();
      g.roundRect(x + sh, y + sh, ww, hh, r);
      g.fillStyle = INK;
      g.fill();
      g.beginPath();
      g.roundRect(x, y, ww, hh, r);
      g.fillStyle = fill;
      g.fill();
      g.lineWidth = 3.5;
      g.strokeStyle = INK;
      g.stroke();
    };
    const bar = (x, y, ww, hh, frac, col) => {
      g.beginPath();
      g.roundRect(x, y, ww, hh, hh / 2);
      g.fillStyle = '#e4d6b4';
      g.fill();
      g.save();
      g.clip();
      g.fillStyle = col;
      g.fillRect(x, y, ww * frac, hh);
      g.fillStyle = 'rgba(255,255,255,.4)';
      g.fillRect(x, y + hh * 0.18, ww * frac, hh * 0.22);
      g.fillStyle = INK;
      for (let xx = x + 22; xx < x + ww; xx += 22) g.fillRect(xx, y, 2, hh * 0.3);
      g.restore();
      g.beginPath();
      g.roundRect(x, y, ww, hh, hh / 2);
      g.lineWidth = 3.5;
      g.strokeStyle = INK;
      g.stroke();
    };
    const m = h.minimap;
    plate(24, 24, m.w, m.h, 18, CREAM);
    g.save();
    g.beginPath();
    g.roundRect(24, 24, m.w, m.h, 18);
    g.clip();
    g.fillStyle = rgba(INK, 0.14);
    g.beginPath();
    for (let yy = 30; yy < 24 + m.h; yy += 9) for (let xx = 30 + ((yy / 9) % 2) * 4.5; xx < 24 + m.w; xx += 9) {
      g.moveTo(xx + 1.2, yy);
      g.arc(xx, yy, 1.2, 0, TAU);
    }
    g.fill();
    g.restore();
    for (const d of m.dots) {
      const x = 40 + d.x * (m.w - 32), y = 40 + d.y * (m.h - 32);
      g.beginPath();
      g.arc(x, y, 7, 0, TAU);
      g.fillStyle = d.team === 'player' ? TEAL : CORAL;
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = INK;
      g.stroke();
    }
    // level badge + xp
    plate(w - 292, 26, 268, 50, 25, CREAM, 4);
    plate(w - 292, 26, 88, 50, 25, MUSTARD, 0);
    ctx.util.text(g, h.level, w - 248, 61, { font: F, size: 25, weight: 900, color: INK, align: 'center' });
    bar(w - 190, 41, 150, 20, h.xp, TEAL);
    // bottom plate: name, count, life bar
    plate(24, H - 92, w - 56, 66, 26, CREAM);
    ctx.util.text(g, h.name, 52, H - 52, { font: F, size: 26, weight: 900, color: INK, spacing: 0.5 });
    ctx.util.text(g, h.left, w - 54, H - 54, { font: F, size: 19, weight: 900, color: INK, align: 'right', alpha: 0.78 });
    bar(52, H - 44, w - 112, 14, h.hp, CORAL);
  },

  menuTitle(g, m, ctx) {
    g.save();
    g.translate(m.cx, m.cy + 22);
    g.rotate(-0.04);
    const size = m.size + 24, font = ctx.fonts.display;
    g.font = `900 ${size}px ${font}`;
    g.letterSpacing = '2px';
    g.textAlign = 'center';
    g.lineJoin = 'round';
    for (let d = 8; d >= 1; d--) outlinedText(g, m.title, d * 0.95, d * 1.05, size, INK, INK, 14, font, 900, 2);
    outlinedText(g, m.title, 0, 0, size, CORAL, INK, 14, font, 900, 2);
    g.save();
    g.beginPath();
    g.rect(-300, -size, 600, size * 0.42);
    g.clip();
    outlinedText(g, m.title, 0, 0, size, '#ff8d6b', '#ff8d6b', 0, font, 900, 2);
    g.restore();
    // sparkles
    for (const [x, y, s, c] of [[-208, -size * 0.8, 14, MUSTARD], [214, -size * 0.7, 18, TEAL], [226, 6, 9, MUSTARD]]) {
      starPath(g, x, y, s, s * 0.32, 4, 0);
      g.fillStyle = c;
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = INK;
      g.stroke();
    }
    g.restore();
  },

  menuButton(g, it, ctx) {
    const { w, h } = it, hov = !!it.hovered;
    const cx = it.cx, cy = it.cy - (hov ? 4 : 0);
    const fill = it.primary ? CORAL : { settings: '#8fe3da', parts: MUSTARD, creator: '#c3b0ff', sources: '#ffb3a6', arena: '#8fe3da', workshop: MUSTARD }[it.id] ?? MUSTARD;
    const sh = it.primary ? 7 : 4, lw = it.primary ? 5 : 3.2;
    g.save();
    g.lineJoin = 'round';
    g.beginPath();
    g.ellipse(cx + sh, cy + sh * 1.1, w / 2, h / 2, 0, 0, TAU);
    g.fillStyle = INK;
    g.fill();
    g.beginPath();
    g.ellipse(cx, cy, w / 2, h / 2, 0, 0, TAU);
    g.fillStyle = fill;
    g.fill();
    // cel highlight and shadow arcs
    g.save();
    g.clip();
    g.beginPath();
    g.ellipse(cx + w * 0.05, cy + h * 0.12, w / 2, h / 2, 0, 0, TAU);
    g.rect(cx - w, cy - h, w * 2, h * 2);
    g.fillStyle = rgba(INK, 0.2);
    g.fill('evenodd');
    g.restore();
    g.beginPath();
    g.ellipse(cx, cy, w / 2, h / 2, 0, 0, TAU);
    g.lineWidth = lw;
    g.strokeStyle = INK;
    g.stroke();
    g.beginPath();
    g.ellipse(cx, cy, w / 2 - lw * 2.1, h / 2 - lw * 2.1, 0, Math.PI * 1.08, Math.PI * 1.42);
    g.lineWidth = it.primary ? 5 : 3;
    g.lineCap = 'round';
    g.strokeStyle = CREAM;
    g.stroke();
    if (it.primary) {
      const s = it.iconSize / 2;
      g.beginPath();
      g.moveTo(cx - s * 0.3, cy - s * 0.58);
      g.lineTo(cx + s * 0.66, cy + 1);
      g.lineTo(cx - s * 0.3, cy + s * 0.58);
      g.closePath();
      g.fillStyle = CREAM;
      g.lineWidth = 5;
      g.strokeStyle = INK;
      g.stroke();
      g.fill();
    } else {
      ctx.util.icon(g, it.icon, cx, cy, it.iconSize, INK, 3);
    }
    g.restore();
    if (hov) {
      const label = it.label.toUpperCase();
      g.save();
      g.font = '900 11px Lato';
      g.letterSpacing = '1.4px';
      const tw = g.measureText(label).width + 22;
      g.restore();
      const py = cy + h / 2 + 22;
      g.save();
      g.beginPath();
      g.roundRect(cx - tw / 2 + 2, py - 11 + 2.5, tw, 22, 11);
      g.fillStyle = INK;
      g.fill();
      g.beginPath();
      g.roundRect(cx - tw / 2, py - 11, tw, 22, 11);
      g.fillStyle = CREAM;
      g.fill();
      g.lineWidth = 2.5;
      g.strokeStyle = INK;
      g.stroke();
      g.restore();
      ctx.util.text(g, label, cx, py + 4, { font: ctx.fonts.ui, size: 11, weight: 900, color: INK, align: 'center', spacing: 1.4 });
    }
  },
};
