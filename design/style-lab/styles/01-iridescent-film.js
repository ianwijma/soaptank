// Style 1: Iridescent Film. Bubbles are thin translucent shells with thin-film interference bands
// (magenta / cyan / gold sweeping round the rim, thickest at the bottom like a draining soap film),
// a crisp window highlight and a faint inner reflection. Ink-teal water with soft out-of-focus bubbles.
import { hsl, mix, lighten, darken, hueOf, rgba, clamp, lerp, TAU } from '../lib/util.js';

const LIGHT = -2.3; // world angle of the key light (up and to the left)
const hash = (a, b) => {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

const PLAYER = '#52e6f5';
const TIER = ['#7ff0b4', '#5fc3ff', '#8c9bff', '#c18bff', '#ff8fd6', '#ff9a78', '#ffc860', '#fff1a0'];
const INK = '#04090f';

/** Film colour for a bubble: team/tier tint on bodies, original warm colour on weapon parts. */
function shellColor(b, pal) {
  const L = (rgb) => (0.3 * rgb[0] + 0.59 * rgb[1] + 0.11 * rgb[2]) / 255;
  const hex = b.base;
  const n = parseInt(hex.slice(1), 16);
  const lum = L([(n >> 16) & 255, (n >> 8) & 255, n & 255]);
  const h = hueOf(hex);
  const tint = b.team === 'player' ? pal.team.player : b.team === 'enemy' ? pal.team.enemy[clamp(b.tier - 1, 0, 7)] : null;
  if (!tint) return lighten(hex, 0.25);
  if (h > 150 && h < 260) return mix(tint, '#0b2c3a', clamp(0.62 - lum, 0, 0.6) * 1.1);
  return mix(lighten(hex, 0.15), tint, 0.12);
}

/** A conic rainbow starting at world-down: strongest at the bottom, fading toward the top. */
function conic(g, cx, cy, start, a, shift = 0) {
  const c = g.createConicGradient(start, cx, cy);
  const S = [[0, 44, 66, 1], [0.1, 322, 72, 1], [0.22, 268, 78, 0.85], [0.34, 190, 70, 0.9], [0.46, 165, 66, 0.22], [0.54, 165, 66, 0.2], [0.66, 190, 70, 0.9], [0.78, 268, 78, 0.85], [0.9, 322, 72, 1], [1, 44, 66, 1]];
  for (const [p, h, l, k] of S) c.addColorStop(p, hsl(h + shift, 100, l, a * k));
  return c;
}

/** One soap-film bubble. o: color, alpha, strength (iridescence), fill [centre, mid, edge], seed, glints. */
function film(g, x, y, r, o, ctx) {
  const px = ctx.px, rp = r * px, col = o.color, st = o.strength ?? 1, shift = (o.seed ?? 0) * 60 - 30;
  const fa = o.fill ?? [0.15, 0.25, 0.5];
  g.save();
  g.globalAlpha *= o.alpha ?? 1;
  let gr = g.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, rgba(col, fa[0]));
  gr.addColorStop(0.68, rgba(col, fa[1]));
  gr.addColorStop(0.93, rgba(col, fa[2]));
  gr.addColorStop(1, rgba(col, fa[2] * 1.15));
  g.fillStyle = gr;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
  const down = Math.PI / 2 - ctx.rot;
  const L = LIGHT - ctx.rot;
  if (rp < 3.2) {
    g.lineWidth = Math.max(1 / px, r * 0.2);
    g.strokeStyle = rgba(lighten(col, 0.55), 0.7);
    g.stroke();
    g.restore();
    return;
  }
  // thin-film bands, concentric near the rim
  g.globalCompositeOperation = 'lighter';
  const bands = rp > 16 ? 3 : rp > 7 ? 2 : 1;
  for (let i = 0; i < bands; i++) {
    g.lineWidth = Math.max(0.9 / px, r * (0.08 - i * 0.015));
    g.strokeStyle = conic(g, x, y, down + i * 0.7, (0.42 / (1 + i * 0.9)) * st, shift + i * 28);
    g.beginPath();
    g.arc(x, y, r * (0.92 - i * 0.13), 0, TAU);
    g.stroke();
  }
  // soft bloom of the same colours
  g.lineWidth = r * 0.22;
  g.strokeStyle = conic(g, x, y, down, 0.13 * st, shift);
  g.beginPath();
  g.arc(x, y, r * 0.9, 0, TAU);
  g.stroke();
  // pooled film at the bottom
  const pool = g.createRadialGradient(x - Math.cos(L) * r * 0.1, y + r * 0.62, 0, x, y + r * 0.45, r * 0.8);
  pool.addColorStop(0, hsl(300 + shift, 100, 70, 0.12 * st));
  pool.addColorStop(1, hsl(190 + shift, 100, 70, 0));
  g.save();
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.clip();
  g.fillStyle = pool;
  g.fillRect(x - r, y - r, r * 2, r * 2);
  g.restore();
  // crisp rim: pale line plus a thin rainbow edge
  g.globalCompositeOperation = 'source-over';
  g.lineWidth = Math.max(1 / px, r * 0.03);
  g.strokeStyle = rgba(lighten(col, 0.4), 0.62);
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.stroke();
  g.lineWidth = r * 0.12;
  g.strokeStyle = rgba(col, 0.2);
  g.beginPath();
  g.arc(x, y, r * 0.9, 0, TAU);
  g.stroke();
  g.lineWidth = Math.max(1.1 / px, r * 0.022);
  g.globalCompositeOperation = 'lighter';
  g.lineWidth = Math.max(1.1 / px, r * 0.022);
  g.strokeStyle = conic(g, x, y, down, 0.95 * st, shift);
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.stroke();
  // faint glints from the art, as inner sparkle
  if (rp > 12 && o.glints) {
    g.fillStyle = 'rgba(220,250,255,.12)';
    for (const q of o.glints) {
      g.beginPath();
      g.ellipse(x + q.x, y + q.y, q.rx, q.ry, q.rot, 0, TAU);
      g.fill();
    }
  }
  // inner reflection on the far side
  g.lineCap = 'round';
  g.lineWidth = Math.max(1 / px, r * 0.05);
  g.strokeStyle = 'rgba(170,235,255,.28)';
  g.beginPath();
  g.arc(x, y, r * 0.78, L + Math.PI - 0.5, L + Math.PI + 0.5);
  g.stroke();
  if (rp > 10) {
    g.fillStyle = 'rgba(190,240,255,.22)';
    g.beginPath();
    g.arc(x - Math.cos(L) * r * 0.5, y - Math.sin(L) * r * 0.5, r * 0.04, 0, TAU);
    g.fill();
  }
  // key light: soft crescent, crisp crescent and a tiny window
  g.globalCompositeOperation = 'source-over';
  const cw = Math.max(1.3 / px, r * 0.07);
  g.lineWidth = cw * 2.8;
  g.strokeStyle = 'rgba(255,255,255,.16)';
  g.beginPath();
  g.arc(x, y, r * 0.8, L - 0.5, L + 0.5);
  g.stroke();
  g.lineWidth = cw;
  g.strokeStyle = 'rgba(255,255,255,.95)';
  g.beginPath();
  g.arc(x, y, r * 0.8, L - 0.4, L + 0.4);
  g.stroke();
  if (rp > 9) {
    g.fillStyle = '#fff';
    g.beginPath();
    g.ellipse(x + Math.cos(L) * r * 0.5, y + Math.sin(L) * r * 0.5, r * 0.1, r * 0.05, L + Math.PI / 2, 0, TAU);
    g.fill();
  }
  g.restore();
}

