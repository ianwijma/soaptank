// Style 4: Bathhouse Tile. Glazed ceramic tiles (cream, sea-green, terracotta) seen through shallow water with
// caustic ripples. Bubbles are glossy wet soap with warm window highlights and soft contact shadows on the tile.
// UI is enamel signs with brass fittings. Hits splash droplets and ripple rings; the beam is a pressure water jet.
import { hsl, mix, lighten, darken, hueOf, rgba, clamp, lerp, TAU } from '../lib/util.js';

const LIGHT = -2.3;
const hash = (a, b) => {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

const CREAM = '#f3e9d0';
const GROUT = '#a89c82';
const SEA = '#5fb3a1';
const TERRA = '#c8683f';
const NAVY = '#1f3547';
const BRASS = '#d4a63a';
const PLAYER = '#1c7fc2';
const TIER = ['#f2b33a', '#f08a3c', '#e0553f', '#d63f7f', '#a24ab8', '#6a52c8', '#2f9a6e', '#8b5a35'];
const SERIF = 'C059, "Century Schoolbook", Georgia, serif';

function tintOf(b, pal) {
  const hex = b.base;
  const n = parseInt(hex.slice(1), 16);
  const lum = (0.3 * ((n >> 16) & 255) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255)) / 255;
  const h = hueOf(hex);
  const tint = b.team === 'player' ? pal.team.player : b.team === 'enemy' ? pal.team.enemy[clamp(b.tier - 1, 0, 7)] : null;
  if (!tint) return mix('#d9a73a', '#ffffff', 0.05);
  if (h > 150 && h < 260) return mix(tint, '#0c1f33', clamp(0.5 - lum, 0, 0.5) * 0.7);
  return mix('#d9a73a', tint, 0.08);
}

/** Glossy wet soap bubble resting on tile. */
function soap(g, x, y, r, o, ctx) {
  const px = ctx.px, rp = r * px, col = o.color;
  const L = LIGHT - ctx.rot, lx = Math.cos(L), ly = Math.sin(L);
  g.save();
  g.globalAlpha *= o.alpha ?? 1;
  // contact shadow on the tile, with a warm caustic spot where light focuses through the bubble
  if (o.shadow !== false && rp > 3.5) {
    const sx = x - lx * r * 0.3, sy = y - ly * r * 0.3 + r * 0.06;
    const sh = g.createRadialGradient(sx, sy, r * 0.5, sx, sy, r * 1.25);
    sh.addColorStop(0, 'rgba(50,34,14,.36)');
    sh.addColorStop(0.7, 'rgba(50,34,14,.16)');
    sh.addColorStop(1, 'rgba(50,34,14,0)');
    g.fillStyle = sh;
    g.beginPath();
    g.arc(sx, sy, r * 1.25, 0, TAU);
    g.fill();
    if (rp > 9) {
      g.save();
      g.globalCompositeOperation = 'lighter';
      const cx = x - lx * r * 0.62, cy = y - ly * r * 0.62;
      const cg = g.createRadialGradient(cx, cy, 0, cx, cy, r * 0.42);
      cg.addColorStop(0, 'rgba(255,226,150,.5)');
      cg.addColorStop(1, 'rgba(255,226,150,0)');
      g.fillStyle = cg;
      g.beginPath();
      g.arc(cx, cy, r * 0.42, 0, TAU);
      g.fill();
      g.restore();
    }
  }
  const body = g.createRadialGradient(x + lx * r * 0.25, y + ly * r * 0.25, 0, x, y, r);
  body.addColorStop(0, rgba(lighten(col, 0.7), 0.16));
  body.addColorStop(0.7, rgba(col, 0.32));
  body.addColorStop(1, rgba(darken(col, 0.1), 0.7));
  g.fillStyle = body;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
  if (rp < 3) {
    g.lineWidth = Math.max(1 / px, r * 0.25);
    g.strokeStyle = rgba(darken(col, 0.3), 0.9);
    g.stroke();
    g.restore();
    return;
  }
  // thick wet rim: darker outside, bright warm bounce light on the far side
  g.lineWidth = Math.max(1.3 / px, r * 0.05);
  g.strokeStyle = rgba(darken(col, 0.45), 0.85);
  g.beginPath();
  g.arc(x, y, r - g.lineWidth * 0.5, 0, TAU);
  g.stroke();
  g.lineWidth = Math.max(1 / px, r * 0.12);
  g.strokeStyle = rgba(darken(col, 0.3), 0.22);
  g.beginPath();
  g.arc(x, y, r * 0.9, 0, TAU);
  g.stroke();
  g.lineCap = 'round';
  g.lineWidth = Math.max(1 / px, r * 0.07);
  g.strokeStyle = 'rgba(255,214,150,.7)';
  g.beginPath();
  g.arc(x, y, r * 0.84, L + Math.PI - 0.7, L + Math.PI + 0.7);
  g.stroke();
  // window highlight
  g.lineWidth = Math.max(1.2 / px, r * 0.055);
  g.strokeStyle = 'rgba(255,250,236,.95)';
  g.beginPath();
  g.arc(x, y, r * 0.78, L - 0.5, L + 0.2);
  g.stroke();
  if (rp > 7) {
    g.fillStyle = '#fff8e6';
    g.beginPath();
    g.ellipse(x + lx * r * 0.5, y + ly * r * 0.5, r * 0.15, r * 0.075, L + Math.PI / 2, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,248,230,.8)';
    g.beginPath();
    g.arc(x - lx * r * 0.28 + ly * r * 0.36, y - ly * r * 0.28 - lx * r * 0.36, r * 0.05, 0, TAU);
    g.fill();
  }
  g.restore();
}

