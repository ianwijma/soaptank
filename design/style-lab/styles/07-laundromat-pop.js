// Style 7: Laundromat Pop. Bright, playful candy colours: bubblegum pink, aqua, lemon, lilac. Bubbles are chunky,
// glossy toy spheres with thick soft highlights and coloured (purple) shadows. Backdrop of soft pastel shapes with
// a washing-machine porthole and swirling suds. Rounded, bouncy UI with pill buttons; hits pop into confetti suds
// and stars; the beam is a fat rainbow-striped detergent stream with foam splatter.
import { mix, lighten, hueOf, rgba, clamp, lerp, TAU } from '../lib/util.js';

const LIGHT = -2.3;
const PURPLE = '#4a1f8f'; // text and deep shadow colour
const SHADOW = '#7a2fd0';
const PINK = '#ff5fa8';
const LEMON = '#ffe14d';
const AQUA = '#19c3e8';
const LILAC = '#a77bff';
const MINT = '#3fe0a0';
const ORANGE = '#ff8a3d';
const PLAYER = AQUA;
const TIER = ['#ff7ab8', '#ff5fa8', '#b388ff', '#ff8a3d', '#ff4f87', '#8a6bff', '#ff6b6b', '#d46bff'];
const CANDY = [PINK, LEMON, MINT, AQUA, LILAC, ORANGE];

const hash = (a, b) => {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

function tintFor(b) {
  const n = parseInt(b.base.slice(1), 16);
  const lum = (0.3 * ((n >> 16) & 255) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255)) / 255;
  const h = hueOf(b.base);
  const tint = b.team === 'player' ? PLAYER : b.team === 'enemy' ? TIER[clamp(b.tier - 1, 0, 7)] : null;
  if (!tint) return '#ffffff';
  if (h > 150 && h < 260) return mix(tint, SHADOW, clamp(0.5 - lum, 0, 0.5) * 0.7);
  return LEMON;
}

function starPath(g, cx, cy, rOut, rIn, n, rot = 0) {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const a = rot + (i / (n * 2)) * TAU, r = i % 2 ? rIn : rOut;
    i ? g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r) : g.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  g.closePath();
}

/** A chunky glossy toy sphere with a coloured shadow, bounce light and a thick soft window highlight. */
function toy(g, x, y, r, color, ctx, o = {}) {
  const px = ctx.px, rp = r * px, L = LIGHT - ctx.rot, dn = Math.PI / 2 - ctx.rot;
  const shade = mix(color, SHADOW, 0.34);
  g.save();
  if (o.alpha != null) g.globalAlpha *= o.alpha;
  if (rp > 8 && !o.flat) {
    g.fillStyle = rgba(mix(color, SHADOW, 0.6), 0.2);
    g.beginPath();
    g.arc(x + Math.cos(dn) * r * 0.1, y + Math.sin(dn) * r * 0.18, r * 1.02, 0, TAU);
    g.fill();
  }
  const fx = x + Math.cos(L) * r * 0.32, fy = y + Math.sin(L) * r * 0.32;
  const gr = g.createRadialGradient(fx, fy, r * 0.05, x, y, r * 1.04);
  gr.addColorStop(0, lighten(color, 0.38));
  gr.addColorStop(0.5, color);
  gr.addColorStop(1, shade);
  g.fillStyle = gr;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
  if (rp > 4) {
    // bounce light on the shadow side
    g.lineCap = 'round';
    g.lineWidth = Math.max(1 / px, r * 0.1);
    g.strokeStyle = rgba(lighten(color, 0.55), 0.5);
    g.beginPath();
    g.arc(x, y, r * 0.84, L + Math.PI - 0.55, L + Math.PI + 0.55);
    g.stroke();
  }
  g.lineWidth = Math.max(0.9 / px, r * 0.045);
  g.strokeStyle = rgba(mix(color, PURPLE, 0.55), 0.5);
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.stroke();
  if (rp > 4) {
    // thick soft highlight
    g.save();
    g.translate(x + Math.cos(L) * r * 0.52, y + Math.sin(L) * r * 0.52);
    g.rotate(L + Math.PI / 2);
    g.scale(1, 0.5);
    const hr = r * 0.32;
    const hg = g.createRadialGradient(0, 0, 0, 0, 0, hr);
    hg.addColorStop(0, 'rgba(255,255,255,1)');
    hg.addColorStop(0.72, 'rgba(255,255,255,.92)');
    hg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = hg;
    g.beginPath();
    g.arc(0, 0, hr, 0, TAU);
    g.fill();
    g.restore();
    if (rp > 9) {
      g.fillStyle = 'rgba(255,255,255,.92)';
      g.beginPath();
      g.arc(x + Math.cos(L + 0.95) * r * 0.64, y + Math.sin(L + 0.95) * r * 0.64, r * 0.065, 0, TAU);
      g.fill();
    }
  }
  g.restore();
}

