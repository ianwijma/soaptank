// Style 2: Glass Lather. Bright daylight water in pearl / mint / sky. Bubbles are frosted glass beads (milky
// fill, soft inner shadow, bright rim light, gentle drop shadow). Hits burst into foamy white lather puffs and the
// beam is a dense pressurised stream of white-blue foam. UI is frosted glass panels with generous corners.
import { hsl, mix, lighten, darken, hueOf, rgba, clamp, lerp, TAU } from '../lib/util.js';

const LIGHT = -2.3; // world angle towards the key light (up and left)
const hash = (a, b) => {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

const PLAYER = '#14b4e8';
const TIER = ['#2fc28a', '#2f9be0', '#6f6be8', '#b05bd9', '#e8559f', '#f0703f', '#e9a21f', '#b4ad1c'];
const INK = '#1d4b63';
const SHADE = '#14405c';

function tintOf(b, pal) {
  const hex = b.base;
  const n = parseInt(hex.slice(1), 16);
  const lum = (0.3 * ((n >> 16) & 255) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255)) / 255;
  const h = hueOf(hex);
  const tint = b.team === 'player' ? pal.team.player : b.team === 'enemy' ? pal.team.enemy[clamp(b.tier - 1, 0, 7)] : null;
  if (!tint) return mix(hex, '#ffffff', 0.1);
  if (h > 150 && h < 260) return mix(tint, SHADE, clamp(0.5 - lum, 0, 0.5) * 0.9);
  return mix(hex, tint, 0.1);
}

/** One frosted glass bead. o: color, alpha, milk (0..1 frostiness), shadow (bool). */
function glass(g, x, y, r, o, ctx) {
  const px = ctx.px, rp = r * px, col = o.color, milk = o.milk ?? 1;
  const L = LIGHT - ctx.rot, lx = Math.cos(L), ly = Math.sin(L);
  g.save();
  g.globalAlpha *= o.alpha ?? 1;
  // drop shadow (screen space: always falls down and right) carried by a faint tinted fill
  g.save();
  if (o.shadow !== false && rp > 4) {
    g.shadowColor = 'rgba(24,84,126,.3)';
    g.shadowBlur = rp * 0.55;
    g.shadowOffsetX = rp * 0.1;
    g.shadowOffsetY = rp * 0.2;
  }
  g.fillStyle = rgba(mix(col, '#ffffff', 0.35), 0.4);
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
  g.restore();
  if (rp < 3) {
    g.lineWidth = Math.max(1 / px, r * 0.3);
    g.strokeStyle = rgba(lighten(col, 0.5), 0.9);
    g.stroke();
    g.restore();
    return;
  }
  g.save();
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.clip();
  // milky body: bright at the light side, tinted towards the rim
  const body = g.createRadialGradient(x + lx * r * 0.3, y + ly * r * 0.3, 0, x + lx * r * 0.1, y + ly * r * 0.1, r * 1.15);
  body.addColorStop(0, `rgba(255,255,255,${0.7 * milk})`);
  body.addColorStop(0.5, rgba(mix(col, '#ffffff', 0.55), 0.34 * milk + 0.1));
  body.addColorStop(1, rgba(col, 0.6));
  g.fillStyle = body;
  g.fillRect(x - r, y - r, r * 2, r * 2);
  // soft inner shadow on the side away from the light
  const inner = g.createRadialGradient(x + lx * r * 0.32, y + ly * r * 0.32, r * 0.55, x + lx * r * 0.32, y + ly * r * 0.32, r * 1.45);
  inner.addColorStop(0, rgba(darken(col, 0.5), 0));
  inner.addColorStop(1, rgba(darken(col, 0.45), 0.34));
  g.fillStyle = inner;
  g.fillRect(x - r, y - r, r * 2, r * 2);
  // refracted light pooling at the far side
  const bounce = g.createRadialGradient(x - lx * r * 0.62, y - ly * r * 0.62, 0, x - lx * r * 0.62, y - ly * r * 0.62, r * 0.7);
  bounce.addColorStop(0, 'rgba(255,255,255,.62)');
  bounce.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = bounce;
  g.fillRect(x - r, y - r, r * 2, r * 2);
  g.restore();
  // rim: bright on the lit side, a hairline of deeper tint outside for definition on pale water
  g.lineWidth = Math.max(0.9 / px, r * 0.022);
  g.strokeStyle = rgba(darken(col, 0.25), 0.42);
  g.beginPath();
  g.arc(x, y, r + g.lineWidth * 0.4, 0, TAU);
  g.stroke();
  const rim = g.createLinearGradient(x + lx * r, y + ly * r, x - lx * r, y - ly * r);
  rim.addColorStop(0, 'rgba(255,255,255,1)');
  rim.addColorStop(0.55, 'rgba(255,255,255,.55)');
  rim.addColorStop(1, 'rgba(255,255,255,.8)');
  g.lineWidth = Math.max(1.2 / px, r * 0.05);
  g.strokeStyle = rim;
  g.beginPath();
  g.arc(x, y, r - g.lineWidth * 0.5, 0, TAU);
  g.stroke();
  // frosted streak + crisp spark
  g.lineCap = 'round';
  g.lineWidth = Math.max(1.4 / px, r * 0.1);
  g.strokeStyle = 'rgba(255,255,255,.55)';
  g.beginPath();
  g.arc(x, y, r * 0.74, L - 0.55, L + 0.55);
  g.stroke();
  if (rp > 8) {
    g.fillStyle = 'rgba(255,255,255,.95)';
    g.beginPath();
    g.ellipse(x + lx * r * 0.48, y + ly * r * 0.48, r * 0.12, r * 0.06, L + Math.PI / 2, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,.8)';
    g.beginPath();
    g.arc(x - lx * r * 0.45 + ly * r * 0.2, y - ly * r * 0.45 - lx * r * 0.2, r * 0.045, 0, TAU);
    g.fill();
  }
  g.restore();
}