function ribbonPath(g, pts) {
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
}

export default {
  id: '01-iridescent-film',
  name: 'Iridescent Film',
  blurb: 'Thin translucent shells with thin-film interference bands, a crisp window highlight and a faint inner reflection. Ink-teal water, soft bokeh bubbles, hairline UI.',
  fonts: { display: 'Lato, sans-serif', ui: 'Lato, sans-serif', displayWeight: 300 },
  palette: {
    bg: '#04090f',
    text: '#e8f6f8',
    accent: '#9fe8f0',
    team: { player: PLAYER, enemy: TIER },
    swatches: [
      { name: 'ink', color: '#03070c' },
      { name: 'deep', color: '#0a2c37' },
      { name: 'teal', color: '#12616b' },
      { name: 'cyan', color: '#52e6f5' },
      { name: 'magenta', color: '#ff6fd0' },
      { name: 'gold', color: '#ffd36b' },
      { name: 'violet', color: '#9a86ff' },
      { name: 'white', color: '#f4fdff' },
    ],
  },

  background(g, d, ctx) {
    const { w, h } = ctx;
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#0d4350');
    gr.addColorStop(0.45, '#08242f');
    gr.addColorStop(1, '#03070c');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    g.save();
    g.globalCompositeOperation = 'lighter';
    // light from above-left
    const bloom = g.createRadialGradient(w * 0.2, -h * 0.1, 0, w * 0.2, -h * 0.1, Math.max(w, h) * 0.95);
    bloom.addColorStop(0, 'rgba(110,230,240,.22)');
    bloom.addColorStop(1, 'rgba(110,230,240,0)');
    g.fillStyle = bloom;
    g.fillRect(0, 0, w, h);
    g.save();
    g.rotate(0.38);
    for (let i = 0; i < 4; i++) {
      const sx = (i - 0.5) * w * 0.34, sw = w * (0.12 + 0.05 * (i % 2));
      const sh = g.createLinearGradient(sx, 0, sx + sw, 0);
      sh.addColorStop(0, 'rgba(120,235,245,0)');
      sh.addColorStop(0.5, 'rgba(120,235,245,.045)');
      sh.addColorStop(1, 'rgba(120,235,245,0)');
      g.fillStyle = sh;
      g.fillRect(sx, -h * 0.2, sw, h * 1.4);
    }
    g.restore();
    // out-of-focus bubbles: bigger ones softer, each a faint ring of film colour
    const r = ctx.rng(d.kind.length * 13 + Math.round(w));
    const n = Math.round(clamp((w * h) / 52000, 4, 22));
    for (let i = 0; i < n; i++) {
      const rad = 14 + Math.pow(r(), 2.2) * Math.min(120, w * 0.2), x = r() * w, y = r() * h;
      const blur = 1.5 + (rad / 120) * 9;
      const hue = [188, 318, 44, 262][i % 4];
      g.filter = `blur(${blur.toFixed(1)}px)`;
      const bk = g.createRadialGradient(x, y, 0, x, y, rad);
      bk.addColorStop(0, hsl(hue, 80, 65, 0.015));
      bk.addColorStop(0.75, hsl(hue, 80, 65, 0.035));
      bk.addColorStop(0.96, hsl(hue, 90, 72, 0.13));
      bk.addColorStop(1, hsl(hue, 90, 72, 0));
      g.fillStyle = bk;
      g.beginPath();
      g.arc(x, y, rad, 0, TAU);
      g.fill();
      g.filter = 'none';
      g.fillStyle = 'rgba(255,255,255,.05)';
      g.beginPath();
      g.ellipse(x - rad * 0.38, y - rad * 0.4, rad * 0.14, rad * 0.07, -0.7, 0, TAU);
      g.fill();
    }
    // distant specks
    for (let i = 0; i < (w * h) / 14000; i++) {
      g.fillStyle = `rgba(200,245,255,${0.05 + r() * 0.12})`;
      g.beginPath();
      g.arc(r() * w, r() * h, 0.6 + r() * 1.4, 0, TAU);
      g.fill();
    }
    g.restore();
    const vg = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) * 0.62);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,4,8,.55)');
    g.fillStyle = vg;
    g.fillRect(0, 0, w, h);
  },

  arena(g, a, ctx) {
    g.save();
    const inner = g.createRadialGradient(a.cx, a.cy, a.r * 0.8, a.cx, a.cy, a.r);
    inner.addColorStop(0, 'rgba(120,230,245,0)');
    inner.addColorStop(1, 'rgba(120,230,245,.08)');
    g.fillStyle = inner;
    g.beginPath();
    g.arc(a.cx, a.cy, a.r, 0, TAU);
    g.fill();
    g.globalCompositeOperation = 'lighter';
    g.lineWidth = 2;
    g.strokeStyle = conic(g, a.cx, a.cy, 0.9, 0.7, 0);
    g.beginPath();
    g.arc(a.cx, a.cy, a.r, 0, TAU);
    g.stroke();
    g.lineWidth = 12;
    g.strokeStyle = conic(g, a.cx, a.cy, 0.9, 0.07, 0);
    g.beginPath();
    g.arc(a.cx, a.cy, a.r - 6, 0, TAU);
    g.stroke();
    g.lineWidth = 1;
    g.strokeStyle = 'rgba(160,240,255,.18)';
    g.beginPath();
    g.arc(a.cx, a.cy, a.r - 22, 0, TAU);
    g.stroke();
    g.restore();
  },

  tankUnder(g, t, ctx) {
    const tint = t.team === 'player' ? PLAYER : TIER[clamp(t.tier - 1, 0, 7)];
    const R = t.extent * 1.2;
    g.save();
    g.globalCompositeOperation = 'lighter';
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, R);
    gr.addColorStop(0, rgba(tint, 0.09));
    gr.addColorStop(0.6, rgba(tint, 0.045));
    gr.addColorStop(1, rgba(tint, 0));
    g.fillStyle = gr;
    g.beginPath();
    g.arc(0, 0, R, 0, TAU);
    g.fill();
    g.restore();
  },

  bubble(g, b, ctx) {
    if (b.kind === 'free') {
      const a = 0.25 + 0.5 * (b.depth ?? 0.5);
      film(g, b.x, b.y, b.r, { color: '#9fe8f0', alpha: a, strength: 0.7, fill: [0.02, 0.05, 0.2], seed: hash(b.x, b.y) }, ctx);
      return;
    }
    const color = shellColor(b, ctx.palette);
    film(g, b.x, b.y, b.r, { color, alpha: (b.alpha ?? 1) * (b.kind === 'debris' ? 0.95 : 1), strength: b.kind === 'debris' ? 1.3 : 1.35, seed: hash(b.x, b.y), glints: b.glints }, ctx);
  },

  pickup(g, p, ctx) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    const gl = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 3.2);
    gl.addColorStop(0, rgba(p.color, 0.25));
    gl.addColorStop(1, rgba(p.color, 0));
    g.fillStyle = gl;
    g.beginPath();
    g.arc(p.x, p.y, p.r * 3.2, 0, TAU);
    g.fill();
    g.restore();
    film(g, p.x, p.y, p.r * 1.25, { color: p.color, fill: [0.16, 0.22, 0.5], strength: 1.1, seed: hash(p.x, p.y) }, ctx);
    g.save();
    g.fillStyle = rgba(lighten(p.color, 0.6), 0.9);
    g.beginPath();
    g.arc(p.x, p.y, p.r * 0.28, 0, TAU);
    g.fill();
    g.restore();
  },

  projectile(g, p, ctx) {
    const big = p.kind === 'big';
    const tr = p.trail ?? [];
    g.save();
    g.globalCompositeOperation = 'lighter';
    if (tr.length > 1) {
      // tapered ribbon of film behind the shot
      const pts = tr.concat([{ x: p.x, y: p.y, r: p.r * 0.9, a: 1 }]);
      const k = big ? 1.05 : 0.8;
      const top = pts.map((t) => [t.x - Math.sin(p.angle) * t.r * k, t.y + Math.cos(p.angle) * t.r * k]);
      const bot = pts.map((t) => [t.x + Math.sin(p.angle) * t.r * k, t.y - Math.cos(p.angle) * t.r * k]).reverse();
      const t0 = tr[0], gr = g.createLinearGradient(t0.x, t0.y, p.x, p.y);
      gr.addColorStop(0, rgba(p.color, 0));
      gr.addColorStop(1, rgba(p.color, big ? 0.5 : 0.28));
      g.fillStyle = gr;
      ribbonPath(g, top.concat(bot));
      g.closePath();
      g.fill();
      const rb = g.createLinearGradient(t0.x, t0.y, p.x, p.y);
      rb.addColorStop(0, 'rgba(255,255,255,0)');
      rb.addColorStop(0.3, hsl(188, 100, 70, 0.5));
      rb.addColorStop(0.6, hsl(48, 100, 70, 0.55));
      rb.addColorStop(1, hsl(322, 100, 75, 0.8));
      g.strokeStyle = rb;
      g.lineWidth = Math.max(1 / ctx.px, p.r * 0.05);
      ribbonPath(g, top);
      g.stroke();
      ribbonPath(g, bot.slice().reverse());
      g.stroke();
      if (big) {
        // trailing mini bubbles
        for (let i = 2; i < tr.length; i += 3) {
          const t = tr[i];
          film(g, t.x, t.y + (i % 2 ? 6 : -6), t.r * 0.28, { color: p.color, alpha: t.a, strength: 1.2, fill: [0.05, 0.1, 0.35], seed: i / 10 }, ctx);
        }
      }
    }
    const gl = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * (big ? 3.2 : 2.6));
    gl.addColorStop(0, rgba(p.color, 0.5));
    gl.addColorStop(1, rgba(p.color, 0));
    g.fillStyle = gl;
    g.beginPath();
    g.arc(p.x, p.y, p.r * (big ? 3.2 : 2.6), 0, TAU);
    g.fill();
    g.restore();
    film(g, p.x, p.y, p.r, { color: p.color, fill: [0.34, 0.4, 0.62], strength: big ? 1.7 : 1.3, seed: 0.3 }, ctx);
    g.save();
    g.globalCompositeOperation = 'lighter';
    const core = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 0.55);
    core.addColorStop(0, 'rgba(255,240,248,.85)');
    core.addColorStop(1, rgba(p.color, 0));
    g.fillStyle = core;
    g.beginPath();
    g.arc(p.x, p.y, p.r * 0.55, 0, TAU);
    g.fill();
    g.restore();
  },

  beam(g, b, ctx) {
    const dx = b.x1 - b.x0, dy = b.y1 - b.y0, len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
    const W = b.width, t = b.t, N = 90;
    const centre = [], top = [], bot = [], half = [];
    for (let i = 0; i <= N; i++) {
      const u = i / N, env = Math.pow(Math.sin(Math.PI * clamp(u * 1.0, 0, 1)), 0.35);
      const wob = (Math.sin(u * 13 + t * 3.1) * 0.12 + Math.sin(u * 5.2 - t * 2.1) * 0.1) * W * (0.25 + 0.75 * env);
      const h = (W / 2) * (0.78 + 0.16 * Math.sin(u * 9 + t * 2.4) + 0.07 * Math.sin(u * 23 - t)) * (0.7 + 0.3 * Math.min(1, u * 5));
      const cx = b.x0 + dx * u + nx * wob, cy = b.y0 + dy * u + ny * wob;
      centre.push([cx, cy]);
      top.push([cx + nx * h, cy + ny * h]);
      bot.push([cx - nx * h, cy - ny * h]);
      half.push(h);
    }
    const rainbow = (a, ph = 0) => {
      const gr = g.createLinearGradient(b.x0, b.y0, b.x1, b.y1);
      const cols = [322, 268, 190, 150, 48, 322];
      cols.forEach((h, i) => gr.addColorStop(clamp((i / 5 + ph) % 1.0001, 0, 1), hsl(h, 100, 70, a)));
      return gr;
    };
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.lineJoin = 'round';
    // soft halo
    for (const [k, a] of [[2.3, 0.05], [1.7, 0.08], [1.3, 0.1]]) {
      const pts = top.map((p, i) => [centre[i][0] + (p[0] - centre[i][0]) * k, centre[i][1] + (p[1] - centre[i][1]) * k]);
      const pb = bot.map((p, i) => [centre[i][0] + (p[0] - centre[i][0]) * k, centre[i][1] + (p[1] - centre[i][1]) * k]).reverse();
      ribbonPath(g, pts.concat(pb));
      g.closePath();
      g.fillStyle = rgba(b.color, a);
      g.fill();
    }
    // the film itself
    ribbonPath(g, top.concat(bot.slice().reverse()));
    g.closePath();
    g.fillStyle = rainbow(0.34, 0);
    g.fill();
    g.fillStyle = rgba(b.color, 0.16);
    g.fill();
    // interference fringes drifting across the ribbon
    for (let k = 0; k < 4; k++) {
      const pts = centre.map((p, i) => {
        const u = i / N, o = Math.sin(u * 6.5 + k * 1.7 + t * 1.6) * half[i] * 0.62;
        return [p[0] + nx * o, p[1] + ny * o];
      });
      g.lineWidth = 2.6 - k * 0.4;
      g.strokeStyle = rainbow(0.75 - k * 0.1, k * 0.23 + t * 0.05);
      ribbonPath(g, pts);
      g.stroke();
    }
    // rainbow edges
    for (const edge of [top, bot]) {
      g.lineWidth = 5;
      g.strokeStyle = rainbow(0.16, 0.1);
      ribbonPath(g, edge);
      g.stroke();
      g.lineWidth = 1.5;
      g.strokeStyle = rainbow(0.95, 0.05);
      ribbonPath(g, edge);
      g.stroke();
    }
    // hot core
    g.lineCap = 'round';
    g.lineWidth = W * 0.26;
    g.strokeStyle = rgba(b.color, 0.1);
    ribbonPath(g, centre);
    g.stroke();
    g.lineWidth = W * 0.07;
    g.strokeStyle = 'rgba(255,244,250,.92)';
    ribbonPath(g, centre);
    g.stroke();
    // window glints along the upper edge
    g.globalCompositeOperation = 'source-over';
    g.lineWidth = 1.6;
    g.strokeStyle = 'rgba(255,255,255,.85)';
    for (const [a0, a1] of [[0.1, 0.24], [0.42, 0.52], [0.72, 0.78]]) {
      const seg = top.slice(Math.round(a0 * N), Math.round(a1 * N)).map((p, i, arr) => {
        const j = Math.round(a0 * N) + i;
        return [p[0] - nx * half[j] * 0.35, p[1] - ny * half[j] * 0.35];
      });
      ribbonPath(g, seg);
      g.stroke();
    }
    // muzzle bloom
    g.globalCompositeOperation = 'lighter';
    const mb = g.createRadialGradient(b.x0, b.y0, 0, b.x0, b.y0, W * 1.4);
    mb.addColorStop(0, 'rgba(255,230,245,.7)');
    mb.addColorStop(1, rgba(b.color, 0));
    g.fillStyle = mb;
    g.beginPath();
    g.arc(b.x0, b.y0, W * 1.4, 0, TAU);
    g.fill();
    // sparkle motes riding the beam
    const r = ctx.rng(5);
    for (let i = 0; i < 16; i++) {
      const u = r(), o = (r() - 0.5) * W * 1.5, s = 0.8 + r() * 1.5;
      g.fillStyle = `rgba(255,255,255,${0.3 + r() * 0.6})`;
      g.beginPath();
      g.arc(b.x0 + dx * u + nx * o, b.y0 + dy * u + ny * o, s, 0, TAU);
      g.fill();
    }
    g.restore();
  },

  impact(g, i, ctx) {
    const k = i.age, fade = Math.pow(1 - k, 1.2);
    g.save();
    g.globalCompositeOperation = 'lighter';
    const ring = (rad, lw, a, start) => {
      g.lineWidth = lw;
      g.strokeStyle = conic(g, i.x, i.y, start, a, 0);
      g.beginPath();
      g.arc(i.x, i.y, rad, 0, TAU);
      g.stroke();
    };
    if (i.kind === 'beam') {
      // ripples flattened against the surface the beam hits
      const ang = i.angle;
      for (let n = 0; n < 4; n++) {
        const rad = i.r * (0.25 + 0.22 * n + k * 0.3);
        g.save();
        g.translate(i.x, i.y);
        g.rotate(ang);
        g.scale(0.55, 1);
        g.lineWidth = 2.4 - n * 0.4;
        g.strokeStyle = conic(g, 0, 0, n * 0.8, (0.85 - n * 0.16) * fade + 0.1, n * 30);
        g.beginPath();
        g.arc(0, 0, rad, 0, TAU);
        g.stroke();
        g.restore();
      }
      const core = g.createRadialGradient(i.x, i.y, 0, i.x, i.y, i.r * 0.7);
      core.addColorStop(0, 'rgba(255,240,250,.95)');
      core.addColorStop(0.3, rgba(i.color, 0.55));
      core.addColorStop(1, rgba(i.color, 0));
      g.fillStyle = core;
      g.beginPath();
      g.arc(i.x, i.y, i.r * 0.7, 0, TAU);
      g.fill();
      g.strokeStyle = 'rgba(255,255,255,.7)';
      g.lineWidth = 1.2;
      for (let n = 0; n < 9; n++) {
        const a = ang + Math.PI + (n - 4) * 0.34, l0 = i.r * 0.3, l1 = i.r * (0.62 + 0.18 * ((n * 7) % 3));
        g.beginPath();
        g.moveTo(i.x + Math.cos(a) * l0, i.y + Math.sin(a) * l0);
        g.lineTo(i.x + Math.cos(a) * l1, i.y + Math.sin(a) * l1);
        g.stroke();
      }
      g.restore();
      return;
    }
    const big = i.kind === 'burst';
    const flash = g.createRadialGradient(i.x, i.y, 0, i.x, i.y, i.r * (0.5 + k * 0.5));
    flash.addColorStop(0, `rgba(255,248,252,${0.95 * fade})`);
    flash.addColorStop(0.35, rgba(i.color, 0.5 * fade));
    flash.addColorStop(1, rgba(i.color, 0));
    g.fillStyle = flash;
    g.beginPath();
    g.arc(i.x, i.y, i.r * (0.5 + k * 0.5), 0, TAU);
    g.fill();
    ring(i.r * (0.3 + k * 0.8), big ? 3 : 2, 0.95 * fade, 0.4);
    if (big) {
      ring(i.r * (0.18 + k * 0.5), 2, 0.7 * fade, 1.7);
      ring(i.r * (0.5 + k * 0.95), 1.3, 0.5 * fade, 2.9);
    }
    g.strokeStyle = `rgba(255,255,255,${0.75 * fade})`;
    g.lineWidth = big ? 1.6 : 1.2;
    const rays = big ? 10 : 7;
    for (let n = 0; n < rays; n++) {
      const a = (n / rays) * TAU + 0.2, l0 = i.r * (0.3 + k * 0.5), l1 = l0 + i.r * (0.08 + 0.07 * ((n * 5) % 3));
      g.beginPath();
      g.moveTo(i.x + Math.cos(a) * l0, i.y + Math.sin(a) * l0);
      g.lineTo(i.x + Math.cos(a) * l1, i.y + Math.sin(a) * l1);
      g.stroke();
    }
    g.restore();
  },

  particle(g, p, ctx) {
    const h = hash(p.x, p.y);
    const hue = h < 0.3 ? 190 : h < 0.55 ? 322 : h < 0.75 ? 44 : 268;
    const tw = 0.55 + 0.45 * Math.sin(h * 40 + p.age * 9);
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha *= p.alpha;
    const R = p.r * 1.8;
    const gl = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, R * 2.4);
    gl.addColorStop(0, hsl(hue, 100, 75, 0.45 * tw));
    gl.addColorStop(1, hsl(hue, 100, 75, 0));
    g.fillStyle = gl;
    g.beginPath();
    g.arc(p.x, p.y, R * 2.4, 0, TAU);
    g.fill();
    g.lineWidth = 0.9;
    g.strokeStyle = hsl(hue, 100, 78, 0.8);
    g.beginPath();
    g.arc(p.x, p.y, R, 0, TAU);
    g.stroke();
    g.fillStyle = `rgba(255,255,255,${0.7 + 0.3 * tw})`;
    g.beginPath();
    g.arc(p.x - R * 0.3, p.y - R * 0.3, Math.max(0.6, R * 0.28), 0, TAU);
    g.fill();
    if (p.r > 1.9) {
      g.strokeStyle = `rgba(255,255,255,${0.55 * tw})`;
      g.lineWidth = 0.8;
      g.beginPath();
      g.moveTo(p.x - R * 2.2, p.y);
      g.lineTo(p.x + R * 2.2, p.y);
      g.moveTo(p.x, p.y - R * 2.2);
      g.lineTo(p.x, p.y + R * 2.2);
      g.stroke();
    }
    g.restore();
  },

  pop(g, p, ctx) {
    const k = p.age, fade = 1 - k;
    g.save();
    g.globalCompositeOperation = 'lighter';
    const R = p.r * (1.1 + k * 1.6);
    g.lineWidth = 1.5;
    g.strokeStyle = conic(g, p.x, p.y, 0.5, 0.8 * fade, 0);
    g.setLineDash([R * 0.5, R * 0.25]);
    g.beginPath();
    g.arc(p.x, p.y, R, 0, TAU);
    g.stroke();
    g.setLineDash([]);
    for (let n = 0; n < 10; n++) {
      const a = (n / 10) * TAU + 0.3, d = R * (1.2 + k * 0.9);
      const hue = [190, 322, 44][n % 3];
      g.fillStyle = hsl(hue, 100, 78, 0.85 * fade);
      g.beginPath();
      g.arc(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, 1.2 + (n % 2) * 0.6, 0, TAU);
      g.fill();
    }
    g.restore();
  },

  hud(g, h, ctx) {
    const { w, h: H } = ctx, F = ctx.fonts.ui, T = 'rgba(232,246,248,';
    const hair = (x, y, ww, hh, r, fillA = 0.035) => {
      g.beginPath();
      g.roundRect(x, y, ww, hh, r);
      g.fillStyle = `rgba(200,245,255,${fillA})`;
      g.fill();
      g.strokeStyle = 'rgba(200,245,255,.26)';
      g.lineWidth = 1;
      g.stroke();
    };
    const rainbowBar = (x, y, ww, hh, frac) => {
      const gr = g.createLinearGradient(x, 0, x + ww, 0);
      gr.addColorStop(0, hsl(322, 100, 72, 0.95));
      gr.addColorStop(0.4, hsl(268, 100, 78, 0.95));
      gr.addColorStop(0.7, hsl(190, 100, 70, 0.95));
      gr.addColorStop(1, hsl(48, 100, 72, 0.95));
      g.fillStyle = 'rgba(200,245,255,.12)';
      g.fillRect(x, y, ww, hh);
      g.fillStyle = gr;
      g.fillRect(x, y, ww * frac, hh);
      g.save();
      g.globalCompositeOperation = 'lighter';
      const hd = g.createRadialGradient(x + ww * frac, y + hh / 2, 0, x + ww * frac, y + hh / 2, 10);
      hd.addColorStop(0, 'rgba(255,255,255,.8)');
      hd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = hd;
      g.fillRect(x + ww * frac - 10, y - 8, 20, hh + 16);
      g.restore();
    };
    // minimap: hairline frame with corner ticks
    const m = h.minimap;
    hair(24, 24, m.w, m.h, 14);
    g.strokeStyle = 'rgba(200,245,255,.5)';
    g.lineWidth = 1.5;
    for (const [cx, cy, sx, sy] of [[24, 24, 1, 1], [24 + m.w, 24, -1, 1], [24, 24 + m.h, 1, -1], [24 + m.w, 24 + m.h, -1, -1]]) {
      g.beginPath();
      g.moveTo(cx + sx * 7, cy + sy * 20);
      g.lineTo(cx + sx * 7, cy + sy * 7);
      g.lineTo(cx + sx * 20, cy + sy * 7);
      g.stroke();
    }
    for (const d of m.dots) {
      const x = 40 + d.x * (m.w - 32), y = 40 + d.y * (m.h - 32);
      const c = d.team === 'player' ? PLAYER : '#ff8fd6';
      g.fillStyle = rgba(c, 0.25);
      g.beginPath();
      g.arc(x, y, 7, 0, TAU);
      g.fill();
      g.strokeStyle = rgba(c, 0.9);
      g.lineWidth = 1.2;
      g.beginPath();
      g.arc(x, y, 3.2, 0, TAU);
      g.stroke();
    }
    // level and experience
    ctx.util.text(g, h.level, w - 262, 52, { font: F, size: 21, weight: 300, color: `${T}.95)`, spacing: 4 });
    rainbowBar(w - 188, 44, 164, 3, h.xp);
    ctx.util.text(g, 'XP', w - 24, 36, { font: F, size: 10, weight: 400, color: `${T}.5)`, spacing: 2, align: 'right' });
    // bottom plate
    hair(24, H - 82, w - 48, 58, 14, 0.03);
    ctx.util.text(g, h.name.toUpperCase(), 46, H - 52, { font: F, size: 14, weight: 400, color: `${T}.92)`, spacing: 3 });
    ctx.util.text(g, h.left.toUpperCase(), w - 46, H - 52, { font: F, size: 12, weight: 400, color: `${T}.65)`, align: 'right', spacing: 2.4 });
    rainbowBar(46, H - 38, w - 92, 3, h.hp);
  },

  menuTitle(g, m, ctx) {
    g.save();
    g.font = `300 ${m.size + 8}px ${ctx.fonts.display}`;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.letterSpacing = '5px';
    const y = m.cy + 22;
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = 'rgba(255,90,210,.5)';
    g.fillText(m.title, m.cx - 1.4, y + 0.3);
    g.fillStyle = 'rgba(70,235,255,.55)';
    g.fillText(m.title, m.cx + 1.4, y - 0.3);
    g.globalCompositeOperation = 'source-over';
    g.shadowColor = 'rgba(120,235,250,.55)';
    g.shadowBlur = 18;
    g.fillStyle = 'rgba(248,254,255,.96)';
    g.fillText(m.title, m.cx, y);
    g.restore();
    g.save();
    const gr = g.createLinearGradient(m.cx - 70, 0, m.cx + 70, 0);
    gr.addColorStop(0, 'rgba(255,111,208,0)');
    gr.addColorStop(0.3, 'rgba(255,111,208,.7)');
    gr.addColorStop(0.5, 'rgba(82,230,245,.8)');
    gr.addColorStop(0.7, 'rgba(255,211,107,.7)');
    gr.addColorStop(1, 'rgba(255,211,107,0)');
    g.fillStyle = gr;
    g.fillRect(m.cx - 70, y + 30, 140, 1);
    g.restore();
  },

  menuButton(g, it, ctx) {
    const { cx, cy, w, h } = it, hov = !!it.hovered;
    g.save();
    if (hov) {
      g.shadowColor = 'rgba(110,235,250,.55)';
      g.shadowBlur = 16;
    }
    g.beginPath();
    g.ellipse(cx, cy, w / 2, h / 2, 0, 0, TAU);
    const gr = g.createRadialGradient(cx - w * 0.12, cy - h * 0.2, 0, cx, cy, w * 0.6);
    gr.addColorStop(0, `rgba(210,250,255,${hov ? 0.24 : it.primary ? 0.16 : 0.1})`);
    gr.addColorStop(1, `rgba(120,225,240,${hov ? 0.08 : 0.03})`);
    g.fillStyle = gr;
    g.fill();
    g.restore();
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.lineWidth = it.primary ? 1.4 : 1.1;
    g.strokeStyle = conic(g, cx, cy, 1.2, hov ? 0.95 : 0.6, 0);
    g.beginPath();
    g.ellipse(cx, cy, w / 2, h / 2, 0, 0, TAU);
    g.stroke();
    g.restore();
    // window highlight on the orb
    g.save();
    g.lineCap = 'round';
    g.lineWidth = it.primary ? 3 : 1.8;
    g.strokeStyle = 'rgba(255,255,255,.7)';
    g.beginPath();
    g.ellipse(cx, cy, w / 2 - 6, h / 2 - 5, 0, Math.PI * 1.06, Math.PI * 1.34);
    g.stroke();
    g.restore();
    const col = 'rgba(238,252,255,.95)';
    if (it.primary) {
      g.save();
      g.lineJoin = 'round';
      g.lineWidth = 2.2;
      g.strokeStyle = col;
      g.fillStyle = 'rgba(238,252,255,.12)';
      g.shadowColor = 'rgba(120,235,250,.8)';
      g.shadowBlur = 8;
      const s = it.iconSize / 2;
      g.beginPath();
      g.moveTo(cx - s * 0.35, cy - s * 0.62);
      g.lineTo(cx + s * 0.68, cy);
      g.lineTo(cx - s * 0.35, cy + s * 0.62);
      g.closePath();
      g.fill();
      g.stroke();
      g.restore();
    } else {
      ctx.util.icon(g, it.icon, cx, cy, it.iconSize, col, 1.4);
    }
    if (hov) {
      ctx.util.text(g, it.label.toUpperCase(), cx, cy + h / 2 + 22, { font: ctx.fonts.ui, size: 9, weight: 400, color: 'rgba(232,246,248,.8)', align: 'center', spacing: 2.6 });
    }
  },
};
