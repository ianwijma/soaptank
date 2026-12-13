// Style 3: Neon Foam. Near-black water with a faint grid and scanline haze. Bubbles are glowing neon outlines with
// bloom and a faint tinted fill (cyan / hot pink / lime / amber). Hits throw sparks and glowing shockwave rings,
// the beam is a blinding white-core laser with coloured bloom, chromatic fringing and flicker streaks.
import { hsl, mix, lighten, darken, hueOf, rgba, clamp, lerp, TAU } from '../lib/util.js';

const LIGHT = -2.3;
const hash = (a, b) => {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

const CYAN = '#19eaff';
const PINK = '#ff2f9e';
const LIME = '#b8ff3a';
const AMBER = '#ffb52e';
const VOID = '#07060f';
const PLAYER = CYAN;
const TIER = ['#b8ff3a', '#ffe03a', '#ffa62e', '#ff6a3a', '#ff3d8f', '#e03dff', '#8a5cff', '#ff9bd2'];
const MONO = '"DejaVu Sans Mono", monospace';

function tintOf(b, pal) {
  const hex = b.base;
  const n = parseInt(hex.slice(1), 16);
  const lum = (0.3 * ((n >> 16) & 255) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255)) / 255;
  const h = hueOf(hex);
  const tint = b.team === 'player' ? pal.team.player : b.team === 'enemy' ? pal.team.enemy[clamp(b.tier - 1, 0, 7)] : null;
  if (!tint) return AMBER;
  if (h > 150 && h < 260) return mix(tint, VOID, clamp(0.5 - lum, 0, 0.5) * 1.1);
  return mix(AMBER, tint, 0.08);
}

/** Neon bubble: faint fill, layered bloom, a coloured line with a hot inner core. */
function neon(g, x, y, r, o, ctx) {
  const px = ctx.px, rp = r * px, col = o.color, st = o.strength ?? 1;
  const L = LIGHT - ctx.rot;
  g.save();
  g.globalAlpha *= o.alpha ?? 1;
  const fill = g.createRadialGradient(x, y, 0, x, y, r);
  fill.addColorStop(0, rgba(col, 0.06));
  fill.addColorStop(0.7, rgba(col, 0.13));
  fill.addColorStop(1, rgba(col, 0.36));
  g.fillStyle = fill;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
  g.globalCompositeOperation = 'lighter';
  const lw = Math.max(1.2 / px, r * 0.05);
  if (rp >= 3) {
    for (const [k, a] of [[7, 0.05], [3.6, 0.1], [1.9, 0.22]]) {
      g.lineWidth = lw * k;
      g.strokeStyle = rgba(col, a * st);
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.stroke();
    }
  }
  g.lineWidth = lw;
  g.strokeStyle = rgba(lighten(col, 0.1), 0.95);
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.stroke();
  if (rp >= 5) {
    g.lineWidth = Math.max(0.8 / px, lw * 0.35);
    g.strokeStyle = rgba(lighten(col, 0.75), 0.85);
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.stroke();
  }
  if (rp > 9) {
    // inner echo ring and a bright arc where the light hits
    g.lineWidth = Math.max(0.8 / px, lw * 0.4);
    g.strokeStyle = rgba(col, 0.28);
    g.beginPath();
    g.arc(x, y, r * 0.8, 0, TAU);
    g.stroke();
    g.lineCap = 'round';
    g.lineWidth = lw * 1.7;
    g.strokeStyle = 'rgba(255,255,255,.9)';
    g.beginPath();
    g.arc(x, y, r * 0.86, L - 0.35, L + 0.35);
    g.stroke();
    g.lineWidth = lw * 5;
    g.strokeStyle = rgba(col, 0.16);
    g.beginPath();
    g.arc(x, y, r * 0.86, L - 0.5, L + 0.5);
    g.stroke();
  }
  g.restore();
}

function bloom(g, x, y, R, color, a) {
  const gl = g.createRadialGradient(x, y, 0, x, y, R);
  gl.addColorStop(0, rgba(color, a));
  gl.addColorStop(0.4, rgba(color, a * 0.35));
  gl.addColorStop(1, rgba(color, 0));
  g.fillStyle = gl;
  g.beginPath();
  g.arc(x, y, R, 0, TAU);
  g.fill();
}