/** A lather puff: a white sphere of foam with a cool blue shaded underside. */
function puff(g, x, y, r, a = 1) {
  if (r < 0.3 || a <= 0) return;
  g.save();
  g.globalAlpha *= a;
  g.shadowColor = 'rgba(30,100,150,.28)';
  g.shadowBlur = r * 0.7;
  g.shadowOffsetY = r * 0.22;
  const gr = g.createRadialGradient(x - r * 0.3, y - r * 0.38, 0, x, y, r);
  gr.addColorStop(0, '#ffffff');
  gr.addColorStop(0.55, '#f2fafe');
  gr.addColorStop(1, '#b9dcee');
  g.fillStyle = gr;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
  g.shadowColor = 'transparent';
  g.lineWidth = Math.max(0.7, r * 0.06);
  g.strokeStyle = 'rgba(90,150,190,.35)';
  g.stroke();
  if (r > 3.5) {
    g.fillStyle = 'rgba(255,255,255,.95)';
    g.beginPath();
    g.arc(x - r * 0.36, y - r * 0.42, r * 0.17, 0, TAU);
    g.fill();
  }
  g.restore();
}

function glassPanel(g, x, y, w, h, r, o = {}) {
  g.save();
  g.shadowColor = 'rgba(24,84,126,.26)';
  g.shadowBlur = 24;
  g.shadowOffsetY = 8;
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  const fill = g.createLinearGradient(0, y, 0, y + h);
  fill.addColorStop(0, `rgba(255,255,255,${o.a0 ?? 0.7})`);
  fill.addColorStop(1, `rgba(236,248,252,${o.a1 ?? 0.45})`);
  g.fillStyle = fill;
  g.fill();
  g.shadowColor = 'transparent';
  g.lineWidth = 1.5;
  g.strokeStyle = 'rgba(255,255,255,.95)';
  g.stroke();
  // inner bottom shade
  g.save();
  g.clip();
  const sh = g.createLinearGradient(0, y + h * 0.6, 0, y + h);
  sh.addColorStop(0, 'rgba(60,140,180,0)');
  sh.addColorStop(1, 'rgba(60,140,180,.14)');
  g.fillStyle = sh;
  g.fillRect(x, y, w, h);
  g.restore();
  g.lineWidth = 1;
  g.strokeStyle = 'rgba(70,150,190,.28)';
  g.beginPath();
  g.roundRect(x - 0.5, y - 0.5, w + 1, h + 1, r + 0.5);
  g.stroke();
  g.restore();
}