/** White suds bubble with a pastel outline (backdrop, free bubbles, foam). */
function suds(g, x, y, r, ctx, tint = '#b69cff', a = 1) {
  const px = ctx.px ?? 1, L = LIGHT - (ctx.rot ?? 0);
  g.save();
  g.globalAlpha *= a;
  const gr = g.createRadialGradient(x, y, r * 0.2, x, y, r);
  gr.addColorStop(0, 'rgba(255,255,255,.2)');
  gr.addColorStop(1, 'rgba(255,255,255,.75)');
  g.fillStyle = gr;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
  g.lineWidth = Math.max(1 / px, r * 0.09);
  g.strokeStyle = rgba(tint, 0.65);
  g.stroke();
  if (r * px > 3) {
    g.fillStyle = 'rgba(255,255,255,.95)';
    g.beginPath();
    g.ellipse(x + Math.cos(L) * r * 0.5, y + Math.sin(L) * r * 0.5, r * 0.22, r * 0.11, L + Math.PI / 2, 0, TAU);
    g.fill();
  }
  g.restore();
}

function ribbonPath(g, pts) {
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
}

function pill(g, x, y, w, h, fill, o = {}) {
  const r = h / 2;
  g.save();
  if (o.shadow) {
    g.beginPath();
    g.roundRect(x, y + o.shadow, w, h, r);
    g.fillStyle = o.shadowColor ?? mix(fill, SHADOW, 0.55);
    g.fill();
  }
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  const gr = g.createLinearGradient(0, y, 0, y + h);
  gr.addColorStop(0, lighten(fill, 0.28));
  gr.addColorStop(0.55, fill);
  gr.addColorStop(1, mix(fill, SHADOW, 0.18));
  g.fillStyle = o.flat ? fill : gr;
  g.fill();
  if (o.stroke) {
    g.lineWidth = o.strokeW ?? 3;
    g.strokeStyle = o.stroke;
    g.stroke();
  }
  if (o.gloss !== false && h > 14) {
    g.beginPath();
    g.roundRect(x + h * 0.35, y + h * 0.13, w - h * 0.7, h * 0.26, h * 0.13);
    g.fillStyle = 'rgba(255,255,255,.55)';
    g.fill();
  }
  g.restore();
}