function drop(g, x, y, r, a = 1) {
  if (r < 0.3 || a <= 0) return;
  g.save();
  g.globalAlpha *= a;
  const gr = g.createRadialGradient(x - r * 0.3, y - r * 0.35, 0, x, y, r);
  gr.addColorStop(0, '#ffffff');
  gr.addColorStop(0.5, 'rgba(210,242,250,.92)');
  gr.addColorStop(1, 'rgba(90,185,205,.9)');
  g.fillStyle = gr;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
  g.lineWidth = Math.max(0.7, r * 0.12);
  g.strokeStyle = 'rgba(20,100,120,.55)';
  g.stroke();
  g.restore();
}

function mist(g, x, y, R, a) {
  const gr = g.createRadialGradient(x, y, 0, x, y, R);
  gr.addColorStop(0, `rgba(255,255,255,${a})`);
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.beginPath();
  g.arc(x, y, R, 0, TAU);
  g.fill();
}

function brassGrad(g, x0, y0, x1, y1) {
  const gr = g.createLinearGradient(x0, y0, x1, y1);
  gr.addColorStop(0, '#fff0b0');
  gr.addColorStop(0.3, '#e2b84a');
  gr.addColorStop(0.65, '#a97a22');
  gr.addColorStop(1, '#e8c768');
  return gr;
}

function screw(g, x, y, r = 4) {
  g.save();
  g.fillStyle = brassGrad(g, x - r, y - r, x + r, y + r);
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
  g.strokeStyle = 'rgba(70,45,10,.7)';
  g.lineWidth = 0.9;
  g.stroke();
  g.beginPath();
  g.moveTo(x - r * 0.6, y + r * 0.2);
  g.lineTo(x + r * 0.6, y - r * 0.2);
  g.stroke();
  g.restore();
}

/** Enamel sign: cream glaze, navy inset border, white lip, brass screws. */
function enamel(g, x, y, w, h, r, o = {}) {
  g.save();
  g.shadowColor = 'rgba(20,50,60,.5)';
  g.shadowBlur = 16;
  g.shadowOffsetY = 6;
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fillStyle = '#fffaf0';
  g.fill();
  g.restore();
  g.save();
  g.beginPath();
  g.roundRect(x + 3, y + 3, w - 6, h - 6, Math.max(2, r - 3));
  const f = g.createLinearGradient(0, y, 0, y + h);
  f.addColorStop(0, o.top ?? '#f8efd9');
  f.addColorStop(1, o.bottom ?? '#e3d4b0');
  g.fillStyle = f;
  g.fill();
  g.clip();
  const gl = g.createLinearGradient(0, y, 0, y + h * 0.5);
  gl.addColorStop(0, 'rgba(255,255,255,.5)');
  gl.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gl;
  g.fillRect(x, y, w, h * 0.5);
  g.restore();
  g.strokeStyle = o.border ?? NAVY;
  g.lineWidth = 2.2;
  g.beginPath();
  g.roundRect(x + 8, y + 8, w - 16, h - 16, Math.max(2, r - 8));
  g.stroke();
  g.strokeStyle = 'rgba(31,53,71,.35)';
  g.lineWidth = 1;
  g.beginPath();
  g.roundRect(x + 3.5, y + 3.5, w - 7, h - 7, Math.max(2, r - 3));
  g.stroke();
  if (o.screws !== false) for (const [sx, sy] of [[x + 15, y + 15], [x + w - 15, y + 15], [x + 15, y + h - 15], [x + w - 15, y + h - 15]]) screw(g, sx, sy, o.screwR ?? 3.4);
}

/** Brass-rimmed glass gauge tube. */
function gauge(g, x, y, w, h, frac, c0, c1) {
  g.save();
  g.beginPath();
  g.roundRect(x - 3, y - 3, w + 6, h + 6, (h + 6) / 2);
  g.fillStyle = brassGrad(g, x, y - 3, x, y + h + 3);
  g.fill();
  g.beginPath();
  g.roundRect(x, y, w, h, h / 2);
  g.fillStyle = '#26404c';
  g.fill();
  g.clip();
  const fw = Math.max(h, w * frac);
  const gr = g.createLinearGradient(x, 0, x + fw, 0);
  gr.addColorStop(0, c0);
  gr.addColorStop(1, c1);
  g.fillStyle = gr;
  g.fillRect(x, y, fw, h);
  const gl = g.createLinearGradient(0, y, 0, y + h);
  gl.addColorStop(0, 'rgba(255,255,255,.65)');
  gl.addColorStop(0.45, 'rgba(255,255,255,.12)');
  gl.addColorStop(1, 'rgba(0,0,0,.25)');
  g.fillStyle = gl;
  g.fillRect(x, y, w, h);
  g.restore();
}