/** Stroke the current path function with layered bloom (additive). */
function glowPath(g, pathFn, color, lw, a = 1) {
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const [k, al] of [[6, 0.06], [3, 0.12], [1.6, 0.3]]) {
    g.lineWidth = lw * k;
    g.strokeStyle = rgba(color, al * a);
    pathFn();
    g.stroke();
  }
  g.lineWidth = lw;
  g.strokeStyle = rgba(color, a);
  pathFn();
  g.stroke();
  g.lineWidth = lw * 0.4;
  g.strokeStyle = rgba(lighten(color, 0.8), a);
  pathFn();
  g.stroke();
  g.restore();
}

function panel(g, x, y, w, h, r, color = CYAN, fillA = 0.55) {
  const p = () => {
    g.beginPath();
    g.roundRect(x, y, w, h, r);
  };
  g.save();
  p();
  const f = g.createLinearGradient(0, y, 0, y + h);
  f.addColorStop(0, `rgba(14,12,34,${fillA + 0.15})`);
  f.addColorStop(1, `rgba(6,5,16,${fillA + 0.2})`);
  g.fillStyle = f;
  g.fill();
  g.restore();
  glowPath(g, p, color, 1.3, 0.8);
}

function segBar(g, x, y, w, h, frac, c0, c1, seg = 14) {
  const n = Math.floor(w / seg), gap = 3, sw = (w - gap * (n - 1)) / n;
  g.save();
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), on = (i + 0.5) / n <= frac;
    const c = mix(c0, c1, t);
    g.fillStyle = on ? c : 'rgba(120,130,190,.14)';
    if (on) {
      g.shadowColor = c;
      g.shadowBlur = 8;
    }
    g.beginPath();
    g.roundRect(x + i * (sw + gap), y, sw, h, 2);
    g.fill();
    g.shadowBlur = 0;
  }
  g.restore();
}

