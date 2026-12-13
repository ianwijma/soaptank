// Style 6: Abyss Glow. Deep-sea bioluminescence: a near-black blue-violet abyss with drifting marine snow and
// faint light shafts. Bubbles are dark jelly membranes lit from inside by pulsing cores and luminous edges
// (aqua for the player, warm orange to violet for enemies). Hits release plankton sparks; the beam is a living
// tendril of light with branching filaments.
import { mix, lighten, hueOf, rgba, hsl, clamp, lerp, TAU } from '../lib/util.js';

const LIGHT = -2.3;
const VOID = '#04061a';
const AQUA = '#37f0e0';
const VIOLET = '#9a7bff';
const MAGENTA = '#ff5fb0';
const AMBER = '#ffb15a';
const PLAYER = AQUA;
const TIER = ['#ffd36b', '#ffa23f', '#ff7a45', '#ff5f7e', '#e45bd0', '#b46bff', '#8a7bff', '#d9c2ff'];

const hash = (a, b) => {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

function tintFor(b) {
  const n = parseInt(b.base.slice(1), 16);
  const lum = (0.3 * ((n >> 16) & 255) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255)) / 255;
  const h = hueOf(b.base);
  const tint = b.team === 'player' ? PLAYER : b.team === 'enemy' ? TIER[clamp(b.tier - 1, 0, 7)] : null;
  if (!tint) return '#8fdcff';
  if (h > 150 && h < 260) return mix(tint, '#0a0a30', clamp(0.55 - lum, 0, 0.5) * 0.7);
  return '#ffe08a';
}

function glow(g, x, y, r, color, a, inner = 0) {
  const gr = g.createRadialGradient(x, y, inner, x, y, r);
  gr.addColorStop(0, rgba(color, a));
  gr.addColorStop(0.45, rgba(color, a * 0.35));
  gr.addColorStop(1, rgba(color, 0));
  g.fillStyle = gr;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
}

/** A jelly bubble: dark translucent body, bright fresnel edge, pulsing inner core, soft highlight. */
function jelly(g, x, y, r, color, ctx, o = {}) {
  const px = ctx.px, rp = r * px, L = LIGHT - ctx.rot;
  const ph = o.phase ?? hash(x, y);
  const pulse = 0.82 + 0.18 * Math.sin(ctx.t * 2.1 + ph * 6.3);
  g.save();
  if (o.alpha != null) g.globalAlpha *= o.alpha;
  const dark = mix(color, '#04061a', 0.8);
  const body = g.createRadialGradient(x, y, 0, x, y, r);
  body.addColorStop(0, rgba(mix(color, '#04061a', 0.55), 0.78));
  body.addColorStop(0.7, rgba(dark, 0.74));
  body.addColorStop(1, rgba(mix(color, '#04061a', 0.4), 0.85));
  g.fillStyle = body;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
  g.globalCompositeOperation = 'lighter';
  if (rp < 4) {
    g.lineWidth = Math.max(1 / px, r * 0.35);
    g.strokeStyle = rgba(lighten(color, 0.3), 0.8);
    g.beginPath();
    g.arc(x, y, r * 0.8, 0, TAU);
    g.stroke();
    g.restore();
    return;
  }
  // inner pulsing core, slightly off-centre like an organ
  const cx = x - Math.cos(L) * r * 0.12, cy = y - Math.sin(L) * r * 0.12;
  const core = g.createRadialGradient(cx, cy, 0, cx, cy, r * 0.85 * pulse);
  core.addColorStop(0, rgba(lighten(color, 0.65), 1 * pulse));
  core.addColorStop(0.4, rgba(color, 0.6 * pulse));
  core.addColorStop(1, rgba(color, 0));
  g.fillStyle = core;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
  // fresnel edge: glow gathers toward the rim
  const edge = g.createRadialGradient(x, y, r * 0.62, x, y, r);
  edge.addColorStop(0, rgba(color, 0));
  edge.addColorStop(0.85, rgba(color, 0.32));
  edge.addColorStop(1, rgba(lighten(color, 0.3), 0.6));
  g.fillStyle = edge;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
  // glints from the art become faint organelles
  if (rp > 14 && o.glints) {
    g.fillStyle = rgba(lighten(color, 0.5), 0.2 * pulse);
    for (const q of o.glints) {
      g.beginPath();
      g.ellipse(x + q.x, y + q.y, q.rx, q.ry, q.rot, 0, TAU);
      g.fill();
    }
  }
  // luminous rim, outer halo, inner membrane line
  g.lineWidth = Math.max(1.1 / px, r * 0.05);
  g.strokeStyle = rgba(lighten(color, 0.35), 0.95);
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.stroke();
  if (rp > 8) {
    g.lineWidth = r * 0.22;
    g.strokeStyle = rgba(color, 0.11);
    g.beginPath();
    g.arc(x, y, r * 1.03, 0, TAU);
    g.stroke();
    g.lineWidth = Math.max(0.8 / px, r * 0.02);
    g.strokeStyle = rgba(lighten(color, 0.3), 0.32);
    g.beginPath();
    g.arc(x, y, r * 0.82, 0, TAU);
    g.stroke();
    // soft highlight on the membrane
    g.lineCap = 'round';
    g.lineWidth = Math.max(1.2 / px, r * 0.07);
    g.strokeStyle = 'rgba(235,252,255,.55)';
    g.beginPath();
    g.arc(x, y, r * 0.78, L - 0.4, L + 0.4);
    g.stroke();
    g.lineWidth = r * 0.18;
    g.strokeStyle = 'rgba(200,240,255,.08)';
    g.beginPath();
    g.arc(x, y, r * 0.74, L - 0.55, L + 0.55);
    g.stroke();
    if (rp > 16) {
      g.fillStyle = 'rgba(235,252,255,.75)';
      g.beginPath();
      g.arc(x + Math.cos(L) * r * 0.55, y + Math.sin(L) * r * 0.55, r * 0.045, 0, TAU);
      g.fill();
    }
  }
  g.restore();
}