/** Warped hex lattice of bright edges: cheap caustic network. */
function caustics(g, w, h, s, seed, alpha, lw) {
  const warp = (i, j) => {
    const px = i * s + (j & 1 ? s / 2 : 0), py = j * s * 0.866;
    return [px + Math.sin(j * 1.7 + i * 2.3 + seed) * s * 0.3 + Math.sin(py * 0.02 + seed) * s * 0.1, py + Math.cos(i * 1.3 - j * 2.1 + seed * 1.3) * s * 0.3];
  };
  g.beginPath();
  const nj = Math.ceil(h / (s * 0.866)) + 2, ni = Math.ceil(w / s) + 2;
  for (let j = -1; j < nj; j++) {
    for (let i = -1; i < ni; i++) {
      const a = warp(i, j), b = warp(i + 1, j);
      const c = warp(i + (j & 1 ? 1 : 0), j + 1), d = warp(i + (j & 1 ? 0 : -1), j + 1);
      g.moveTo(a[0], a[1]);
      g.lineTo(b[0], b[1]);
      g.moveTo(a[0], a[1]);
      g.lineTo(c[0], c[1]);
      g.moveTo(a[0], a[1]);
      g.lineTo(d[0], d[1]);
    }
  }
  g.lineWidth = lw;
  g.strokeStyle = `rgba(255,248,205,${alpha})`;
  g.lineJoin = 'round';
  g.stroke();
}