export default {
  id: '03-neon-foam',
  name: 'Neon Foam',
  blurb: 'Near-black water over a faint grid and scanline haze. Bubbles are bloom-lit neon outlines, hits throw sparks and shockwave rings, the beam is a white-hot laser with chromatic fringe.',
  fonts: { display: 'Lato, sans-serif', ui: 'Lato, sans-serif', displayWeight: 900 },
  palette: {
    bg: VOID,
    text: '#e6f4ff',
    accent: CYAN,
    team: { player: PLAYER, enemy: TIER },
    swatches: [
      { name: 'void', color: '#07060f' },
      { name: 'haze', color: '#241446' },
      { name: 'cyan', color: CYAN },
      { name: 'pink', color: PINK },
      { name: 'lime', color: LIME },
      { name: 'amber', color: AMBER },
      { name: 'violet', color: '#8a5cff' },
      { name: 'white', color: '#ffffff' },
    ],
  },

  background(g, d, ctx) {
    const { w, h } = ctx;
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#0a0a1c');
    gr.addColorStop(0.6, '#07060f');
    gr.addColorStop(1, '#0b0620');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    g.save();
    g.globalCompositeOperation = 'lighter';
    const haze = (fx, fy, rad, c, a) => {
      const b = g.createRadialGradient(w * fx, h * fy, 0, w * fx, h * fy, Math.max(w, h) * rad);
      b.addColorStop(0, rgba(c, a));
      b.addColorStop(1, rgba(c, 0));
      g.fillStyle = b;
      g.fillRect(0, 0, w, h);
    };
    haze(0.12, 0.1, 0.6, '#1a6dff', 0.1);
    haze(0.9, 0.9, 0.6, '#ff2f9e', 0.1);
    haze(0.6, 0.45, 0.4, '#19eaff', 0.035);
    // grid: horizon-less, fading toward the middle
    const step = clamp(Math.round(Math.min(w, h) / 9), 36, 64);
    g.lineWidth = 1;
    for (let x = step / 2; x < w; x += step) {
      g.strokeStyle = 'rgba(90,150,255,.07)';
      g.beginPath();
      g.moveTo(x + 0.5, 0);
      g.lineTo(x + 0.5, h);
      g.stroke();
    }
    for (let y = step / 2; y < h; y += step) {
      g.strokeStyle = 'rgba(90,150,255,.07)';
      g.beginPath();
      g.moveTo(0, y + 0.5);
      g.lineTo(w, y + 0.5);
      g.stroke();
    }
    g.fillStyle = 'rgba(120,200,255,.14)';
    for (let x = step / 2; x < w; x += step) for (let y = step / 2; y < h; y += step) g.fillRect(x - 1, y - 1, 3, 3);
    g.restore();
    // scanlines
    g.fillStyle = 'rgba(0,0,0,.2)';
    for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1.5);
    // drifting motes
    const r = ctx.rng(d.kind.length * 5 + Math.round(h));
    for (let i = 0; i < (w * h) / 22000; i++) {
      g.fillStyle = `rgba(${r() < 0.5 ? '120,230,255' : '255,120,200'},${0.15 + r() * 0.3})`;
      g.beginPath();
      g.arc(r() * w, r() * h, 0.6 + r() * 1.2, 0, TAU);
      g.fill();
    }
    const vg = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) * 0.6);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,6,.6)');
    g.fillStyle = vg;
    g.fillRect(0, 0, w, h);
  },

  arena(g, a) {
    const p = (r) => () => {
      g.beginPath();
      g.arc(a.cx, a.cy, r, 0, TAU);
    };
    g.save();
    const inner = g.createRadialGradient(a.cx, a.cy, a.r * 0.7, a.cx, a.cy, a.r);
    inner.addColorStop(0, 'rgba(25,234,255,0)');
    inner.addColorStop(1, 'rgba(25,234,255,.1)');
    g.fillStyle = inner;
    p(a.r)();
    g.fill();
    glowPath(g, p(a.r), CYAN, 2.2, 0.9);
    g.setLineDash([2, 12]);
    g.lineWidth = 1.5;
    g.strokeStyle = 'rgba(25,234,255,.5)';
    p(a.r - 20)();
    g.stroke();
    g.setLineDash([]);
    // tick marks
    g.strokeStyle = 'rgba(255,47,158,.75)';
    g.lineWidth = 2;
    for (let i = 0; i < 24; i++) {
      const an = (i / 24) * TAU;
      g.beginPath();
      g.moveTo(a.cx + Math.cos(an) * (a.r + 6), a.cy + Math.sin(an) * (a.r + 6));
      g.lineTo(a.cx + Math.cos(an) * (a.r + 14), a.cy + Math.sin(an) * (a.r + 14));
      g.stroke();
    }
    g.restore();
  },

  tankUnder(g, t) {
    const tint = t.team === 'player' ? PLAYER : TIER[clamp(t.tier - 1, 0, 7)];
    g.save();
    g.globalCompositeOperation = 'lighter';
    bloom(g, 0, 0, t.extent * 1.3, tint, 0.12);
    g.restore();
  },

  bubble(g, b, ctx) {
    if (b.kind === 'free') {
      neon(g, b.x, b.y, b.r, { color: '#5fa8ff', alpha: 0.2 + 0.4 * (b.depth ?? 0.5), strength: 0.5 }, ctx);
      return;
    }
    neon(g, b.x, b.y, b.r, { color: tintOf(b, ctx.palette), alpha: b.alpha ?? 1, strength: b.kind === 'debris' ? 1.3 : 1 }, ctx);
  },

  pickup(g, p, ctx) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    bloom(g, p.x, p.y, p.r * 3.4, p.color, 0.4);
    g.restore();
    neon(g, p.x, p.y, p.r * 1.15, { color: p.color, strength: 1.6 }, ctx);
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = rgba(lighten(p.color, 0.7), 0.95);
    g.beginPath();
    g.arc(p.x, p.y, p.r * 0.34, 0, TAU);
    g.fill();
    g.restore();
  },

  projectile(g, p, ctx) {
    const big = p.kind === 'big', tr = p.trail ?? [];
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.lineCap = 'round';
    if (tr.length) {
      const t0 = tr[0];
      const gr = g.createLinearGradient(t0.x, t0.y, p.x, p.y);
      gr.addColorStop(0, rgba(p.color, 0));
      gr.addColorStop(1, rgba(p.color, 0.9));
      for (const [k, a] of [[big ? 1.6 : 1.1, 0.25], [big ? 0.7 : 0.45, 1]]) {
        g.lineWidth = p.r * k;
        g.strokeStyle = a === 1 ? gr : rgba(p.color, 0.18);
        g.beginPath();
        g.moveTo(t0.x, t0.y);
        g.lineTo(p.x, p.y);
        g.stroke();
      }
      // streaks
      g.lineWidth = 1.1;
      for (const o of [-0.5, 0.5, 0]) {
        g.strokeStyle = gr;
        const nx = -Math.sin(p.angle) * o * p.r, ny = Math.cos(p.angle) * o * p.r;
        g.beginPath();
        g.moveTo(t0.x + nx, t0.y + ny);
        g.lineTo(p.x + nx, p.y + ny);
        g.stroke();
      }
    }
    bloom(g, p.x, p.y, p.r * (big ? 4.2 : 3.4), p.color, 0.6);
    g.restore();
    neon(g, p.x, p.y, p.r, { color: p.color, strength: 2 }, ctx);
    g.save();
    g.globalCompositeOperation = 'lighter';
    bloom(g, p.x, p.y, p.r * 0.75, '#ffffff', 0.95);
    g.restore();
  },

  beam(g, b, ctx) {
    const dx = b.x1 - b.x0, dy = b.y1 - b.y0, len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
    const W = b.width, t = b.t;
    const flick = 0.88 + 0.12 * Math.sin(t * 61) * Math.sin(t * 17);
    const line = (off, from = 0, to = 1) => {
      g.beginPath();
      g.moveTo(b.x0 + dx * from + nx * off, b.y0 + dy * from + ny * off);
      g.lineTo(b.x0 + dx * to + nx * off, b.y0 + dy * to + ny * off);
    };
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.lineCap = 'round';
    // wide bloom
    for (const [k, a, c] of [[7, 0.05, PINK], [4.6, 0.08, PINK], [3, 0.12, '#ff5fb8'], [2, 0.18, '#ff90d0']]) {
      g.lineWidth = W * k;
      g.strokeStyle = rgba(c, a * flick);
      line(0);
      g.stroke();
    }
    // chromatic fringing: magenta and cyan fringes either side of the white core
    g.lineWidth = W * 0.55;
    g.strokeStyle = rgba('#ff2f6d', 0.85 * flick);
    line(W * 0.2);
    g.stroke();
    g.strokeStyle = rgba('#19eaff', 0.85 * flick);
    line(-W * 0.2);
    g.stroke();
    // white-hot core
    g.lineWidth = W * 0.5;
    g.strokeStyle = 'rgba(255,255,255,.95)';
    line(0);
    g.stroke();
    g.lineWidth = W * 0.9;
    g.strokeStyle = 'rgba(255,230,245,.35)';
    line(0);
    g.stroke();
    // flicker streaks: short bright dashes sliding along, plus hairlines off the axis
    const r = ctx.rng(14);
    for (let i = 0; i < 26; i++) {
      const off = (r() - 0.5) * W * 2.6, sp = 0.6 + r() * 1.6, l = 0.04 + r() * 0.12;
      const u0 = (r() + t * sp) % 1, u1 = Math.min(1, u0 + l);
      g.lineWidth = 1 + r() * 1.4;
      g.strokeStyle = r() < 0.5 ? 'rgba(255,255,255,.85)' : r() < 0.5 ? 'rgba(80,235,255,.85)' : 'rgba(255,90,190,.85)';
      line(off, u0, u1);
      g.stroke();
    }
    // muzzle flare
    bloom(g, b.x0, b.y0, W * 3.2, '#ff7fc4', 0.75);
    bloom(g, b.x0, b.y0, W * 1.2, '#ffffff', 0.95);
    g.lineWidth = 1.4;
    g.strokeStyle = 'rgba(255,255,255,.75)';
    g.beginPath();
    g.moveTo(b.x0 - nx * W * 1.1, b.y0 - ny * W * 1.1);
    g.lineTo(b.x0 + nx * W * 1.1, b.y0 + ny * W * 1.1);
    g.stroke();
    g.beginPath();
    g.moveTo(b.x0 - ux * W * 2.6, b.y0 - uy * W * 2.6);
    g.lineTo(b.x0 + ux * W * 2.6, b.y0 + uy * W * 2.6);
    g.stroke();
    g.restore();
  },

  impact(g, i, ctx) {
    const k = i.age, fade = Math.pow(1 - k, 1.1), r = ctx.rng(17 + Math.round(i.r));
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.lineCap = 'round';
    const ring = (rad, lw, c, a, sx = 1) => {
      g.save();
      g.translate(i.x, i.y);
      if (sx !== 1) {
        g.rotate(i.angle);
        g.scale(sx, 1);
      }
      glowPath(g, () => {
        g.beginPath();
        g.arc(0, 0, rad, 0, TAU);
      }, c, lw, a);
      g.restore();
    };
    const spark = (a, d0, d1, c, lw) => {
      const x0 = i.x + Math.cos(a) * d0, y0 = i.y + Math.sin(a) * d0, x1 = i.x + Math.cos(a) * d1, y1 = i.y + Math.sin(a) * d1;
      const gr = g.createLinearGradient(x0, y0, x1, y1);
      gr.addColorStop(0, rgba(c, 0));
      gr.addColorStop(0.5, rgba(c, 0.9));
      gr.addColorStop(1, 'rgba(255,255,255,1)');
      g.lineWidth = lw;
      g.strokeStyle = gr;
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.stroke();
    };
    const PAL = [CYAN, PINK, LIME, AMBER];
    if (i.kind === 'beam') {
      const back = i.angle + Math.PI;
      bloom(g, i.x, i.y, i.r * 1.3, '#ff6ac0', 0.7);
      bloom(g, i.x, i.y, i.r * 0.55, '#ffffff', 1);
      for (let n = 0; n < 3; n++) ring(i.r * (0.35 + n * 0.28 + k * 0.2), 1.6 - n * 0.3, [PINK, CYAN, '#ffffff'][n], 0.9 - n * 0.2, 0.45);
      for (let n = 0; n < 38; n++) {
        const a = back + (r() - 0.5) * 2.5, d0 = i.r * (0.1 + r() * 0.3), d1 = d0 + i.r * (0.35 + r() * 1.0) * (1 - Math.abs(a - back) / 2.2);
        spark(a, d0, d1, PAL[n % 4], 1 + r() * 1.5);
      }
      g.restore();
      return;
    }
    const big = i.kind === 'burst';
    const R = i.r * (0.35 + k * 0.95);
    bloom(g, i.x, i.y, R * 1.4, i.color, 0.6 * fade);
    bloom(g, i.x, i.y, i.r * 0.5 * (1 - k * 0.6), '#ffffff', 0.95 * fade);
    ring(R, big ? 2.6 : 2, CYAN, fade);
    ring(R * 0.62, 1.6, PINK, fade * 0.9);
    if (big) ring(R * 1.35, 1.4, LIME, fade * 0.7);
    const n = big ? 26 : 16;
    for (let q = 0; q < n; q++) {
      const a = (q / n) * TAU + r() * 0.4, d0 = R * (0.4 + k * 0.5 + r() * 0.2), d1 = d0 + i.r * (0.2 + r() * 0.55) * (0.5 + 0.5 * fade);
      g.globalAlpha = fade;
      spark(a, d0, d1, PAL[q % 4], 1.2 + r() * 1.4);
    }
    g.globalAlpha = 1;
    g.restore();
  },

  particle(g, p) {
    const h = hash(p.x, p.y), c = [CYAN, PINK, LIME, AMBER][Math.floor(h * 4)];
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha *= p.alpha;
    bloom(g, p.x, p.y, p.r * 4, c, 0.5);
    g.fillStyle = rgba(lighten(c, 0.75), 1);
    g.beginPath();
    g.arc(p.x, p.y, Math.max(0.9, p.r * 0.8), 0, TAU);
    g.fill();
    g.restore();
  },

  pop(g, p) {
    const k = p.age, fade = 1 - k, R = p.r * (1 + k * 1.4);
    g.save();
    glowPath(g, () => {
      g.setLineDash([R * 0.5, R * 0.26]);
      g.beginPath();
      g.arc(p.x, p.y, R, 0, TAU);
    }, CYAN, 1.8, fade);
    g.setLineDash([]);
    g.globalCompositeOperation = 'lighter';
    for (let n = 0; n < 10; n++) {
      const a = (n / 10) * TAU + 0.2, d = R * (1.2 + k * 0.8);
      g.fillStyle = rgba([CYAN, PINK, LIME][n % 3], fade);
      g.beginPath();
      g.arc(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, 1.6, 0, TAU);
      g.fill();
    }
    g.restore();
  },

  hud(g, h, ctx) {
    const { w, h: H } = ctx, F = ctx.fonts.ui, m = h.minimap;
    // minimap: radar grid
    panel(g, 24, 24, m.w, m.h, 10, CYAN, 0.45);
    g.save();
    g.strokeStyle = 'rgba(25,234,255,.14)';
    g.lineWidth = 1;
    for (let i = 1; i < 6; i++) {
      g.beginPath();
      g.moveTo(24 + (m.w / 6) * i, 28);
      g.lineTo(24 + (m.w / 6) * i, 20 + m.h);
      g.stroke();
    }
    for (let i = 1; i < 4; i++) {
      g.beginPath();
      g.moveTo(28, 24 + (m.h / 4) * i);
      g.lineTo(20 + m.w, 24 + (m.h / 4) * i);
      g.stroke();
    }
    g.restore();
    for (const d of m.dots) {
      const x = 40 + d.x * (m.w - 32), y = 40 + d.y * (m.h - 32);
      const c = d.team === 'player' ? CYAN : PINK;
      g.save();
      g.globalCompositeOperation = 'lighter';
      bloom(g, x, y, 14, c, 0.7);
      g.fillStyle = lighten(c, 0.8);
      g.beginPath();
      g.arc(x, y, 3.4, 0, TAU);
      g.fill();
      g.restore();
    }
    ctx.util.text(g, 'RADAR', 36, 20 + m.h - 8, { font: MONO, size: 10, color: 'rgba(25,234,255,.7)', spacing: 2 });
    // level + xp
    panel(g, w - 316, 24, 292, 52, 10, PINK, 0.5);
    ctx.util.text(g, h.level.toUpperCase(), w - 296, 59, { font: MONO, size: 21, weight: 700, color: '#ffd5ee', spacing: 2 });
    segBar(g, w - 190, 40, 154, 14, h.xp, '#ff2f9e', '#ffb52e', 9);
    // bottom plate
    panel(g, 24, H - 100, w - 48, 76, 12, CYAN, 0.5);
    ctx.util.text(g, h.name.toUpperCase(), 52, H - 62, { font: F, size: 19, weight: 900, color: '#e6fbff', spacing: 3.5 });
    ctx.util.text(g, h.left.toUpperCase(), w - 52, H - 62, { font: MONO, size: 14, weight: 700, color: LIME, align: 'right', spacing: 1.5 });
    segBar(g, 52, H - 50, w - 104, 14, h.hp, CYAN, LIME, 16);
  },

  menuTitle(g, m, ctx) {
    g.save();
    g.font = `900 ${m.size + 6}px ${ctx.fonts.display}`;
    g.textAlign = 'center';
    g.letterSpacing = '4px';
    const y = m.cy + 22, T = m.title.toUpperCase();
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = 'rgba(255,47,158,.85)';
    g.fillText(T, m.cx - 3, y + 1);
    g.fillStyle = 'rgba(25,234,255,.85)';
    g.fillText(T, m.cx + 3, y - 1);
    g.globalCompositeOperation = 'source-over';
    g.shadowColor = 'rgba(255,47,158,.9)';
    g.shadowBlur = 30;
    g.fillStyle = 'rgba(255,255,255,.16)';
    g.fillText(T, m.cx, y);
    g.shadowColor = 'rgba(25,234,255,.9)';
    g.shadowBlur = 14;
    g.lineWidth = 2.2;
    g.strokeStyle = '#ffffff';
    g.lineJoin = 'round';
    g.strokeText(T, m.cx, y);
    g.restore();
    glowPath(g, () => {
      g.beginPath();
      g.moveTo(m.cx - 120, y + 32);
      g.lineTo(m.cx + 120, y + 32);
    }, AMBER, 1.6, 0.9);
  },

  menuButton(g, it, ctx) {
    const { cx, cy, w, h } = it, hov = !!it.hovered;
    const col = it.primary ? PINK : hov ? LIME : CYAN;
    const p = () => {
      g.beginPath();
      g.ellipse(cx, cy, w / 2, h / 2, 0, 0, TAU);
    };
    g.save();
    p();
    const f = g.createRadialGradient(cx, cy, 0, cx, cy, w * 0.6);
    f.addColorStop(0, rgba(col, it.primary ? 0.34 : 0.16));
    f.addColorStop(1, rgba('#07060f', 0.7));
    g.fillStyle = f;
    g.fill();
    g.restore();
    glowPath(g, p, col, it.primary ? 2.2 : 1.6, hov ? 1 : 0.85);
    if (it.primary) {
      g.save();
      g.lineJoin = 'round';
      const s = it.iconSize / 2;
      glowPath(g, () => {
        g.beginPath();
        g.moveTo(cx - s * 0.35, cy - s * 0.62);
        g.lineTo(cx + s * 0.68, cy);
        g.lineTo(cx - s * 0.35, cy + s * 0.62);
        g.closePath();
      }, '#ffffff', 2.2, 1);
      g.restore();
    } else {
      g.save();
      g.shadowColor = col;
      g.shadowBlur = 10;
      ctx.util.icon(g, it.icon, cx, cy, it.iconSize, '#eaffff', 1.8);
      g.restore();
    }
    if (hov) ctx.util.text(g, it.label.toUpperCase(), cx, cy + h / 2 + 22, { font: MONO, size: 11, weight: 700, color: LIME, align: 'center', spacing: 3 });
  },
};