/** Jittered lightning-ish filament with optional branches; every stroke is additive. */
function filament(g, x, y, ang, len, width, rnd, cols, depth, t) {
  const n = Math.max(5, Math.round(len / 7));
  const pts = [[x, y]];
  let a = ang;
  const step = len / n;
  for (let i = 1; i <= n; i++) {
    a += (rnd() - 0.5) * 0.9 + Math.sin(t * 3 + i * 0.7) * 0.06;
    const last = pts[i - 1];
    pts.push([last[0] + Math.cos(a) * step, last[1] + Math.sin(a) * step]);
  }
  const path = () => {
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
  };
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const [k, al, col] of [[5, 0.07, cols[0]], [2.4, 0.2, cols[0]], [1, 0.95, cols[1]]]) {
    g.lineWidth = Math.max(0.8, width * k);
    g.strokeStyle = rgba(col, al);
    path();
    g.stroke();
  }
  const tip = pts[pts.length - 1];
  glow(g, tip[0], tip[1], width * 5 + 3, cols[0], 0.7);
  g.fillStyle = 'rgba(255,255,255,.9)';
  g.beginPath();
  g.arc(tip[0], tip[1], Math.max(1, width * 0.9), 0, TAU);
  g.fill();
  if (depth > 0) {
    const nb = depth > 1 ? 3 : 2;
    for (let j = 0; j < nb; j++) {
      const idx = 1 + Math.floor(rnd() * (n - 2));
      const side = rnd() < 0.5 ? -1 : 1;
      filament(g, pts[idx][0], pts[idx][1], ang + side * (0.5 + rnd() * 0.7), len * (0.35 + rnd() * 0.25), width * 0.7, rnd, cols, depth - 1, t);
    }
  }
}