export default {
  id: '04-bathhouse-tile',
  name: 'Bathhouse Tile',
  blurb: 'Glazed cream, sea-green and terracotta tile under shallow water with caustic ripples. Glossy wet soap with warm highlights and contact shadows, enamel signs and brass fittings.',
  fonts: { display: SERIF, ui: 'Lato, sans-serif', displayWeight: 700 },
  palette: {
    bg: '#efe6cc',
    text: '#fff3d6',
    accent: '#bfe9e2',
    team: { player: PLAYER, enemy: TIER },
    swatches: [
      { name: 'cream', color: CREAM },
      { name: 'grout', color: GROUT },
      { name: 'sea', color: SEA },
      { name: 'terra', color: TERRA },
      { name: 'navy', color: NAVY },
      { name: 'brass', color: BRASS },
      { name: 'cobalt', color: PLAYER },
      { name: 'honey', color: '#f2b33a' },
    ],
  },

  background(g, d, ctx) {
    const { w, h } = ctx;
    const T = clamp(Math.round(Math.min(w, h) / 7), 46, 84), gap = 3;
    g.fillStyle = '#9d9178';
    g.fillRect(0, 0, w, h);
    const ox = (w % T) / 2 - T, oy = (h % T) / 2 - T;
    const nx = Math.ceil(w / T) + 2, ny = Math.ceil(h / T) + 2;
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const x = ox + i * T + gap / 2, y = oy + j * T + gap / 2, s = T - gap;
        const hv = hash(i * 3.1 + (d.kind.length), j * 5.7);
        let top = '#f6edd6', bot = '#e4d6b4';
        if ((i + j) % 4 === 0 && hv > 0.3) {
          top = '#86c8b4';
          bot = '#55a28f';
        } else if (hv > 0.92) {
          top = '#dd8456';
          bot = '#b95a35';
        } else if (hv < 0.12) {
          top = '#f0e4c4';
          bot = '#dccc9f';
        }
        g.save();
        g.beginPath();
        g.roundRect(x, y, s, s, 4);
        const f = g.createLinearGradient(x, y, x + s, y + s);
        f.addColorStop(0, top);
        f.addColorStop(1, bot);
        g.fillStyle = f;
        g.fill();
        g.clip();
        // pooled glaze sheen and bevel
        const sh = g.createRadialGradient(x + s * 0.3, y + s * 0.25, 0, x + s * 0.3, y + s * 0.25, s * 0.8);
        sh.addColorStop(0, 'rgba(255,255,255,.4)');
        sh.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = sh;
        g.fillRect(x, y, s, s);
        g.lineWidth = 3;
        g.strokeStyle = 'rgba(255,255,255,.55)';
        g.beginPath();
        g.moveTo(x, y + s);
        g.lineTo(x, y);
        g.lineTo(x + s, y);
        g.stroke();
        g.strokeStyle = 'rgba(80,50,20,.22)';
        g.beginPath();
        g.moveTo(x + s, y);
        g.lineTo(x + s, y + s);
        g.lineTo(x, y + s);
        g.stroke();
        g.restore();
      }
    }
    // shallow water: cool tint, deeper toward the bottom
    const wt = g.createLinearGradient(0, 0, 0, h);
    wt.addColorStop(0, 'rgba(110,205,200,.26)');
    wt.addColorStop(0.6, 'rgba(50,160,170,.3)');
    wt.addColorStop(1, 'rgba(10,90,110,.5)');
    g.fillStyle = wt;
    g.fillRect(0, 0, w, h);
    // caustics
    g.save();
    g.globalCompositeOperation = 'lighter';
    const seed = d.kind.length * 1.7 + Math.round(w) * 0.01;
    g.filter = 'blur(2.5px)';
    caustics(g, w, h, T * 1.5, seed, 0.1, 6);
    g.filter = 'blur(1.2px)';
    caustics(g, w, h, T * 1.5, seed, 0.17, 1.8);
    g.filter = 'blur(1.2px)';
    caustics(g, w, h, T * 0.95, seed + 3, 0.07, 1.3);
    g.filter = 'none';
    const sun = g.createRadialGradient(w * 0.25, -h * 0.1, 0, w * 0.25, -h * 0.1, Math.max(w, h));
    sun.addColorStop(0, 'rgba(255,240,190,.16)');
    sun.addColorStop(1, 'rgba(255,240,190,0)');
    g.fillStyle = sun;
    g.fillRect(0, 0, w, h);
    g.restore();
    // surface glitter and drifting suds specks
    const r = ctx.rng(d.kind.length * 9 + Math.round(h));
    for (let i = 0; i < (w * h) / 20000; i++) {
      g.fillStyle = `rgba(255,255,240,${0.3 + r() * 0.4})`;
      g.beginPath();
      g.arc(r() * w, r() * h, 0.6 + r() * 1.3, 0, TAU);
      g.fill();
    }
    // deep-water edge: keeps cream captions readable
    const dp = g.createLinearGradient(0, h * 0.62, 0, h);
    dp.addColorStop(0, 'rgba(8,48,60,0)');
    dp.addColorStop(1, 'rgba(8,48,60,.72)');
    g.fillStyle = dp;
    g.fillRect(0, 0, w, h);
    const vg = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.4, w / 2, h / 2, Math.hypot(w, h) * 0.6);
    vg.addColorStop(0, 'rgba(0,30,40,0)');
    vg.addColorStop(1, 'rgba(0,30,40,.35)');
    g.fillStyle = vg;
    g.fillRect(0, 0, w, h);
  },

  arena(g, a) {
    g.save();
    g.fillStyle = 'rgba(8,60,80,.26)';
    g.beginPath();
    g.rect(a.cx - a.r * 3, a.cy - a.r * 3, a.r * 6, a.r * 6);
    g.arc(a.cx, a.cy, a.r, 0, TAU, true);
    g.fill('evenodd');
    // brass rim of the basin
    g.shadowColor = 'rgba(20,40,40,.55)';
    g.shadowBlur = 14;
    g.lineWidth = 13;
    g.strokeStyle = brassGrad(g, a.cx - a.r, a.cy - a.r, a.cx + a.r, a.cy + a.r);
    g.beginPath();
    g.arc(a.cx, a.cy, a.r + 4, 0, TAU);
    g.stroke();
    g.shadowColor = 'transparent';
    g.lineWidth = 2;
    g.strokeStyle = 'rgba(255,245,200,.8)';
    g.beginPath();
    g.arc(a.cx, a.cy, a.r + 9, 0, TAU);
    g.stroke();
    g.strokeStyle = 'rgba(70,45,10,.6)';
    g.beginPath();
    g.arc(a.cx, a.cy, a.r - 3, 0, TAU);
    g.stroke();
    g.restore();
  },

  tankUnder() {},

  bubble(g, b, ctx) {
    if (b.kind === 'free') {
      soap(g, b.x, b.y, b.r, { color: '#bfeee6', alpha: 0.3 + 0.55 * (b.depth ?? 0.5), shadow: false }, ctx);
      return;
    }
    soap(g, b.x, b.y, b.r, { color: tintOf(b, ctx.palette), alpha: b.alpha ?? 1 }, ctx);
  },

  pickup(g, p, ctx) {
    soap(g, p.x, p.y, p.r * 1.3, { color: p.color }, ctx);
    g.save();
    g.lineWidth = Math.max(1.6, p.r * 0.18);
    g.strokeStyle = brassGrad(g, p.x - p.r, p.y - p.r, p.x + p.r, p.y + p.r);
    g.beginPath();
    g.arc(p.x, p.y, p.r * 1.55, 0, TAU);
    g.stroke();
    g.lineWidth = 0.9;
    g.strokeStyle = 'rgba(70,45,10,.6)';
    g.beginPath();
    g.arc(p.x, p.y, p.r * 1.66, 0, TAU);
    g.stroke();
    g.fillStyle = 'rgba(255,250,230,.95)';
    g.beginPath();
    g.arc(p.x, p.y, p.r * 0.3, 0, TAU);
    g.fill();
    g.restore();
  },

  projectile(g, p, ctx) {
    const big = p.kind === 'big', tr = p.trail ?? [];
    g.save();
    if (tr.length > 1) {
      const t0 = tr[0];
      g.lineCap = 'round';
      const gr = g.createLinearGradient(t0.x, t0.y, p.x, p.y);
      gr.addColorStop(0, 'rgba(230,250,255,0)');
      gr.addColorStop(1, 'rgba(230,250,255,.85)');
      g.lineWidth = p.r * (big ? 1.4 : 1);
      g.strokeStyle = 'rgba(20,100,120,.25)';
      g.beginPath();
      g.moveTo(t0.x + 2, t0.y + 3);
      g.lineTo(p.x + 2, p.y + 3);
      g.stroke();
      g.strokeStyle = gr;
      g.beginPath();
      g.moveTo(t0.x, t0.y);
      g.lineTo(p.x, p.y);
      g.stroke();
      for (let i = 1; i < tr.length; i += 2) drop(g, tr[i].x, tr[i].y + (i % 2 ? 4 : -4), Math.max(1, tr[i].r * 0.3), tr[i].a);
    }
    g.restore();
    soap(g, p.x, p.y, p.r, { color: p.color }, ctx);
    g.save();
    g.fillStyle = rgba(lighten(p.color, 0.3), 0.9);
    g.beginPath();
    g.arc(p.x, p.y, p.r * 0.4, 0, TAU);
    g.fill();
    g.restore();
  },

  beam(g, b, ctx) {
    const dx = b.x1 - b.x0, dy = b.y1 - b.y0, len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
    const W = b.width, t = b.t, N = 70;
    const half = (u) => W * 0.7 * (0.7 + 0.22 * u + 0.05 * Math.sin(u * 30 - t * 20));
    const C = (u, off = 0) => [b.x0 + dx * u + nx * off, b.y0 + dy * u + ny * off];
    const tube = (k, dxs = 0, dys = 0) => {
      g.beginPath();
      for (let i = 0; i <= N; i++) {
        const u = i / N, p = C(u, half(u) * k);
        i ? g.lineTo(p[0] + dxs, p[1] + dys) : g.moveTo(p[0] + dxs, p[1] + dys);
      }
      for (let i = N; i >= 0; i--) {
        const u = i / N, p = C(u, -half(u) * k);
        g.lineTo(p[0] + dxs, p[1] + dys);
      }
      g.closePath();
    };
    g.save();
    // shadow of the jet on the tile
    tube(1, W * 0.45, W * 0.7);
    g.fillStyle = 'rgba(10,50,60,.28)';
    g.filter = 'blur(5px)';
    g.fill();
    g.filter = 'none';
    // outer spray halo
    tube(1.9);
    g.fillStyle = 'rgba(225,248,255,.16)';
    g.fill();
    tube(1.35);
    g.fillStyle = 'rgba(225,248,255,.28)';
    g.fill();
    // pressurised body
    tube(1);
    const body = g.createLinearGradient(b.x0 + nx * W, b.y0 + ny * W, b.x0 - nx * W, b.y0 - ny * W);
    body.addColorStop(0, 'rgba(40,150,200,.95)');
    body.addColorStop(0.3, 'rgba(150,215,240,.95)');
    body.addColorStop(0.5, 'rgba(255,255,255,1)');
    body.addColorStop(0.72, 'rgba(160,220,242,.95)');
    body.addColorStop(1, 'rgba(30,125,180,.95)');
    g.fillStyle = body;
    g.fill();
    g.lineWidth = 1.5;
    g.strokeStyle = 'rgba(20,100,150,.7)';
    g.stroke();
    // fast streaks inside the jet
    g.lineCap = 'round';
    const r = ctx.rng(12);
    for (let i = 0; i < 16; i++) {
      const off = (r() - 0.5) * 1.5, sp = 1.4 + r() * 1.6, l = 0.07 + r() * 0.12, u0 = (r() + t * sp) % 1, u1 = Math.min(1, u0 + l);
      g.lineWidth = 1 + r() * 1.5;
      g.strokeStyle = r() < 0.5 ? 'rgba(255,255,255,.95)' : 'rgba(80,170,215,.7)';
      const a = C(u0, off * half(u0)), c = C(u1, off * half(u1));
      g.beginPath();
      g.moveTo(a[0], a[1]);
      g.lineTo(c[0], c[1]);
      g.stroke();
    }
    // mist rolling off the jet
    for (let i = 0; i < 26; i++) {
      const u = (r() + t * 0.3) % 1, off = (r() - 0.5) * 2.8 * half(u) * (0.7 + u);
      const [x, y] = C(u, off);
      mist(g, x, y, W * (0.5 + r() * 0.6) * (0.7 + u * 0.9), 0.32);
    }
    // stray droplets thrown sideways
    for (let i = 0; i < 24; i++) {
      const u = r(), side = r() < 0.5 ? -1 : 1, d = half(u) * (1.2 + r() * 1.6);
      const [x, y] = C(u, side * d);
      drop(g, x, y, 1 + r() * 2.1, 0.9);
    }
    // nozzle: brass tip and burst of mist
    mist(g, b.x0, b.y0, W * 1.4, 0.7);
    g.save();
    g.translate(b.x0, b.y0);
    g.rotate(Math.atan2(dy, dx));
    g.fillStyle = brassGrad(g, 0, -W * 0.7, 0, W * 0.7);
    g.beginPath();
    g.roundRect(-W * 0.35, -W * 0.62, W * 0.55, W * 1.24, 4);
    g.fill();
    g.strokeStyle = 'rgba(70,45,10,.7)';
    g.lineWidth = 1.2;
    g.stroke();
    g.restore();
    g.restore();
  },

  impact(g, i, ctx) {
    const k = i.age, fade = 1 - k * k, r = ctx.rng(41 + Math.round(i.r));
    g.save();
    const ripple = (rad, lw, a, sx = 1) => {
      g.save();
      g.translate(i.x, i.y);
      if (sx !== 1) {
        g.rotate(i.angle);
        g.scale(sx, 1);
      }
      g.lineWidth = lw + 2.5;
      g.strokeStyle = `rgba(10,80,100,${0.3 * a})`;
      g.beginPath();
      g.arc(1.5, 2.5, rad, 0, TAU);
      g.stroke();
      g.lineWidth = lw;
      g.strokeStyle = `rgba(240,255,255,${0.95 * a})`;
      g.beginPath();
      g.arc(0, 0, rad, 0, TAU);
      g.stroke();
      g.lineWidth = lw * 0.4;
      g.strokeStyle = `rgba(110,210,225,${0.7 * a})`;
      g.beginPath();
      g.arc(0, 0, rad - lw * 1.1, 0, TAU);
      g.stroke();
      g.restore();
    };
    if (i.kind === 'beam') {
      const back = i.angle + Math.PI;
      for (let n = 0; n < 4; n++) ripple(i.r * (0.35 + n * 0.25 + k * 0.2), 3 - n * 0.5, 1 - n * 0.18, 0.55);
      mist(g, i.x, i.y, i.r * 1.5, 0.75);
      for (let n = 0; n < 8; n++) {
        const a = back + (r() - 0.5) * 2.2, d = i.r * (0.3 + r() * 0.8);
        mist(g, i.x + Math.cos(a) * d, i.y + Math.sin(a) * d, i.r * (0.3 + r() * 0.3), 0.45);
      }
      // splash fan: streaks ending in droplets
      for (let n = 0; n < 34; n++) {
        const a = back + (r() - 0.5) * 2.5, d0 = i.r * (0.15 + r() * 0.25), d1 = d0 + i.r * (0.3 + r() * 0.9) * (1 - Math.abs(a - back) / 2.5);
        g.lineWidth = 1.2 + r() * 1.4;
        g.lineCap = 'round';
        g.strokeStyle = 'rgba(245,255,255,.9)';
        g.beginPath();
        g.moveTo(i.x + Math.cos(a) * d0, i.y + Math.sin(a) * d0);
        g.lineTo(i.x + Math.cos(a) * d1, i.y + Math.sin(a) * d1);
        g.stroke();
        drop(g, i.x + Math.cos(a) * d1, i.y + Math.sin(a) * d1, 1.6 + r() * 2.2);
      }
      g.restore();
      return;
    }
    const big = i.kind === 'burst';
    const R = i.r * (0.65 + k * 0.8);
    ripple(R, big ? 3.6 : 3, fade);
    ripple(R * 0.66, 2.2, fade * 0.9);
    if (big) ripple(R * 1.3, 2, fade * 0.7);
    mist(g, i.x, i.y, R * 0.8, 0.55 * fade);
    // splash crown: spokes ending in droplets
    const n = big ? 22 : 14;
    for (let q = 0; q < n; q++) {
      const a = (q / n) * TAU + r() * 0.4, d0 = R * 0.35, d1 = d0 + i.r * (0.2 + r() * 0.5) * (0.5 + k);
      g.lineWidth = 1.5 + r();
      g.lineCap = 'round';
      g.strokeStyle = `rgba(245,255,255,${0.9 * fade})`;
      g.beginPath();
      g.moveTo(i.x + Math.cos(a) * d0, i.y + Math.sin(a) * d0);
      g.lineTo(i.x + Math.cos(a) * d1, i.y + Math.sin(a) * d1);
      g.stroke();
      drop(g, i.x + Math.cos(a) * d1, i.y + Math.sin(a) * d1, 1.8 + r() * 2.8, fade * 1.1);
    }
    g.restore();
  },

  particle(g, p) {
    drop(g, p.x, p.y, Math.max(1.3, p.r * 1.4), p.alpha);
  },

  pop(g, p) {
    const k = p.age, fade = 1 - k, R = p.r * (1 + k * 1.5);
    g.save();
    g.lineWidth = 3;
    g.strokeStyle = `rgba(10,80,100,${0.3 * fade})`;
    g.beginPath();
    g.arc(p.x + 1.5, p.y + 2, R, 0, TAU);
    g.stroke();
    g.lineWidth = 2.2;
    g.strokeStyle = `rgba(245,255,255,${0.95 * fade})`;
    g.beginPath();
    g.arc(p.x, p.y, R, 0, TAU);
    g.stroke();
    for (let n = 0; n < 9; n++) {
      const a = (n / 9) * TAU + 0.3, d = R * (1.15 + k * 0.5);
      drop(g, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, p.r * (0.07 + 0.04 * (n % 3)) + 1, fade);
    }
    g.restore();
  },

  hud(g, h, ctx) {
    const { w, h: H } = ctx, m = h.minimap, F = ctx.fonts.ui;
    // minimap: an enamel plaque with a glazed map window
    enamel(g, 24, 24, m.w, m.h, 14, { screwR: 3 });
    g.save();
    g.beginPath();
    g.roundRect(40, 40, m.w - 32, m.h - 32, 6);
    const mf = g.createLinearGradient(0, 40, 0, m.h);
    mf.addColorStop(0, '#9bd7c8');
    mf.addColorStop(1, '#5fb3a1');
    g.fillStyle = mf;
    g.fill();
    g.strokeStyle = 'rgba(31,53,71,.6)';
    g.lineWidth = 1.5;
    g.stroke();
    g.clip();
    g.strokeStyle = 'rgba(255,255,255,.35)';
    g.lineWidth = 1;
    for (let x = 40; x < m.w + 8; x += 28) {
      g.beginPath();
      g.moveTo(x, 40);
      g.lineTo(x, m.h + 10);
      g.stroke();
    }
    for (let y = 40; y < m.h + 8; y += 28) {
      g.beginPath();
      g.moveTo(40, y);
      g.lineTo(m.w + 10, y);
      g.stroke();
    }
    g.restore();
    for (const d of m.dots) {
      const x = 50 + d.x * (m.w - 52), y = 50 + d.y * (m.h - 52);
      const c = d.team === 'player' ? PLAYER : TERRA;
      g.fillStyle = c;
      g.strokeStyle = '#fffaf0';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(x, y, 5.5, 0, TAU);
      g.fill();
      g.stroke();
    }
    // level + xp
    enamel(g, w - 316, 24, 292, 56, 14, { screwR: 2.6 });
    ctx.util.text(g, h.level.toUpperCase(), w - 292, 61, { font: SERIF, size: 22, weight: 700, color: NAVY, spacing: 1.5 });
    gauge(g, w - 190, 44, 148, 14, h.xp, '#68d0b8', '#2f9aa0');
    // bottom plate
    enamel(g, 24, H - 104, w - 48, 80, 16, {});
    ctx.util.text(g, h.name, 56, H - 64, { font: SERIF, size: 24, weight: 700, color: NAVY });
    ctx.util.text(g, h.left, w - 56, H - 64, { font: F, size: 17, weight: 700, color: '#8a4528', align: 'right', spacing: 0.4 });
    gauge(g, 56, H - 52, w - 112, 15, h.hp, '#e8b43f', '#d9693f');
  },

  menuTitle(g, m, ctx) {
    g.save();
    g.font = `700 ${m.size + 6}px ${SERIF}`;
    const tw = g.measureText(m.title).width, y = m.cy + 20;
    g.restore();
    enamel(g, m.cx - tw / 2 - 40, y - m.size - 18, tw + 80, m.size + 62, 20, { screwR: 4 });
    g.save();
    g.font = `700 ${m.size + 6}px ${SERIF}`;
    g.textAlign = 'center';
    g.fillStyle = 'rgba(255,255,255,.9)';
    g.fillText(m.title, m.cx + 1.5, y + 2.5);
    const gr = g.createLinearGradient(0, y - m.size, 0, y);
    gr.addColorStop(0, '#2d5670');
    gr.addColorStop(1, '#16293a');
    g.fillStyle = gr;
    g.fillText(m.title, m.cx, y);
    g.restore();
    // brass rule with terracotta bead
    g.save();
    g.fillStyle = brassGrad(g, m.cx - 90, 0, m.cx + 90, 0);
    g.fillRect(m.cx - 90, y + 16, 180, 3);
    g.fillStyle = TERRA;
    g.beginPath();
    g.arc(m.cx, y + 17.5, 5, 0, TAU);
    g.fill();
    g.strokeStyle = 'rgba(70,45,10,.7)';
    g.lineWidth = 1;
    g.stroke();
    g.restore();
  },

  menuButton(g, it, ctx) {
    const { cx, cy, w, h } = it, hov = !!it.hovered;
    const el = (dw, dh) => {
      g.beginPath();
      g.ellipse(cx, cy, w / 2 - dw, h / 2 - dh, 0, 0, TAU);
    };
    g.save();
    g.shadowColor = 'rgba(15,45,55,.55)';
    g.shadowBlur = hov ? 22 : 14;
    g.shadowOffsetY = 6;
    el(0, 0);
    g.fillStyle = brassGrad(g, cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2);
    g.fill();
    g.restore();
    g.save();
    el(0, 0);
    g.lineWidth = 1;
    g.strokeStyle = 'rgba(70,45,10,.8)';
    g.stroke();
    const inset = Math.min(w, h) * 0.1;
    el(inset * 0.9, inset * 0.9);
    g.fillStyle = 'rgba(70,45,10,.75)';
    g.fill();
    el(inset * 1.15, inset * 1.15);
    const f = g.createRadialGradient(cx - w * 0.15, cy - h * 0.22, 0, cx, cy, w * 0.55);
    if (it.primary) {
      f.addColorStop(0, hov ? '#f0946a' : '#e6805a');
      f.addColorStop(1, '#b6502c');
    } else {
      f.addColorStop(0, '#fffaf0');
      f.addColorStop(1, hov ? '#d4e8d8' : '#e2d3ad');
    }
    g.fillStyle = f;
    g.fill();
    g.clip();
    g.lineCap = 'round';
    g.lineWidth = it.primary ? 5 : 3;
    g.strokeStyle = 'rgba(255,255,255,.6)';
    g.beginPath();
    g.ellipse(cx, cy, w / 2 - inset * 2.1, h / 2 - inset * 2.1, 0, Math.PI * 1.08, Math.PI * 1.42);
    g.stroke();
    g.restore();
    if (it.primary) {
      g.save();
      g.lineJoin = 'round';
      g.fillStyle = '#fffaf0';
      g.shadowColor = 'rgba(80,30,10,.5)';
      g.shadowBlur = 5;
      g.shadowOffsetY = 2;
      const s = it.iconSize / 2;
      g.beginPath();
      g.moveTo(cx - s * 0.35, cy - s * 0.62);
      g.lineTo(cx + s * 0.68, cy);
      g.lineTo(cx - s * 0.35, cy + s * 0.62);
      g.closePath();
      g.fill();
      g.restore();
    } else {
      ctx.util.icon(g, it.icon, cx, cy, it.iconSize, NAVY, 2);
    }
    if (hov) {
      const lw = 90;
      g.save();
      g.fillStyle = '#fffaf0';
      g.strokeStyle = NAVY;
      g.lineWidth = 1.5;
      g.beginPath();
      g.roundRect(cx - lw / 2, cy + h / 2 + 8, lw, 22, 5);
      g.fill();
      g.stroke();
      g.restore();
      ctx.util.text(g, it.label.toUpperCase(), cx, cy + h / 2 + 23, { font: ctx.fonts.ui, size: 10, weight: 800, color: NAVY, align: 'center', spacing: 2 });
    }
  },

  infoCard(g, c, ctx) {
    const { w, h } = ctx, F = ctx.fonts.ui, u = ctx.util;
    enamel(g, 10, 10, w - 20, h - 20, 18, { screwR: 3.4 });
    u.text(g, `STYLE ${c.id.slice(0, 2)}`, 36, 56, { font: F, size: 13, weight: 800, color: '#a44e2c', spacing: 3 });
    u.text(g, c.name, 36, 106, { font: SERIF, size: 44, weight: 700, color: NAVY });
    u.wrap(g, c.blurb ?? '', w - 72, `14px ${F}`).forEach((l, i) => u.text(g, l, 36, 138 + i * 20, { font: F, size: 14, color: '#3d4f5c' }));
    const sw = ctx.palette.swatches, n = sw.length, gap = 7, cw = (w - 72 - gap * (n - 1)) / n;
    sw.forEach((s, i) => {
      const x = 36 + i * (cw + gap), y = h - 118;
      g.save();
      g.beginPath();
      g.roundRect(x, y, cw, cw, 4);
      const f = g.createLinearGradient(x, y, x + cw, y + cw);
      f.addColorStop(0, lighten(s.color, 0.22));
      f.addColorStop(1, s.color);
      g.fillStyle = f;
      g.fill();
      g.lineWidth = 2;
      g.strokeStyle = 'rgba(255,255,255,.6)';
      g.stroke();
      g.strokeStyle = 'rgba(31,53,71,.55)';
      g.lineWidth = 1;
      g.stroke();
      g.restore();
      u.text(g, s.name, x + cw / 2, y + cw + 16, { font: F, size: 10.5, weight: 600, color: NAVY, align: 'center' });
    });
    u.text(g, 'Aa  Hellbug 36', 36, h - 32, { font: SERIF, size: 17, weight: 700, color: NAVY });
  },
};