function glossBar(g, x, y, w, h, frac, c0, c1) {
  g.save();
  g.beginPath();
  g.roundRect(x, y, w, h, h / 2);
  g.fillStyle = 'rgba(40,110,150,.16)';
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,.8)';
  g.lineWidth = 1;
  g.stroke();
  g.clip();
  const fw = Math.max(h, w * frac);
  const gr = g.createLinearGradient(x, 0, x + w, 0);
  gr.addColorStop(0, c0);
  gr.addColorStop(1, c1);
  g.fillStyle = gr;
  g.beginPath();
  g.roundRect(x, y, fw, h, h / 2);
  g.fill();
  const gl = g.createLinearGradient(0, y, 0, y + h);
  gl.addColorStop(0, 'rgba(255,255,255,.7)');
  gl.addColorStop(0.5, 'rgba(255,255,255,.1)');
  gl.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gl;
  g.fillRect(x, y, fw, h);
  g.restore();
}

export default {
  id: '02-glass-lather',
  name: 'Glass Lather',
  blurb: 'Daylight pearl, mint and sky water. Frosted glass beads with soft inner shadows and bright rim light, foamy white lather on every hit, frosted panels.',
  fonts: { display: 'Lato, sans-serif', ui: 'Lato, sans-serif', displayWeight: 800 },
  palette: {
    bg: '#eefaf7',
    text: INK,
    accent: '#2aa3c4',
    team: { player: PLAYER, enemy: TIER },
    swatches: [
      { name: 'pearl', color: '#f4fbf9' },
      { name: 'mint', color: '#bdeedc' },
      { name: 'sky', color: '#a6d8f4' },
      { name: 'lather', color: '#ffffff' },
      { name: 'teal', color: '#1fa6c8' },
      { name: 'deep', color: '#1d4b63' },
      { name: 'coral', color: '#f0703f' },
      { name: 'sun', color: '#e9a21f' },
    ],
  },

  background(g, d, ctx) {
    const { w, h } = ctx;
    const m = Math.max(w, h);
    const gr = g.createLinearGradient(0, 0, w * 0.3, h);
    gr.addColorStop(0, '#f8fdfb');
    gr.addColorStop(0.5, '#def4ee');
    gr.addColorStop(1, '#bfe0f2');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    // soft light blobs
    const blob = (fx, fy, rad, c, a) => {
      const b = g.createRadialGradient(w * fx, h * fy, 0, w * fx, h * fy, m * rad);
      b.addColorStop(0, rgba(c, a));
      b.addColorStop(1, rgba(c, 0));
      g.fillStyle = b;
      g.fillRect(0, 0, w, h);
    };
    blob(0.15, 0.2, 0.55, '#a7f0d4', 0.65);
    blob(0.85, 0.75, 0.6, '#93cdf5', 0.6);
    blob(0.62, 0.05, 0.4, '#fbe3f4', 0.8);
    blob(0.3, 0.95, 0.4, '#d6f7ec', 0.6);
    // slanting daylight shafts
    g.save();
    g.rotate(0.4);
    for (let i = 0; i < 4; i++) {
      const sx = (i - 0.6) * w * 0.34, sw = w * (0.1 + 0.05 * (i % 2));
      const sh = g.createLinearGradient(sx, 0, sx + sw, 0);
      sh.addColorStop(0, 'rgba(255,255,255,0)');
      sh.addColorStop(0.5, 'rgba(255,255,255,.3)');
      sh.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = sh;
      g.fillRect(sx, -m * 2, sw, m * 5);
    }
    g.restore();
    // out-of-focus frosted discs
    const r = ctx.rng(d.kind.length * 11 + Math.round(w));
    const n = Math.round(clamp((w * h) / 60000, 3, 18));
    for (let i = 0; i < n; i++) {
      const rad = 16 + Math.pow(r(), 2) * Math.min(110, w * 0.18), x = r() * w, y = r() * h;
      g.filter = `blur(${(1 + (rad / 110) * 5).toFixed(1)}px)`;
      const bk = g.createRadialGradient(x - rad * 0.3, y - rad * 0.3, 0, x, y, rad);
      bk.addColorStop(0, 'rgba(255,255,255,.34)');
      bk.addColorStop(0.8, 'rgba(255,255,255,.12)');
      bk.addColorStop(1, 'rgba(255,255,255,.55)');
      g.fillStyle = bk;
      g.beginPath();
      g.arc(x, y, rad, 0, TAU);
      g.fill();
      g.filter = 'none';
    }
    // glitter
    for (let i = 0; i < (w * h) / 16000; i++) {
      g.fillStyle = `rgba(255,255,255,${0.5 + r() * 0.4})`;
      g.beginPath();
      g.arc(r() * w, r() * h, 0.7 + r() * 1.5, 0, TAU);
      g.fill();
    }
    const vg = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.4, w / 2, h / 2, Math.hypot(w, h) * 0.62);
    vg.addColorStop(0, 'rgba(60,130,180,0)');
    vg.addColorStop(1, 'rgba(60,130,180,.2)');
    g.fillStyle = vg;
    g.fillRect(0, 0, w, h);
  },

  arena(g, a) {
    g.save();
    // slightly cooler water outside the dome
    g.fillStyle = 'rgba(110,170,205,.2)';
    g.beginPath();
    g.rect(a.cx - a.r * 3, a.cy - a.r * 3, a.r * 6, a.r * 6);
    g.arc(a.cx, a.cy, a.r, 0, TAU, true);
    g.fill('evenodd');
    const inner = g.createRadialGradient(a.cx, a.cy, a.r * 0.78, a.cx, a.cy, a.r);
    inner.addColorStop(0, 'rgba(255,255,255,0)');
    inner.addColorStop(1, 'rgba(255,255,255,.5)');
    g.fillStyle = inner;
    g.beginPath();
    g.arc(a.cx, a.cy, a.r, 0, TAU);
    g.fill();
    g.shadowColor = 'rgba(24,84,126,.3)';
    g.shadowBlur = 20;
    g.lineWidth = 10;
    g.strokeStyle = 'rgba(255,255,255,.85)';
    g.beginPath();
    g.arc(a.cx, a.cy, a.r + 3, 0, TAU);
    g.stroke();
    g.shadowColor = 'transparent';
    g.lineWidth = 1.5;
    g.strokeStyle = 'rgba(60,140,185,.45)';
    g.beginPath();
    g.arc(a.cx, a.cy, a.r + 9, 0, TAU);
    g.stroke();
    g.beginPath();
    g.arc(a.cx, a.cy, a.r - 3, 0, TAU);
    g.stroke();
    g.restore();
  },

  tankUnder(g, t) {
    const R = t.extent * 1.15;
    g.save();
    g.translate(R * 0.05, R * 0.12);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, R);
    gr.addColorStop(0, 'rgba(40,110,160,.13)');
    gr.addColorStop(1, 'rgba(40,110,160,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(0, 0, R, 0, TAU);
    g.fill();
    g.restore();
  },

  bubble(g, b, ctx) {
    if (b.kind === 'free') {
      glass(g, b.x, b.y, b.r, { color: '#7fcbe6', alpha: 0.35 + 0.55 * (b.depth ?? 0.5), milk: 0.45, shadow: false }, ctx);
      return;
    }
    glass(g, b.x, b.y, b.r, { color: tintOf(b, ctx.palette), alpha: b.alpha ?? 1, milk: b.kind === 'debris' ? 0.9 : 1 }, ctx);
  },

  pickup(g, p, ctx) {
    g.save();
    const gl = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 3);
    gl.addColorStop(0, rgba(p.color, 0.4));
    gl.addColorStop(1, rgba(p.color, 0));
    g.fillStyle = gl;
    g.beginPath();
    g.arc(p.x, p.y, p.r * 3, 0, TAU);
    g.fill();
    g.restore();
    glass(g, p.x, p.y, p.r * 1.3, { color: p.color, milk: 0.7 }, ctx);
    g.save();
    g.fillStyle = rgba(darken(p.color, 0.1), 0.95);
    g.beginPath();
    g.arc(p.x, p.y, p.r * 0.38, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,.9)';
    g.beginPath();
    g.arc(p.x - p.r * 0.12, p.y - p.r * 0.14, p.r * 0.12, 0, TAU);
    g.fill();
    g.restore();
  },

  projectile(g, p, ctx) {
    const big = p.kind === 'big', tr = p.trail ?? [];
    // foam trail: a line of shrinking puffs
    for (let i = 0; i < tr.length; i++) {
      const t = tr[i], k = (i + 1) / tr.length;
      puff(g, t.x + Math.sin(i * 2.3) * p.r * 0.3, t.y + Math.cos(i * 1.7) * p.r * 0.3, Math.max(1.2, t.r * (big ? 0.9 : 0.7)), 0.25 + 0.7 * k);
    }
    g.save();
    const gl = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 2.8);
    gl.addColorStop(0, rgba(p.color, 0.5));
    gl.addColorStop(1, rgba(p.color, 0));
    g.fillStyle = gl;
    g.beginPath();
    g.arc(p.x, p.y, p.r * 2.8, 0, TAU);
    g.fill();
    g.restore();
    glass(g, p.x, p.y, p.r, { color: p.color, milk: 0.6 }, ctx);
    g.save();
    g.fillStyle = rgba(darken(p.color, 0.08), 0.9);
    g.beginPath();
    g.arc(p.x, p.y, p.r * 0.42, 0, TAU);
    g.fill();
    g.restore();
  },

  beam(g, b, ctx) {
    const dx = b.x1 - b.x0, dy = b.y1 - b.y0, len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
    const W = b.width, t = b.t, N = 80;
    const pt = (u, off = 0) => {
      const env = Math.pow(Math.sin(Math.PI * clamp(u, 0, 1)), 0.3);
      const wob = Math.sin(u * 14 + t * 5) * W * 0.06 * env;
      return [b.x0 + dx * u + nx * (off + wob), b.y0 + dy * u + ny * (off + wob)];
    };
    const half = (u) => W * 0.66 * (0.8 + 0.1 * Math.sin(u * 17 - t * 6)) * (0.8 + 0.6 * u * u);
    const path = (off = 1) => {
      g.beginPath();
      for (let i = 0; i <= N; i++) {
        const u = i / N, p = pt(u, half(u) * off);
        i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]);
      }
      for (let i = N; i >= 0; i--) {
        const u = i / N, p = pt(u, -half(u) * off);
        g.lineTo(p[0], p[1]);
      }
      g.closePath();
    };
    g.save();
    g.lineJoin = 'round';
    // cool shadow so a white stream reads on pale water
    g.save();
    g.shadowColor = 'rgba(20,90,150,.5)';
    g.shadowBlur = 26;
    g.shadowOffsetY = 10;
    path(1.08);
    g.fillStyle = 'rgba(120,190,235,.9)';
    g.fill();
    g.restore();
    // pressurised body: blue edges to white core
    path(1);
    const body = g.createLinearGradient(b.x0 + nx * W, b.y0 + ny * W, b.x0 - nx * W, b.y0 - ny * W);
    body.addColorStop(0, '#6fb8ea');
    body.addColorStop(0.22, '#d3ecfb');
    body.addColorStop(0.5, '#ffffff');
    body.addColorStop(0.78, '#c7e6f8');
    body.addColorStop(1, '#5fa9df');
    g.fillStyle = body;
    g.fill();
    g.lineWidth = 1.6;
    g.strokeStyle = 'rgba(70,150,205,.8)';
    g.stroke();
    // foam: bubbles of lather streaming along, bigger and looser downstream
    const r = ctx.rng(9);
    for (let i = 0; i < 90; i++) {
      const sp = 0.28 + r() * 0.35, u = (r() + t * sp * 0.5) % 1, o = (r() - 0.5) * 2 * half(u) * 1.05;
      const [x, y] = pt(u, o);
      puff(g, x, y, W * (0.1 + r() * 0.14) * (0.8 + 0.8 * u), 0.7 + r() * 0.3);
    }
    // bright lengthwise streaks
    g.lineCap = 'round';
    for (let k = 0; k < 3; k++) {
      g.beginPath();
      for (let i = 0; i <= N; i++) {
        const u = i / N, p = pt(u, (k - 1) * half(u) * 0.45);
        i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]);
      }
      g.lineWidth = 2.4 - k * 0.5;
      g.strokeStyle = `rgba(255,255,255,${0.85 - k * 0.2})`;
      g.setLineDash([36 + k * 14, 26 + k * 10]);
      g.lineDashOffset = -t * (160 + k * 50);
      g.stroke();
    }
    g.setLineDash([]);
    // nozzle foam
    puff(g, b.x0, b.y0, W * 0.62, 1);
    puff(g, b.x0 + ux * W * 0.4, b.y0 + uy * W * 0.4 + W * 0.2, W * 0.34, 0.95);
    g.restore();
  },

  impact(g, i, ctx) {
    const k = i.age, fade = 1 - k * k, r = ctx.rng(31 + Math.round(i.r));
    g.save();
    if (i.kind === 'beam') {
      const ang = i.angle + Math.PI;
      // spray cone thrown back off the surface
      const flash = g.createRadialGradient(i.x, i.y, 0, i.x, i.y, i.r * 0.9);
      flash.addColorStop(0, 'rgba(255,255,255,.95)');
      flash.addColorStop(0.4, 'rgba(210,240,255,.7)');
      flash.addColorStop(1, 'rgba(160,215,250,0)');
      g.fillStyle = flash;
      g.beginPath();
      g.arc(i.x, i.y, i.r * 0.9, 0, TAU);
      g.fill();
      for (let n = 0; n < 5; n++) {
        const rad = i.r * (0.3 + n * 0.17 + k * 0.2);
        g.save();
        g.translate(i.x, i.y);
        g.rotate(i.angle);
        g.scale(0.5, 1);
        g.lineWidth = 3.2 - n * 0.5;
        g.strokeStyle = `rgba(255,255,255,${0.9 - n * 0.14})`;
        g.shadowColor = 'rgba(40,120,190,.5)';
        g.shadowBlur = 8;
        g.beginPath();
        g.arc(0, 0, rad, 0, TAU);
        g.stroke();
        g.restore();
      }
      for (let n = 0; n < 30; n++) {
        const a = ang + (r() - 0.5) * 1.9, d = i.r * (0.2 + Math.pow(r(), 0.8) * 1.05);
        puff(g, i.x + Math.cos(a) * d, i.y + Math.sin(a) * d, i.r * (0.07 + r() * 0.1) * (1.25 - d / (i.r * 1.4)), 0.95);
      }
      for (let n = 0; n < 14; n++) {
        const a = ang + (r() - 0.5) * 2.3, d = i.r * (0.7 + r() * 0.85);
        puff(g, i.x + Math.cos(a) * d, i.y + Math.sin(a) * d, 1.3 + r() * 1.7, 0.85);
      }
      g.restore();
      return;
    }
    const big = i.kind === 'burst';
    const R = i.r * (0.55 + k * 0.6);
    const flash = g.createRadialGradient(i.x, i.y, 0, i.x, i.y, R * 1.3);
    flash.addColorStop(0, `rgba(255,255,255,${0.95 * fade})`);
    flash.addColorStop(0.5, `rgba(205,236,252,${0.6 * fade})`);
    flash.addColorStop(1, 'rgba(160,215,250,0)');
    g.fillStyle = flash;
    g.beginPath();
    g.arc(i.x, i.y, R * 1.3, 0, TAU);
    g.fill();
    g.lineWidth = big ? 3 : 2;
    g.strokeStyle = `rgba(255,255,255,${0.95 * fade})`;
    g.shadowColor = `rgba(40,120,190,${0.5 * fade})`;
    g.shadowBlur = 8;
    g.beginPath();
    g.arc(i.x, i.y, R * 1.05, 0, TAU);
    g.stroke();
    g.shadowColor = 'transparent';
    const n = big ? 16 : 11;
    for (let q = 0; q < n; q++) {
      const a = (q / n) * TAU + r() * 0.5, d = R * (0.3 + r() * 0.55), s = i.r * (0.12 + r() * 0.14) * (0.8 + 0.5 * k) * (big ? 1.1 : 1);
      puff(g, i.x + Math.cos(a) * d, i.y + Math.sin(a) * d, s, clamp(fade * 1.2, 0, 1));
    }
    for (let q = 0; q < n; q++) {
      const a = (q / n) * TAU + 0.3 + r() * 0.4, d = R * (0.95 + r() * 0.4);
      puff(g, i.x + Math.cos(a) * d, i.y + Math.sin(a) * d, 1.2 + r() * 1.6, fade);
    }
    g.restore();
  },

  particle(g, p) {
    g.save();
    g.globalAlpha *= p.alpha;
    const R = Math.max(1.2, p.r * 1.5);
    const gr = g.createRadialGradient(p.x - R * 0.3, p.y - R * 0.3, 0, p.x, p.y, R);
    gr.addColorStop(0, '#ffffff');
    gr.addColorStop(1, 'rgba(176,218,242,.85)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(p.x, p.y, R, 0, TAU);
    g.fill();
    g.lineWidth = 0.9;
    g.strokeStyle = 'rgba(60,140,190,.6)';
    g.stroke();
    g.restore();
  },

  pop(g, p) {
    const k = p.age, fade = 1 - k, R = p.r * (1 + k * 1.5);
    g.save();
    g.lineWidth = 2;
    g.strokeStyle = `rgba(255,255,255,${0.9 * fade})`;
    g.shadowColor = `rgba(40,120,190,${0.4 * fade})`;
    g.shadowBlur = 6;
    g.setLineDash([R * 0.45, R * 0.3]);
    g.beginPath();
    g.arc(p.x, p.y, R, 0, TAU);
    g.stroke();
    g.setLineDash([]);
    g.shadowColor = 'transparent';
    for (let n = 0; n < 9; n++) {
      const a = (n / 9) * TAU + 0.3, d = R * (1.15 + k * 0.5);
      puff(g, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, p.r * (0.1 + 0.05 * (n % 3)) * (1.2 - k * 0.5), fade * 1.1);
    }
    g.restore();
  },

  hud(g, h, ctx) {
    const { w, h: H } = ctx, F = ctx.fonts.ui, m = h.minimap;
    // minimap
    glassPanel(g, 24, 24, m.w, m.h, 26);
    for (const d of m.dots) {
      const x = 44 + d.x * (m.w - 40), y = 44 + d.y * (m.h - 40);
      const c = d.team === 'player' ? PLAYER : '#e8559f';
      g.save();
      g.shadowColor = rgba(c, 0.6);
      g.shadowBlur = 8;
      g.fillStyle = c;
      g.beginPath();
      g.arc(x, y, 6, 0, TAU);
      g.fill();
      g.shadowColor = 'transparent';
      g.lineWidth = 2;
      g.strokeStyle = '#fff';
      g.stroke();
      g.restore();
    }
    // level + xp pill
    glassPanel(g, w - 296, 24, 272, 54, 27);
    ctx.util.text(g, h.level, w - 270, 60, { font: F, size: 22, weight: 800, color: INK, spacing: 1.5 });
    glossBar(g, w - 186, 44, 144, 14, h.xp, '#7ee6c4', '#3fa9e6');
    // bottom plate
    glassPanel(g, 24, H - 96, w - 48, 72, 30);
    ctx.util.text(g, h.name, 54, H - 58, { font: F, size: 21, weight: 800, color: INK, spacing: 0.5 });
    ctx.util.text(g, h.left, w - 54, H - 58, { font: F, size: 17, weight: 600, color: '#3d7690', align: 'right' });
    glossBar(g, 54, H - 44, w - 108, 12, h.hp, '#5fe0b4', '#2f9be0');
  },

  menuTitle(g, m, ctx) {
    g.save();
    g.font = `900 ${m.size + 10}px ${ctx.fonts.display}`;
    g.textAlign = 'center';
    g.letterSpacing = '1px';
    const y = m.cy + 24;
    g.shadowColor = 'rgba(24,84,126,.35)';
    g.shadowBlur = 22;
    g.shadowOffsetY = 8;
    g.lineJoin = 'round';
    g.lineWidth = 9;
    g.strokeStyle = 'rgba(255,255,255,.95)';
    g.strokeText(m.title, m.cx, y);
    g.shadowColor = 'transparent';
    const gr = g.createLinearGradient(0, y - m.size, 0, y + 10);
    gr.addColorStop(0, '#6fd8ee');
    gr.addColorStop(0.45, '#2fb4d4');
    gr.addColorStop(0.5, '#1f93bb');
    gr.addColorStop(1, '#1f6f9a');
    g.fillStyle = gr;
    g.fillText(m.title, m.cx, y);
    g.restore();
    // a small string of lather puffs under the title
    for (const [dx, s] of [[-52, 5], [-32, 8], [-8, 6], [14, 9], [40, 5], [58, 7]]) puff(g, m.cx + dx, y + 34 + (dx % 3), s, 1);
  },

  menuButton(g, it, ctx) {
    const { cx, cy, w, h } = it, hov = !!it.hovered;
    g.save();
    g.shadowColor = hov ? 'rgba(31,166,200,.55)' : 'rgba(24,84,126,.32)';
    g.shadowBlur = hov ? 26 : 18;
    g.shadowOffsetY = hov ? 4 : 8;
    g.beginPath();
    g.ellipse(cx, cy, w / 2, h / 2, 0, 0, TAU);
    const gr = g.createRadialGradient(cx - w * 0.15, cy - h * 0.25, 0, cx, cy, w * 0.62);
    if (it.primary) {
      gr.addColorStop(0, 'rgba(190,255,235,.95)');
      gr.addColorStop(1, 'rgba(60,180,210,.85)');
    } else {
      gr.addColorStop(0, `rgba(255,255,255,${hov ? 0.95 : 0.85})`);
      gr.addColorStop(1, `rgba(214,238,248,${hov ? 0.75 : 0.6})`);
    }
    g.fillStyle = gr;
    g.fill();
    g.shadowColor = 'transparent';
    g.lineWidth = 2;
    g.strokeStyle = 'rgba(255,255,255,.98)';
    g.stroke();
    g.beginPath();
    g.ellipse(cx, cy, w / 2 + 0.8, h / 2 + 0.8, 0, 0, TAU);
    g.lineWidth = 1;
    g.strokeStyle = 'rgba(50,130,175,.35)';
    g.stroke();
    // inner bottom shade + top gloss
    g.save();
    g.beginPath();
    g.ellipse(cx, cy, w / 2, h / 2, 0, 0, TAU);
    g.clip();
    const sh = g.createLinearGradient(0, cy, 0, cy + h / 2);
    sh.addColorStop(0, 'rgba(40,120,170,0)');
    sh.addColorStop(1, 'rgba(40,120,170,.25)');
    g.fillStyle = sh;
    g.fillRect(cx - w, cy, w * 2, h);
    g.restore();
    g.lineCap = 'round';
    g.lineWidth = it.primary ? 5 : 3;
    g.strokeStyle = 'rgba(255,255,255,.85)';
    g.beginPath();
    g.ellipse(cx, cy, w / 2 - 7, h / 2 - 6, 0, Math.PI * 1.08, Math.PI * 1.4);
    g.stroke();
    g.restore();
    if (it.primary) {
      g.save();
      g.lineJoin = 'round';
      g.fillStyle = '#ffffff';
      g.shadowColor = 'rgba(20,90,140,.45)';
      g.shadowBlur = 8;
      g.shadowOffsetY = 3;
      const s = it.iconSize / 2;
      g.beginPath();
      g.moveTo(cx - s * 0.35, cy - s * 0.65);
      g.lineTo(cx + s * 0.72, cy);
      g.lineTo(cx - s * 0.35, cy + s * 0.65);
      g.closePath();
      g.fill();
      g.restore();
    } else {
      ctx.util.icon(g, it.icon, cx, cy, it.iconSize, INK, 2);
    }
    if (hov) ctx.util.text(g, it.label.toUpperCase(), cx, cy + h / 2 + 24, { font: ctx.fonts.ui, size: 11, weight: 800, color: INK, align: 'center', spacing: 2.4 });
  },
};