export default {
  id: '07-laundromat-pop',
  name: 'Laundromat Pop',
  blurb: 'Candy colours and glossy toy spheres with coloured shadows and thick soft highlights. Washing-machine porthole, swirling suds and rounded pill UI. Hits pop into confetti.',
  fonts: { display: 'Lato, sans-serif', ui: 'Lato, sans-serif', displayWeight: 900 },
  palette: {
    bg: '#d6e4ff',
    text: PURPLE,
    accent: PINK,
    team: { player: PLAYER, enemy: TIER },
    swatches: [
      { name: 'gum', color: PINK },
      { name: 'aqua', color: AQUA },
      { name: 'lemon', color: LEMON },
      { name: 'lilac', color: LILAC },
      { name: 'mint', color: MINT },
      { name: 'tangerine', color: ORANGE },
      { name: 'foam', color: '#f4f0ff' },
      { name: 'grape', color: PURPLE },
    ],
  },

  background(g, d, ctx) {
    const { w, h } = ctx;
    const r = ctx.rng(d.kind.length * 19 + Math.round(w));
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#e6ddff');
    gr.addColorStop(0.5, '#cde6ff');
    gr.addColorStop(1, '#a9f0ec');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    const m = Math.min(w, h);
    // soft pastel shapes
    const shapes = [[0.12, 0.22, 0.2, PINK], [0.88, 0.14, 0.17, LEMON], [0.3, 0.86, 0.17, LILAC], [0.82, 0.8, 0.22, MINT], [0.55, 0.1, 0.1, AQUA]];
    for (const [fx, fy, fr, c] of shapes) {
      g.fillStyle = rgba(c, 0.2);
      g.beginPath();
      g.arc(w * fx, h * fy, m * fr, 0, TAU);
      g.fill();
    }
    // washing machine porthole with swirling suds
    const pc = d.kind === 'menu' ? [w * 0.5, h * 0.5] : [w * 0.74, h * 0.52], pr = m * (d.kind === 'menu' ? 0.62 : 0.68);
    g.save();
    g.translate(pc[0], pc[1]);
    g.beginPath();
    g.arc(0, 0, pr, 0, TAU);
    g.fillStyle = 'rgba(255,255,255,.22)';
    g.fill();
    g.lineWidth = pr * 0.09;
    g.strokeStyle = 'rgba(255,255,255,.62)';
    g.stroke();
    g.lineWidth = 3;
    g.strokeStyle = rgba(PINK, 0.4);
    g.beginPath();
    g.arc(0, 0, pr * 0.9, 0, TAU);
    g.stroke();
    g.lineCap = 'round';
    for (let k = 0; k < 4; k++) {
      g.lineWidth = 16 - k * 3;
      g.strokeStyle = `rgba(255,255,255,${0.3 - k * 0.04})`;
      g.beginPath();
      for (let s = 0; s <= 60; s++) {
        const t = s / 60, a = k * 1.7 + t * 4.2, rad = pr * (0.18 + t * 0.55 + k * 0.04);
        s ? g.lineTo(Math.cos(a) * rad, Math.sin(a) * rad) : g.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      g.stroke();
    }
    g.restore();
    // confetti sprinkles
    for (let i = 0; i < Math.round((w * h) / 24000); i++) {
      const x = r() * w, y = r() * h, c = CANDY[i % 6];
      g.save();
      g.translate(x, y);
      g.rotate(r() * TAU);
      g.fillStyle = rgba(c, 0.55);
      g.beginPath();
      g.roundRect(-6, -2.4, 12, 4.8, 2.4);
      g.fill();
      g.restore();
    }
    // suds along the floor
    const tall = d.kind === 'game' || d.kind === 'menu';
    for (let i = 0; i < Math.round(w / (tall ? 26 : 40)); i++) {
      const rad = 5 + Math.pow(r(), 2) * (tall ? 26 : 12), x = r() * w, y = h + (tall ? -r() * rad * 1.2 : r() * 6);
      suds(g, x, y, rad, { px: 1, rot: 0 }, i % 2 ? '#c9a6ff' : '#7fd8e8', 0.9);
    }
  },

  arena(g, a, ctx) {
    g.save();
    g.beginPath();
    g.arc(a.cx, a.cy, a.r, 0, TAU);
    g.fillStyle = 'rgba(255,255,255,.14)';
    g.fill();
    // door rim: soft purple shadow, white ring, pink inner stripe
    g.lineWidth = 30;
    g.strokeStyle = rgba(SHADOW, 0.22);
    g.beginPath();
    g.arc(a.cx + 4, a.cy + 8, a.r + 6, 0, TAU);
    g.stroke();
    g.lineWidth = 28;
    g.strokeStyle = '#ffffff';
    g.beginPath();
    g.arc(a.cx, a.cy, a.r + 8, 0, TAU);
    g.stroke();
    g.lineWidth = 8;
    g.strokeStyle = PINK;
    g.beginPath();
    g.arc(a.cx, a.cy, a.r - 10, 0, TAU);
    g.stroke();
    g.lineWidth = 3;
    g.strokeStyle = LEMON;
    g.beginPath();
    g.arc(a.cx, a.cy, a.r - 19, 0, TAU);
    g.stroke();
    // rivets
    for (let i = 0; i < 72; i++) {
      const ang = (i / 72) * TAU;
      g.fillStyle = i % 2 ? '#d8c8ff' : '#bfe9ff';
      g.beginPath();
      g.arc(a.cx + Math.cos(ang) * (a.r + 8), a.cy + Math.sin(ang) * (a.r + 8), 3.4, 0, TAU);
      g.fill();
    }
    // glass reflection
    g.lineCap = 'round';
    g.lineWidth = 12;
    g.strokeStyle = 'rgba(255,255,255,.35)';
    g.beginPath();
    g.arc(a.cx, a.cy, a.r - 44, Math.PI - 0.12, Math.PI + 0.12);
    g.stroke();
    g.lineWidth = 5;
    g.beginPath();
    g.arc(a.cx, a.cy, a.r - 44, Math.PI + 0.22, Math.PI + 0.3);
    g.stroke();
    g.restore();
  },

  tankUnder(g, t, ctx) {
    const R = t.extent * 1.2;
    g.save();
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, R);
    gr.addColorStop(0, 'rgba(255,255,255,.4)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(0, 0, R, 0, TAU);
    g.fill();
    g.restore();
  },

  bubble(g, b, ctx) {
    if (b.kind === 'free') {
      suds(g, b.x, b.y, b.r, ctx, '#a984ff', 0.35 + 0.65 * (b.depth ?? 0.5));
      return;
    }
    toy(g, b.x, b.y, b.r, tintFor(b), ctx, { alpha: b.alpha });
  },

  pickup(g, p, ctx) {
    const R = p.r * 1.3;
    const col = p.kind === 'health' ? MINT : p.kind === 'ammo' ? LEMON : LILAC;
    g.save();
    g.lineWidth = 3;
    g.strokeStyle = rgba('#ffffff', 0.85);
    g.setLineDash([2, 7]);
    g.lineCap = 'round';
    g.beginPath();
    g.arc(p.x, p.y, R * 1.6, 0, TAU);
    g.stroke();
    g.restore();
    toy(g, p.x, p.y, R, col, ctx);
    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = '#ffffff';
    g.fillStyle = '#ffffff';
    g.shadowColor = rgba(PURPLE, 0.6);
    g.shadowOffsetY = 1.5;
    g.lineWidth = R * 0.3;
    const s = R * 0.42;
    g.beginPath();
    if (p.kind === 'health') {
      g.moveTo(p.x - s, p.y + s * 0.1);
      g.lineTo(p.x + s, p.y + s * 0.1);
      g.moveTo(p.x, p.y - s * 0.9);
      g.lineTo(p.x, p.y + s * 1.1);
      g.stroke();
    } else if (p.kind === 'ammo') {
      g.moveTo(p.x, p.y - s);
      g.lineTo(p.x, p.y + s * 0.8);
      g.stroke();
    } else {
      starPath(g, p.x, p.y + s * 0.1, s * 1.2, s * 0.55, 5, -Math.PI / 2);
      g.fill();
    }
    g.restore();
  },

  projectile(g, p, ctx) {
    const big = p.kind === 'big';
    const tr = p.trail ?? [];
    g.save();
    if (tr.length > 1) {
      const pts = tr.concat([{ x: p.x, y: p.y, r: p.r * 0.9, a: 1 }]);
      const k = big ? 1.0 : 0.85;
      const top = pts.map((t) => [t.x - Math.sin(p.angle) * t.r * k, t.y + Math.cos(p.angle) * t.r * k]);
      const bot = pts.map((t) => [t.x + Math.sin(p.angle) * t.r * k, t.y - Math.cos(p.angle) * t.r * k]).reverse();
      const t0 = tr[0];
      const gr = g.createLinearGradient(t0.x, t0.y, p.x, p.y);
      gr.addColorStop(0, rgba(p.color, 0));
      gr.addColorStop(1, rgba(p.color, 0.85));
      g.fillStyle = gr;
      ribbonPath(g, top.concat(bot));
      g.closePath();
      g.fill();
      const wl = g.createLinearGradient(t0.x, t0.y, p.x, p.y);
      wl.addColorStop(0, 'rgba(255,255,255,0)');
      wl.addColorStop(1, 'rgba(255,255,255,.8)');
      g.strokeStyle = wl;
      g.lineWidth = Math.max(1.5, p.r * 0.22);
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(t0.x, t0.y - p.r * 0.2);
      g.lineTo(p.x, p.y - p.r * 0.3);
      g.stroke();
      for (let i = 1; i < tr.length; i += big ? 2 : 3) {
        const t = tr[i];
        suds(g, t.x, t.y + (i % 2 ? 1 : -1) * p.r * 0.9, Math.max(1.6, t.r * (big ? 0.38 : 0.3)), ctx, p.color, 0.9);
      }
    }
    g.restore();
    toy(g, p.x, p.y, p.r * 1.05, p.color, ctx);
  },

  beam(g, b, ctx) {
    const dx = b.x1 - b.x0, dy = b.y1 - b.y0, len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
    const W = b.width * 2.0, t = b.t, N = 60;
    const centre = [], hw = [];
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const wob = Math.sin(u * 8 + t * 2.6) * W * 0.12 * Math.sin(Math.PI * u) ** 0.5;
      centre.push([b.x0 + dx * u + nx * wob, b.y0 + dy * u + ny * wob]);
      hw.push((W / 2) * (0.72 + 0.28 * Math.min(1, u * 5)) * (1 + 0.07 * Math.sin(u * 13 + t * 3)));
    }
    const edge = (off, dy2 = 0) => centre.map((p, i) => [p[0] + nx * hw[i] * off, p[1] + ny * hw[i] * off + dy2]);
    const band = (o0, o1, dy2 = 0) => edge(o0, dy2).concat(edge(o1, dy2).reverse());
    g.save();
    g.lineJoin = 'round';
    g.lineCap = 'round';
    // coloured drop shadow
    ribbonPath(g, band(-1.05, 1.05, 12));
    g.closePath();
    g.fillStyle = rgba(SHADOW, 0.28);
    g.fill();
    // white jacket
    ribbonPath(g, band(-1.12, 1.12));
    g.closePath();
    g.fillStyle = '#ffffff';
    g.fill();
    // rainbow stripes
    const cols = [PINK, ORANGE, LEMON, MINT, AQUA, LILAC];
    cols.forEach((c, s) => {
      const o0 = -1 + (s * 2) / cols.length, o1 = -1 + ((s + 1) * 2) / cols.length + 0.01;
      ribbonPath(g, band(o0, o1));
      g.closePath();
      g.fillStyle = c;
      g.fill();
    });
    // detergent swirl bands travelling along it
    g.save();
    ribbonPath(g, band(-1, 1));
    g.closePath();
    g.clip();
    g.strokeStyle = 'rgba(255,255,255,.4)';
    g.lineWidth = 5;
    for (let i = -1; i < 9; i++) {
      const u = ((i / 8 + t * 0.15) % 1.125) - 0.06;
      const p = centre[clamp(Math.round(u * N), 0, N)], hh = hw[clamp(Math.round(u * N), 0, N)];
      g.beginPath();
      g.moveTo(p[0] + nx * hh - ux * 9, p[1] + ny * hh - uy * 9);
      g.quadraticCurveTo(p[0] + ux * 14, p[1] + uy * 14, p[0] - nx * hh - ux * 9, p[1] - ny * hh - uy * 9);
      g.stroke();
    }
    g.restore();
    // glossy highlight stripe and shading
    ribbonPath(g, edge(-0.78).concat(edge(-0.6).reverse()));
    g.closePath();
    g.fillStyle = 'rgba(255,255,255,.7)';
    g.fill();
    ribbonPath(g, edge(0.82).concat(edge(1).reverse()));
    g.closePath();
    g.fillStyle = rgba(SHADOW, 0.18);
    g.fill();
    // foam splatter along the stream
    const rnd = ctx.rng(31);
    const tints = ['#ff7ab8', '#7fd8e8', '#c9a6ff', '#ffe14d'];
    for (let i = 0; i < 34; i++) {
      const u = rnd(), side = rnd() < 0.5 ? -1 : 1, o = 1.1 + rnd() * 1.5, p = centre[Math.round(u * N)];
      suds(g, p[0] + nx * hw[Math.round(u * N)] * o * side, p[1] + ny * hw[Math.round(u * N)] * o * side, 2.5 + rnd() * 6.5, ctx, tints[i % 4], 0.95);
    }
    // muzzle foam blob
    for (const [ox, oy, rr] of [[0, 0, W * 0.75], [-W * 0.35, -W * 0.5, W * 0.38], [-W * 0.3, W * 0.5, W * 0.32], [W * 0.3, -W * 0.7, W * 0.22]]) suds(g, b.x0 + ux * ox + nx * oy, b.y0 + uy * ox + ny * oy, rr, ctx, '#ff7ab8', 1);
    g.restore();
  },

  impact(g, i, ctx) {
    const k = i.age, fade = 1 - clamp((k - 0.5) * 1.6, 0, 0.85);
    const rnd = ctx.rng(Math.round(i.x * 7 + i.y * 13));
    g.save();
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.globalAlpha *= fade;
    const confetti = (n, R0, R1, sizeK) => {
      for (let n2 = 0; n2 < n; n2++) {
        const a = rnd() * TAU, d = lerp(R0, R1, rnd()), x = i.x + Math.cos(a) * d, y = i.y + Math.sin(a) * d, c = CANDY[n2 % 6], s = (3 + rnd() * 5) * sizeK;
        const kind = n2 % 4;
        g.save();
        g.translate(x, y);
        g.rotate(rnd() * TAU);
        if (kind === 0) {
          starPath(g, 0, 0, s * 1.5, s * 0.65, 5);
          g.fillStyle = c;
          g.fill();
          g.lineWidth = 1.8;
          g.strokeStyle = '#ffffff';
          g.stroke();
        } else if (kind === 1) {
          g.restore();
          suds(g, x, y, s, ctx, c, 1);
          continue;
        } else if (kind === 2) {
          g.beginPath();
          g.roundRect(-s * 1.3, -s * 0.45, s * 2.6, s * 0.9, s * 0.45);
          g.fillStyle = c;
          g.fill();
        } else {
          g.beginPath();
          g.arc(0, 0, s * 0.7, 0, TAU);
          g.fillStyle = c;
          g.fill();
          g.lineWidth = 1.6;
          g.strokeStyle = '#ffffff';
          g.stroke();
        }
        g.restore();
      }
    };
    if (i.kind === 'beam') {
      const ang = i.angle + Math.PI, R = i.r;
      // big foam splat thrown back
      for (let n = 0; n < 16; n++) {
        const a = ang + (rnd() - 0.5) * 2.4, d = R * (0.15 + rnd() * 0.75), s = 5 + rnd() * R * 0.2;
        suds(g, i.x + Math.cos(a) * d, i.y + Math.sin(a) * d, s, ctx, ['#ff7ab8', '#7fd8e8', '#c9a6ff'][n % 3], 1);
      }
      starPath(g, i.x, i.y, R * 0.42, R * 0.2, 8, k * 2);
      g.fillStyle = LEMON;
      g.fill();
      g.lineWidth = 3.5;
      g.strokeStyle = '#ffffff';
      g.stroke();
      confetti(16, R * 0.3, R * 1.1, 1);
      g.restore();
      return;
    }
    const big = i.kind === 'burst';
    const R = i.r * (0.55 + k * 0.55) * (big ? 0.9 : 1.2);
    // soft pastel flash and thick white ring pop
    const fl = g.createRadialGradient(i.x, i.y, 0, i.x, i.y, R * 0.9);
    fl.addColorStop(0, 'rgba(255,255,255,.95)');
    fl.addColorStop(0.5, rgba(i.color, 0.55));
    fl.addColorStop(1, rgba(i.color, 0));
    g.fillStyle = fl;
    g.beginPath();
    g.arc(i.x, i.y, R * 0.9, 0, TAU);
    g.fill();
    g.lineWidth = big ? 9 : 6;
    g.strokeStyle = 'rgba(255,255,255,.9)';
    g.beginPath();
    g.arc(i.x, i.y, R * 0.62, 0, TAU);
    g.stroke();
    g.lineWidth = big ? 4 : 3;
    g.strokeStyle = rgba(i.color, 0.9);
    g.beginPath();
    g.arc(i.x, i.y, R * 0.62 + (big ? 9 : 6), 0, TAU);
    g.stroke();
    // chunky star in the middle
    starPath(g, i.x, i.y, R * 0.42, R * 0.2, big ? 9 : 7, k * 2);
    g.fillStyle = LEMON;
    g.fill();
    g.lineWidth = big ? 4 : 3;
    g.strokeStyle = '#ffffff';
    g.stroke();
    confetti(big ? 30 : 18, R * 0.55, R * 1.35, big ? 1.4 : 1);
    g.restore();
  },

  particle(g, p, ctx) {
    const h = hash(p.x, p.y);
    g.save();
    g.globalAlpha *= clamp(p.alpha + 0.3, 0, 1);
    const R = Math.max(2, p.r * 1.6), c = CANDY[Math.floor(h * 6)];
    if (h < 0.3) {
      starPath(g, p.x, p.y, R * 1.7, R * 0.75, 4, h * 6);
      g.fillStyle = c;
      g.fill();
      g.lineWidth = 1.4;
      g.strokeStyle = '#ffffff';
      g.stroke();
    } else if (h < 0.7) {
      suds(g, p.x, p.y, R * 1.15, ctx, c, 1);
    } else {
      g.beginPath();
      g.arc(p.x, p.y, R * 0.8, 0, TAU);
      g.fillStyle = c;
      g.fill();
      g.lineWidth = 1.5;
      g.strokeStyle = '#ffffff';
      g.stroke();
    }
    g.restore();
  },

  pop(g, p, ctx) {
    const k = p.age, R = p.r * (1.1 + k * 1.4);
    g.save();
    g.globalAlpha *= 1 - k * 0.5;
    g.lineWidth = 5;
    g.strokeStyle = 'rgba(255,255,255,.9)';
    g.beginPath();
    g.arc(p.x, p.y, R, 0, TAU);
    g.stroke();
    g.lineWidth = 2.5;
    g.strokeStyle = rgba(PINK, 0.8);
    g.beginPath();
    g.arc(p.x, p.y, R + 5, 0, TAU);
    g.stroke();
    for (let n = 0; n < 6; n++) {
      const a = (n / 6) * TAU + 0.3, d = R * 1.5;
      starPath(g, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, 5, 2.2, 4, a);
      g.fillStyle = CANDY[n];
      g.fill();
      g.lineWidth = 1.4;
      g.strokeStyle = '#fff';
      g.stroke();
    }
    g.restore();
  },

  hud(g, h, ctx) {
    const { w, h: H } = ctx, F = ctx.fonts.ui;
    const card = (x, y, ww, hh, r) => {
      g.beginPath();
      g.roundRect(x, y + 6, ww, hh, r);
      g.fillStyle = rgba(SHADOW, 0.3);
      g.fill();
      g.beginPath();
      g.roundRect(x, y, ww, hh, r);
      g.fillStyle = 'rgba(255,255,255,.92)';
      g.fill();
      g.lineWidth = 4;
      g.strokeStyle = '#ffffff';
      g.stroke();
    };
    const bar = (x, y, ww, hh, frac, c0, c1) => {
      g.beginPath();
      g.roundRect(x, y, ww, hh, hh / 2);
      g.fillStyle = '#e3d8ff';
      g.fill();
      const fw = Math.max(hh, ww * frac);
      g.beginPath();
      g.roundRect(x, y, fw, hh, hh / 2);
      const gr = g.createLinearGradient(x, 0, x + ww, 0);
      gr.addColorStop(0, c0);
      gr.addColorStop(1, c1);
      g.fillStyle = gr;
      g.fill();
      g.beginPath();
      g.roundRect(x + hh * 0.4, y + hh * 0.16, fw - hh * 0.8, hh * 0.28, hh * 0.14);
      g.fillStyle = 'rgba(255,255,255,.6)';
      g.fill();
    };
    const m = h.minimap;
    card(24, 24, m.w, m.h, 30);
    g.beginPath();
    g.roundRect(32, 32, m.w - 16, m.h - 16, 24);
    g.fillStyle = '#e6f5ff';
    g.fill();
    g.lineWidth = 5;
    g.strokeStyle = PINK;
    g.stroke();
    for (const d of m.dots) {
      const x = 44 + d.x * (m.w - 40), y = 46 + d.y * (m.h - 40);
      g.beginPath();
      g.arc(x, y, 7.5, 0, TAU);
      g.fillStyle = d.team === 'player' ? AQUA : PINK;
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = '#ffffff';
      g.stroke();
    }
    card(w - 296, 26, 272, 52, 26);
    pill(g, w - 290, 31, 90, 42, PINK, { shadow: 0 });
    ctx.util.text(g, h.level, w - 245, 62, { font: F, size: 24, weight: 900, color: '#ffffff', align: 'center' });
    bar(w - 188, 44, 152, 18, h.xp, LEMON, ORANGE);
    card(24, H - 94, w - 52, 66, 33);
    ctx.util.text(g, h.name, 56, H - 52, { font: F, size: 27, weight: 900, color: PURPLE });
    ctx.util.text(g, h.left, w - 58, H - 54, { font: F, size: 19, weight: 900, color: PURPLE, align: 'right', alpha: 0.75 });
    bar(56, H - 44, w - 116, 14, h.hp, MINT, AQUA);
  },

  menuTitle(g, m, ctx) {
    const size = m.size + 28, font = ctx.fonts.display;
    g.save();
    g.font = `900 ${size}px ${font}`;
    g.letterSpacing = '0px';
    g.textBaseline = 'alphabetic';
    g.lineJoin = 'round';
    const chars = [...m.title];
    const widths = chars.map((c) => g.measureText(c).width + 2);
    const total = widths.reduce((a, b) => a + b, 0);
    let x = m.cx - total / 2;
    const cols = [PINK, '#ffc21a', AQUA, LILAC, ORANGE, MINT, PINK, '#ffc21a', AQUA];
    const pos = chars.map((c, i) => {
      const o = { c, x: x + widths[i] / 2, y: m.cy + 28 + Math.sin(i * 1.5) * 6, rot: (i % 2 ? 1 : -1) * 0.07, col: cols[i % cols.length] };
      x += widths[i];
      return o;
    });
    const each = (fn) => {
      for (const p of pos) {
        if (p.c === ' ') continue;
        g.save();
        g.translate(p.x, p.y);
        g.rotate(p.rot);
        g.textAlign = 'center';
        fn(p);
        g.restore();
      }
    };
    each((p) => {
      g.lineWidth = 22;
      g.strokeStyle = rgba(SHADOW, 0.35);
      g.strokeText(p.c, 0, 9);
    });
    each((p) => {
      g.lineWidth = 20;
      g.strokeStyle = '#ffffff';
      g.strokeText(p.c, 0, 0);
    });
    each((p) => {
      const gr = g.createLinearGradient(0, -size * 0.7, 0, 6);
      gr.addColorStop(0, lighten(p.col, 0.45));
      gr.addColorStop(0.5, p.col);
      gr.addColorStop(1, mix(p.col, SHADOW, 0.3));
      g.fillStyle = gr;
      g.fillText(p.c, 0, 0);
    });
    each((p) => {
      // glossy top-left sheen
      g.save();
      g.beginPath();
      g.rect(-size, -size, size * 2, size * 0.5);
      g.clip();
      g.fillStyle = 'rgba(255,255,255,.28)';
      g.fillText(p.c, 0, 0);
      g.restore();
    });
    g.restore();
    // sparkles
    for (const [sx, sy, s, c] of [[m.cx - 205, m.cy - 26, 13, LEMON], [m.cx + 212, m.cy - 34, 16, PINK], [m.cx + 190, m.cy + 36, 9, AQUA]]) {
      starPath(g, sx, sy, s, s * 0.38, 4);
      g.fillStyle = c;
      g.fill();
      g.lineWidth = 2.5;
      g.strokeStyle = '#ffffff';
      g.stroke();
    }
  },

  menuButton(g, it, ctx) {
    const hov = !!it.hovered;
    const cx = it.cx, cy = it.cy - (hov ? 4 : 0), s = hov ? 1.07 : 1;
    const w = it.w * s, h = it.h * s;
    const fill = it.primary ? PINK : { settings: AQUA, parts: LILAC, creator: ORANGE, sources: MINT, arena: AQUA, workshop: '#ff7a59' }[it.id] ?? AQUA;
    pill(g, cx - w / 2, cy - h / 2, w, h, fill, { shadow: it.primary ? 7 : 4, stroke: '#ffffff', strokeW: it.primary ? 5 : 3 });
    if (it.primary) {
      const sz = it.iconSize / 2;
      g.save();
      g.lineJoin = 'round';
      g.lineWidth = 8;
      g.strokeStyle = rgba(PURPLE, 0.35);
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.moveTo(cx - sz * 0.3, cy - sz * 0.56 + 3);
      g.lineTo(cx + sz * 0.66, cy + 3);
      g.lineTo(cx - sz * 0.3, cy + sz * 0.56 + 3);
      g.closePath();
      g.stroke();
      g.beginPath();
      g.moveTo(cx - sz * 0.3, cy - sz * 0.56);
      g.lineTo(cx + sz * 0.66, cy);
      g.lineTo(cx - sz * 0.3, cy + sz * 0.56);
      g.closePath();
      g.lineWidth = 6;
      g.strokeStyle = '#ffffff';
      g.stroke();
      g.fill();
      g.restore();
    } else {
      g.save();
      g.shadowColor = rgba(PURPLE, 0.55);
      g.shadowOffsetY = 2;
      ctx.util.icon(g, it.icon, cx, cy + 1, it.iconSize, '#ffffff', 2.6);
      g.restore();
    }
    if (hov) {
      const label = it.label;
      g.save();
      g.font = '900 12px Lato';
      const tw = g.measureText(label).width + 26;
      g.restore();
      const py = cy + h / 2 + 22;
      pill(g, cx - tw / 2, py - 11, tw, 22, '#ffffff', { shadow: 3, shadowColor: rgba(SHADOW, 0.35), flat: true, gloss: false });
      ctx.util.text(g, label, cx, py + 4.5, { font: ctx.fonts.ui, size: 12, weight: 900, color: PURPLE, align: 'center' });
    }
  },
};