export default {
  id: '06-abyss-glow',
  name: 'Abyss Glow',
  blurb: 'Deep-sea bioluminescence. Near-black violet water with marine snow and faint light shafts; jelly bubbles lit from inside by pulsing cores and luminous rims. Minimal, softly glowing UI.',
  fonts: { display: 'Lato, sans-serif', ui: 'Lato, sans-serif', displayWeight: 300 },
  palette: {
    bg: VOID,
    text: '#dff1ff',
    accent: '#5ff0e4',
    team: { player: PLAYER, enemy: TIER },
    swatches: [
      { name: 'abyss', color: VOID },
      { name: 'deep', color: '#14144a' },
      { name: 'violet', color: VIOLET },
      { name: 'aqua', color: AQUA },
      { name: 'amber', color: AMBER },
      { name: 'magenta', color: MAGENTA },
      { name: 'plankton', color: '#bff8ff' },
      { name: 'white', color: '#f2fdff' },
    ],
  },

  background(g, d, ctx) {
    const { w, h } = ctx;
    const r = ctx.rng(d.kind.length * 11 + Math.round(w));
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#0d1140');
    gr.addColorStop(0.5, '#070a2a');
    gr.addColorStop(1, '#020310');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    g.save();
    g.globalCompositeOperation = 'lighter';
    // out-of-focus bioluminescent clouds far away
    const m = Math.max(w, h);
    for (let i = 0; i < 4; i++) {
      const x = r() * w, y = h * (0.35 + r() * 0.65), rad = m * (0.25 + r() * 0.3);
      glow(g, x, y, rad, i % 2 ? '#2b3fe0' : '#16a3b8', 0.07);
    }
    // faint light shafts from above
    g.save();
    g.rotate(0.28);
    for (let i = 0; i < 5; i++) {
      const sx = (i - 1) * w * 0.3 + r() * 60, sw = w * (0.1 + 0.06 * r());
      const sh = g.createLinearGradient(sx, 0, sx + sw, 0);
      sh.addColorStop(0, 'rgba(120,140,255,0)');
      sh.addColorStop(0.5, 'rgba(120,150,255,.05)');
      sh.addColorStop(1, 'rgba(120,140,255,0)');
      g.fillStyle = sh;
      const sv = g.createLinearGradient(0, -h * 0.2, 0, h * 0.9);
      g.fillRect(sx, -h * 0.3, sw, h * 1.6);
      void sv;
    }
    g.restore();
    if (d.kind === 'menu') {
      // hanging bioluminescent threads and a big faint bell
      glow(g, w * 0.5, h * 0.98, w * 0.55, '#3a46ff', 0.14);
      for (let i = 0; i < 9; i++) {
        const x0 = w * (0.06 + 0.11 * i) + r() * 20, top = h * (0.62 + r() * 0.2), len = h * (0.15 + r() * 0.2);
        const col = i % 3 ? '#37f0e0' : '#9a7bff';
        g.lineWidth = 1.3;
        g.strokeStyle = rgba(col, 0.28);
        g.beginPath();
        for (let s = 0; s <= 24; s++) {
          const y = top + (s / 24) * len, x = x0 + Math.sin(s * 0.5 + i) * 7;
          s ? g.lineTo(x, y) : g.moveTo(x, y);
        }
        g.stroke();
        for (let s = 0; s < 6; s++) {
          const yy = top + (s / 5) * len;
          glow(g, x0 + Math.sin((s / 5) * 24 * 0.5 + i) * 7, yy, 4 + r() * 4, col, 0.55);
        }
      }
    }
    // marine snow: soft far flakes, then crisp near ones with a short drift streak
    for (let i = 0; i < Math.round((w * h) / 2600); i++) {
      const x = r() * w, y = r() * h, z = r();
      const s = 0.5 + z * z * 2.1;
      g.fillStyle = `rgba(170,205,255,${0.06 + z * 0.3})`;
      g.beginPath();
      g.arc(x, y, s, 0, TAU);
      g.fill();
      if (z > 0.8) {
        g.strokeStyle = 'rgba(170,205,255,.12)';
        g.lineWidth = s * 0.7;
        g.beginPath();
        g.moveTo(x, y - s * 3);
        g.lineTo(x - s, y - s * 9);
        g.stroke();
      }
    }
    for (let i = 0; i < Math.round((w * h) / 30000); i++) {
      const x = r() * w, y = r() * h;
      glow(g, x, y, 5 + r() * 6, i % 3 ? '#8fb4ff' : '#5ff0e4', 0.1 + r() * 0.1);
    }
    g.restore();
    const vg = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) * 0.6);
    vg.addColorStop(0, 'rgba(0,0,10,0)');
    vg.addColorStop(1, 'rgba(0,0,8,.6)');
    g.fillStyle = vg;
    g.fillRect(0, 0, w, h);
  },

  arena(g, a, ctx) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    const inner = g.createRadialGradient(a.cx, a.cy, a.r * 0.82, a.cx, a.cy, a.r);
    inner.addColorStop(0, 'rgba(110,100,255,0)');
    inner.addColorStop(1, 'rgba(110,100,255,.16)');
    g.fillStyle = inner;
    g.beginPath();
    g.arc(a.cx, a.cy, a.r, 0, TAU);
    g.fill();
    g.lineWidth = 16;
    g.strokeStyle = 'rgba(80,120,255,.07)';
    g.beginPath();
    g.arc(a.cx, a.cy, a.r - 4, 0, TAU);
    g.stroke();
    g.lineWidth = 2;
    g.strokeStyle = 'rgba(120,240,255,.6)';
    g.beginPath();
    g.arc(a.cx, a.cy, a.r, 0, TAU);
    g.stroke();
    // little glowing nodes along the wall
    for (let i = 0; i < 60; i++) {
      const ang = Math.PI * 0.7 + (i / 60) * Math.PI * 0.6 + (hash(i, 1) - 0.5) * 0.02;
      const x = a.cx + Math.cos(ang) * a.r, y = a.cy + Math.sin(ang) * a.r;
      glow(g, x, y, 5 + hash(i, 2) * 6, i % 4 ? '#5ff0e4' : '#9a7bff', 0.3 + 0.3 * hash(i, 3));
    }
    for (let i = 0; i < 60; i++) {
      const ang = -Math.PI * 0.3 + (i / 60) * Math.PI * 0.6;
      const x = a.cx + Math.cos(ang) * a.r, y = a.cy + Math.sin(ang) * a.r;
      glow(g, x, y, 5 + hash(i, 5) * 6, i % 4 ? '#5ff0e4' : '#9a7bff', 0.3 + 0.3 * hash(i, 6));
    }
    g.restore();
  },

  tankUnder(g, t, ctx) {
    const tint = t.team === 'player' ? PLAYER : TIER[clamp(t.tier - 1, 0, 7)];
    g.save();
    g.globalCompositeOperation = 'lighter';
    glow(g, 0, 0, t.extent * 1.35, tint, 0.13);
    g.restore();
  },

  bubble(g, b, ctx) {
    if (b.kind === 'free') {
      const a = 0.18 + 0.5 * (b.depth ?? 0.5);
      g.save();
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha *= a;
      g.fillStyle = 'rgba(120,200,255,.06)';
      g.beginPath();
      g.arc(b.x, b.y, b.r, 0, TAU);
      g.fill();
      g.lineWidth = Math.max(0.8 / ctx.px, b.r * 0.13);
      g.strokeStyle = 'rgba(130,230,255,.85)';
      g.stroke();
      if (b.r * ctx.px > 3.5) glow(g, b.x, b.y, b.r * 0.55, '#5ff0e4', 0.5);
      g.restore();
      return;
    }
    jelly(g, b.x, b.y, b.r, tintFor(b), ctx, { alpha: b.alpha, glints: b.glints });
  },

  pickup(g, p, ctx) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    glow(g, p.x, p.y, p.r * 4, p.color, 0.35);
    // orbiting spores
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + ctx.t * 0.8, d = p.r * 2.1;
      glow(g, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d * 0.8, p.r * 0.5, p.color, 0.9);
    }
    g.restore();
    jelly(g, p.x, p.y, p.r * 1.2, p.color, ctx, { phase: hash(p.x, p.y) });
    g.save();
    g.globalCompositeOperation = 'lighter';
    glow(g, p.x, p.y, p.r * 0.7, '#ffffff', 0.9);
    g.restore();
  },

  projectile(g, p, ctx) {
    const big = p.kind === 'big';
    const tr = p.trail ?? [];
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.lineCap = 'round';
    if (tr.length > 1) {
      const pts = tr.concat([{ x: p.x, y: p.y, r: p.r, a: 1 }]);
      const t0 = tr[0];
      for (const [k, al] of [[2.4, 0.08], [1.3, 0.18], [0.55, 0.5]]) {
        const top = pts.map((t) => [t.x - Math.sin(p.angle) * t.r * k, t.y + Math.cos(p.angle) * t.r * k]);
        const bot = pts.map((t) => [t.x + Math.sin(p.angle) * t.r * k, t.y - Math.cos(p.angle) * t.r * k]).reverse();
        const gr = g.createLinearGradient(t0.x, t0.y, p.x, p.y);
        gr.addColorStop(0, rgba(p.color, 0));
        gr.addColorStop(1, rgba(p.color, al * (big ? 1.2 : 1)));
        g.fillStyle = gr;
        g.beginPath();
        top.concat(bot).forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])));
        g.closePath();
        g.fill();
      }
      // plankton shed from the tail
      const rr = ctx.rng(Math.round(p.x * 3 + p.y));
      for (let i = 0; i < (big ? 14 : 6); i++) {
        const t = pts[Math.floor(rr() * (pts.length - 1))];
        glow(g, t.x + (rr() - 0.5) * p.r * 2.4, t.y + (rr() - 0.5) * p.r * 2.4, 1.6 + rr() * 2.4, rr() < 0.5 ? p.color : '#bff8ff', 0.9);
      }
    }
    glow(g, p.x, p.y, p.r * (big ? 3.8 : 3), p.color, 0.5);
    g.restore();
    jelly(g, p.x, p.y, p.r, p.color, ctx, { phase: 0.3 });
    g.save();
    g.globalCompositeOperation = 'lighter';
    glow(g, p.x, p.y, p.r * 0.75, '#ffffff', 0.95);
    g.restore();
  },

  beam(g, b, ctx) {
    const dx = b.x1 - b.x0, dy = b.y1 - b.y0, len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
    const W = b.width, t = b.t, N = 70;
    const centre = [];
    for (let i = 0; i <= N; i++) {
      const u = i / N, env = Math.sin(Math.PI * clamp(u * 1.02, 0, 1)) ** 0.6;
      const noise = (hash(i, 1.3) - 0.5) * 1.1 + Math.sin(u * 17 + t * 3.4) * 0.45 + Math.sin(u * 7 - t * 2.1) * 0.5;
      const o = noise * W * 0.5 * env;
      centre.push([b.x0 + dx * u + nx * o, b.y0 + dy * u + ny * o]);
    }
    const path = (pts) => {
      g.beginPath();
      pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
    };
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.lineCap = 'round';
    g.lineJoin = 'round';
    // layered glow
    for (const [k, a, c] of [[3.4, 0.06, '#3a5cff'], [2.1, 0.1, '#37f0e0'], [1.2, 0.2, '#37f0e0']]) {
      g.lineWidth = W * k * 0.5;
      g.strokeStyle = rgba(c, a);
      path(centre);
      g.stroke();
    }
    // braided strands twining around the spine
    for (const [ph, col] of [[0, '#b48cff'], [Math.PI, '#ff8fd6'], [Math.PI / 2, '#7ffcf0']]) {
      const strand = centre.map((p, i) => {
        const u = i / N, o = Math.sin(u * 15 + t * 4 + ph) * W * 0.32 * Math.sin(Math.PI * clamp(u, 0, 1)) ** 0.5;
        return [p[0] + nx * o, p[1] + ny * o];
      });
      g.lineWidth = 2;
      g.strokeStyle = rgba(col, 0.85);
      path(strand);
      g.stroke();
    }
    g.lineWidth = W * 0.3;
    g.strokeStyle = 'rgba(127,252,240,.8)';
    path(centre);
    g.stroke();
    g.lineWidth = W * 0.1;
    g.strokeStyle = 'rgba(255,255,255,.98)';
    path(centre);
    g.stroke();
    // branching filaments
    const rnd = ctx.rng(77);
    const base = Math.atan2(dy, dx);
    for (let j = 0; j < 9; j++) {
      const idx = 6 + Math.floor(rnd() * (N - 14)), p = centre[idx];
      const side = j % 2 ? 1 : -1;
      filament(g, p[0], p[1], base + side * (0.45 + rnd() * 0.65), 34 + rnd() * 40, 1.5, rnd, j % 3 ? ['#9a7bff', '#e6dcff'] : ['#37f0e0', '#e0ffff'], 1, t);
    }
    // beads of light travelling along it
    for (let i = 0; i < 14; i++) {
      const u = (i / 14 + t * 0.12) % 1, p = centre[Math.round(u * N)];
      glow(g, p[0], p[1], 5 + hash(i, 7) * 5, i % 2 ? '#7ffcf0' : '#d9c8ff', 0.9);
    }
    // source flare
    glow(g, b.x0, b.y0, W * 2.6, '#7ffcf0', 0.8);
    glow(g, b.x0, b.y0, W * 1.1, '#ffffff', 0.9);
    g.restore();
  },

  impact(g, i, ctx) {
    const k = i.age, fade = Math.pow(1 - k, 1.1);
    const rnd = ctx.rng(Math.round(i.x * 7 + i.y * 13));
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.lineCap = 'round';
    if (i.kind === 'beam') {
      const ang = i.angle + Math.PI;
      glow(g, i.x, i.y, i.r * 1.1, '#37f0e0', 0.5);
      glow(g, i.x, i.y, i.r * 0.5, '#ffffff', 0.9);
      for (let n = 0; n < 8; n++) {
        const a = ang + (n - 3.5) * 0.4 + (rnd() - 0.5) * 0.2;
        filament(g, i.x, i.y, a, i.r * (0.7 + rnd() * 0.6), 1.8, rnd, n % 2 ? ['#9a7bff', '#ffffff'] : ['#37f0e0', '#e0ffff'], 1, ctx.t);
      }
      for (let n = 0; n < 22; n++) {
        const a = ang + (rnd() - 0.5) * 3, d = 8 + rnd() * i.r * 1.4;
        glow(g, i.x + Math.cos(a) * d, i.y + Math.sin(a) * d, 2 + rnd() * 3, ['#7ffcf0', '#b48cff', '#ff8fd6', '#ffd27a'][n % 4], 0.9);
      }
      g.restore();
      return;
    }
    const big = i.kind === 'burst';
    const R = i.r * (0.5 + k * 0.7) * 1.35;
    const flash = g.createRadialGradient(i.x, i.y, 0, i.x, i.y, R);
    flash.addColorStop(0, `rgba(255,250,255,${0.95 * fade})`);
    flash.addColorStop(0.25, rgba(i.color, 0.6 * fade));
    flash.addColorStop(1, rgba(i.color, 0));
    g.fillStyle = flash;
    g.beginPath();
    g.arc(i.x, i.y, R, 0, TAU);
    g.fill();
    // glowing shock rings
    for (const [s, a, c] of big ? [[0.8, 0.7, '#37f0e0'], [0.52, 0.5, '#b48cff'], [1.1, 0.35, '#7ffcf0']] : [[0.75, 0.7, '#37f0e0'], [0.48, 0.45, '#b48cff']]) {
      g.lineWidth = 1.8;
      g.strokeStyle = rgba(c, a * fade);
      g.beginPath();
      g.arc(i.x, i.y, R * s * (0.6 + k * 0.6), 0, TAU);
      g.stroke();
    }
    // curling tendrils with bright beads
    const nT = big ? 16 : 10;
    for (let n = 0; n < nT; n++) {
      const a = (n / nT) * TAU + 0.3 + (rnd() - 0.5) * 0.2, l0 = R * 0.18, l1 = R * (0.62 + 0.5 * rnd()) * (0.5 + k);
      const bend = (rnd() - 0.5) * 0.9;
      const mx = i.x + Math.cos(a + bend * 0.5) * (l0 + l1) * 0.5, my = i.y + Math.sin(a + bend * 0.5) * (l0 + l1) * 0.5;
      const ex = i.x + Math.cos(a + bend) * l1, ey = i.y + Math.sin(a + bend) * l1;
      const lg = g.createLinearGradient(i.x, i.y, ex, ey);
      lg.addColorStop(0, `rgba(255,255,255,${0.9 * fade})`);
      lg.addColorStop(1, rgba(n % 2 ? '#37f0e0' : '#b48cff', 0.1 * fade));
      g.strokeStyle = lg;
      g.lineWidth = n % 3 ? 1.6 : 2.4;
      g.beginPath();
      g.moveTo(i.x + Math.cos(a) * l0, i.y + Math.sin(a) * l0);
      g.quadraticCurveTo(mx, my, ex, ey);
      g.stroke();
      glow(g, ex, ey, 3 + rnd() * 3, n % 2 ? '#7ffcf0' : '#d9c8ff', fade);
    }
    // plankton cloud
    for (let n = 0; n < (big ? 36 : 20); n++) {
      const a = rnd() * TAU, d = R * (0.35 + rnd() * 0.95);
      glow(g, i.x + Math.cos(a) * d, i.y + Math.sin(a) * d, 1.6 + rnd() * 3, ['#7ffcf0', '#b48cff', '#ff8fd6', '#ffd27a'][n % 4], (0.5 + rnd() * 0.5) * fade + 0.15);
    }
    g.restore();
  },

  particle(g, p, ctx) {
    const h = hash(p.x, p.y);
    const hue = h < 0.4 ? 178 : h < 0.65 ? 268 : h < 0.85 ? 320 : 38;
    const tw = 0.6 + 0.4 * Math.sin(h * 40 + p.age * 9);
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha *= clamp(p.alpha + 0.2, 0, 1);
    const R = Math.max(1.4, p.r * 1.5);
    const gl = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, R * 3.4);
    gl.addColorStop(0, hsl(hue, 100, 72, 0.6 * tw));
    gl.addColorStop(1, hsl(hue, 100, 72, 0));
    g.fillStyle = gl;
    g.beginPath();
    g.arc(p.x, p.y, R * 3.4, 0, TAU);
    g.fill();
    g.fillStyle = `rgba(255,255,255,${0.75 + 0.25 * tw})`;
    g.beginPath();
    g.arc(p.x, p.y, Math.max(0.9, R * 0.5), 0, TAU);
    g.fill();
    if (p.r > 1.9) {
      g.strokeStyle = hsl(hue, 100, 80, 0.55 * tw);
      g.lineWidth = 0.8;
      g.beginPath();
      for (let n = 0; n < 3; n++) {
        const a = h * TAU + (n / 3) * TAU;
        g.moveTo(p.x + Math.cos(a) * R * 1.3, p.y + Math.sin(a) * R * 1.3);
        g.lineTo(p.x + Math.cos(a) * R * 2.8, p.y + Math.sin(a) * R * 2.8);
      }
      g.stroke();
    }
    g.restore();
  },

  pop(g, p, ctx) {
    const k = p.age, fade = 1 - k;
    g.save();
    g.globalCompositeOperation = 'lighter';
    const R = p.r * (1.1 + k * 1.8);
    g.lineWidth = 1.4;
    g.strokeStyle = `rgba(127,252,240,${0.8 * fade})`;
    g.setLineDash([R * 0.5, R * 0.3]);
    g.beginPath();
    g.arc(p.x, p.y, R, 0, TAU);
    g.stroke();
    g.setLineDash([]);
    for (let n = 0; n < 12; n++) {
      const a = (n / 12) * TAU + 0.3, d = R * (1.15 + k * 0.7 + 0.2 * hash(n, 3));
      glow(g, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, 2.5 + (n % 3), ['#7ffcf0', '#b48cff', '#ff8fd6'][n % 3], 0.9 * fade + 0.1);
    }
    g.restore();
  },

  hud(g, h, ctx) {
    const { w, h: H } = ctx, F = ctx.fonts.ui, T = '#dff1ff';
    const glowText = (str, x, y, o) => {
      g.save();
      g.shadowColor = 'rgba(80,220,255,.8)';
      g.shadowBlur = 10;
      ctx.util.text(g, str, x, y, { font: F, color: T, ...o });
      g.restore();
    };
    const line = (x, y, ww, frac, c0, c1) => {
      g.save();
      g.lineCap = 'round';
      g.lineWidth = 4;
      g.strokeStyle = 'rgba(150,190,255,.16)';
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + ww, y);
      g.stroke();
      const gr = g.createLinearGradient(x, 0, x + ww, 0);
      gr.addColorStop(0, c0);
      gr.addColorStop(1, c1);
      g.shadowColor = c1;
      g.shadowBlur = 12;
      g.strokeStyle = gr;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + ww * frac, y);
      g.stroke();
      g.globalCompositeOperation = 'lighter';
      glow(g, x + ww * frac, y, 12, '#ffffff', 0.8);
      g.restore();
    };
    const m = h.minimap;
    g.save();
    g.beginPath();
    g.roundRect(24, 24, m.w, m.h, 20);
    g.fillStyle = 'rgba(8,12,50,.45)';
    g.fill();
    g.shadowColor = 'rgba(80,200,255,.6)';
    g.shadowBlur = 12;
    g.lineWidth = 1.4;
    g.strokeStyle = 'rgba(130,230,255,.6)';
    g.stroke();
    g.restore();
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (const d of m.dots) {
      const x = 40 + d.x * (m.w - 32), y = 40 + d.y * (m.h - 32);
      const c = d.team === 'player' ? AQUA : AMBER;
      glow(g, x, y, 11, c, 0.6);
      glow(g, x, y, 3.4, '#ffffff', 1);
    }
    g.restore();
    glowText(h.level, w - 262, 52, { size: 22, weight: 300, spacing: 4 });
    line(w - 188, 44, 164, h.xp, '#9a7bff', '#37f0e0');
    ctx.util.text(g, 'XP', w - 24, 30, { font: F, size: 10, weight: 400, color: 'rgba(223,241,255,.5)', spacing: 2, align: 'right' });
    glowText(h.name.toUpperCase(), 46, H - 52, { size: 15, weight: 400, spacing: 3.2 });
    ctx.util.text(g, h.left.toUpperCase(), w - 46, H - 52, { font: F, size: 12, weight: 400, color: 'rgba(223,241,255,.7)', align: 'right', spacing: 2.4 });
    line(46, H - 34, w - 92, h.hp, '#37f0e0', '#9a7bff');
  },

  menuTitle(g, m, ctx) {
    g.save();
    g.font = `300 ${m.size + 10}px ${ctx.fonts.display}`;
    g.textAlign = 'center';
    g.letterSpacing = '6px';
    const y = m.cy + 22;
    g.shadowColor = 'rgba(55,240,224,.9)';
    g.shadowBlur = 28;
    g.fillStyle = 'rgba(55,240,224,.5)';
    g.fillText(m.title, m.cx, y);
    g.shadowBlur = 10;
    g.fillStyle = 'rgba(230,252,255,.95)';
    g.fillText(m.title, m.cx, y);
    g.restore();
    g.save();
    g.globalCompositeOperation = 'lighter';
    const gr = g.createLinearGradient(m.cx - 90, 0, m.cx + 90, 0);
    gr.addColorStop(0, 'rgba(154,123,255,0)');
    gr.addColorStop(0.5, 'rgba(95,240,228,.9)');
    gr.addColorStop(1, 'rgba(154,123,255,0)');
    g.fillStyle = gr;
    g.fillRect(m.cx - 90, y + 26, 180, 1.4);
    glow(g, m.cx, y + 27, 40, '#37f0e0', 0.35);
    g.restore();
  },

  menuButton(g, it, ctx) {
    const { cx, cy, w, h } = it, hov = !!it.hovered;
    const pulse = 0.8 + 0.2 * Math.sin(ctx.t * 2 + cx);
    g.save();
    g.globalCompositeOperation = 'lighter';
    glow(g, cx, cy, Math.max(w, h) * (hov ? 1.35 : 0.95), it.primary ? '#37f0e0' : '#7b7bff', (hov ? 0.4 : it.primary ? 0.3 : 0.18) * pulse);
    g.restore();
    g.save();
    g.beginPath();
    g.ellipse(cx, cy, w / 2, h / 2, 0, 0, TAU);
    const body = g.createRadialGradient(cx, cy, 0, cx, cy, w * 0.55);
    body.addColorStop(0, it.primary ? 'rgba(30,110,140,.8)' : 'rgba(30,40,120,.78)');
    body.addColorStop(1, 'rgba(8,10,50,.85)');
    g.fillStyle = body;
    g.fill();
    g.globalCompositeOperation = 'lighter';
    const core = g.createRadialGradient(cx, cy, 0, cx, cy, w * 0.5);
    core.addColorStop(0, rgba(it.primary ? '#7ffcf0' : '#9a9bff', 0.4 * pulse));
    core.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = core;
    g.fill();
    g.lineWidth = it.primary ? 2 : 1.5;
    const rim = g.createLinearGradient(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2);
    rim.addColorStop(0, hov ? '#d9fffb' : '#7ffcf0');
    rim.addColorStop(1, hov ? '#e6d9ff' : '#9a7bff');
    g.strokeStyle = rim;
    g.shadowColor = '#37f0e0';
    g.shadowBlur = hov ? 16 : 8;
    g.stroke();
    g.restore();
    g.save();
    g.lineCap = 'round';
    g.lineWidth = it.primary ? 3 : 2;
    g.strokeStyle = 'rgba(235,252,255,.6)';
    g.beginPath();
    g.ellipse(cx, cy, w / 2 - 6, h / 2 - 5, 0, Math.PI * 1.08, Math.PI * 1.34);
    g.stroke();
    g.restore();
    if (it.primary) {
      const s = it.iconSize / 2;
      g.save();
      g.lineJoin = 'round';
      g.lineWidth = 2.4;
      g.strokeStyle = '#eafffd';
      g.fillStyle = 'rgba(160,255,245,.22)';
      g.shadowColor = '#37f0e0';
      g.shadowBlur = 14;
      g.beginPath();
      g.moveTo(cx - s * 0.35, cy - s * 0.62);
      g.lineTo(cx + s * 0.68, cy);
      g.lineTo(cx - s * 0.35, cy + s * 0.62);
      g.closePath();
      g.fill();
      g.stroke();
      g.restore();
    } else {
      g.save();
      g.shadowColor = '#37f0e0';
      g.shadowBlur = hov ? 12 : 6;
      ctx.util.icon(g, it.icon, cx, cy, it.iconSize, '#e6fcff', 1.6);
      g.restore();
    }
    if (hov) {
      g.save();
      g.shadowColor = 'rgba(80,220,255,.8)';
      g.shadowBlur = 8;
      ctx.util.text(g, it.label.toUpperCase(), cx, cy + h / 2 + 22, { font: ctx.fonts.ui, size: 9.5, weight: 400, color: '#dff1ff', align: 'center', spacing: 2.6 });
      g.restore();
    }
  },
};
