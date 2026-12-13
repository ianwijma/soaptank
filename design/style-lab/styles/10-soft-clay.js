// Style 10: Soft Clay. Matte claymorphism, stop-motion feel. Bubbles are soft matte clay spheres with diffuse
// shading, fingerprint and grain texture, gentle occlusion where they touch and long soft shadows on a paper /
// felt backdrop. Warm muted palette (sage, dusty rose, ochre, cream). Puffy embossed UI. Hits squash the clay and
// fling blobs and dust puffs; the beam is a thick extruded soapy rope of warm light.
import { mix, lighten, darken, hueOf, rgba, clamp, TAU } from '../lib/util.js';

const LIGHT = -2.3;
const hash = (a, b) => {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

const PLAYER = '#86ad94'; // sage
const TIER = ['#e8b9a0', '#e0a39a', '#d78d95', '#c9748a', '#d06a50', '#c4533f', '#9c5a7e', '#74466a'];
const OCHRE = '#dcab4e';
const COCOA = '#5a3f33';
const CREAM = '#f6ead4';

let grainCanvas = null;
function grain(g) {
  if (!grainCanvas) {
    grainCanvas = document.createElement('canvas');
    grainCanvas.width = grainCanvas.height = 128;
    const c = grainCanvas.getContext('2d');
    let s = 7;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 2600; i++) {
      c.fillStyle = rnd() < 0.5 ? 'rgba(255,248,235,.2)' : 'rgba(70,40,20,.16)';
      const q = rnd() < 0.15 ? 2 : 1;
      c.fillRect((rnd() * 128) | 0, (rnd() * 128) | 0, q, q);
    }
  }
  return g.createPattern(grainCanvas, 'repeat');
}

function clayColor(b, pal) {
  const h = hueOf(b.base);
  const tint = b.team === 'player' ? pal.team.player : b.team === 'enemy' ? pal.team.enemy[clamp(b.tier - 1, 0, 7)] : null;
  if (!tint) return mix(b.base, '#e8d8bc', 0.5);
  if (h > 150 && h < 260) return tint;
  return mix(OCHRE, tint, 0.12);
}

function circle(g, x, y, r) {
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
}

/** A matte clay sphere. */
function clay(g, x, y, r, col, o, ctx) {
  const px = ctx.px, rp = r * px, L = LIGHT - ctx.rot, al = o.alpha ?? 1;
  g.save();
  g.globalAlpha *= al;
  if (!o.noShadow) {
    // long soft shadow cast away from the key light, doubles as occlusion on neighbours
    const sd = L + Math.PI;
    g.save();
    g.translate(x + Math.cos(sd) * r * 0.8, y + Math.sin(sd) * r * 0.8);
    g.rotate(sd);
    g.scale(1.9, 1);
    const sh = g.createRadialGradient(0, 0, 0, 0, 0, r * 0.98);
    sh.addColorStop(0, 'rgba(80,48,28,.24)');
    sh.addColorStop(0.65, 'rgba(80,48,28,.12)');
    sh.addColorStop(1, 'rgba(80,48,28,0)');
    g.fillStyle = sh;
    circle(g, 0, 0, r * 0.98);
    g.fill();
    g.restore();
  }
  const lx = x + Math.cos(L) * r * 0.36, ly = y + Math.sin(L) * r * 0.36;
  const gr = g.createRadialGradient(lx, ly, 0, lx, ly, r * 1.55);
  gr.addColorStop(0, lighten(col, 0.3));
  gr.addColorStop(0.42, col);
  gr.addColorStop(0.82, darken(col, 0.2));
  gr.addColorStop(1, darken(col, 0.34));
  circle(g, x, y, r);
  g.fillStyle = gr;
  g.fill();
  if (rp < 3.5) {
    g.lineWidth = Math.max(0.7 / px, r * 0.15);
    g.strokeStyle = rgba(darken(col, 0.45), 0.5);
    g.stroke();
    g.restore();
    return;
  }
  g.save();
  circle(g, x, y, r);
  g.clip();
  // warm bounce light on the shaded edge
  g.lineWidth = r * 0.14;
  g.strokeStyle = rgba(lighten(col, 0.3), 0.3);
  g.beginPath();
  g.arc(x, y, r * 0.96, L + Math.PI - 0.8, L + Math.PI + 0.8);
  g.stroke();
  // broad diffuse light, no glassy glints
  const hl = g.createRadialGradient(lx, ly, 0, lx, ly, r * 0.62);
  hl.addColorStop(0, 'rgba(255,246,228,.34)');
  hl.addColorStop(1, 'rgba(255,246,228,0)');
  g.fillStyle = hl;
  g.fillRect(x - r, y - r, r * 2, r * 2);
  // grain
  if (rp > 5) {
    g.fillStyle = grain(g);
    g.globalAlpha *= 0.95;
    g.fillRect(x - r, y - r, r * 2, r * 2);
    g.globalAlpha = al;
  }
  // fingerprint ridges pressed into the clay
  if (rp > 15) {
    const fx = x + Math.cos(L + 2.2) * r * 0.2, fy = y + Math.sin(L + 2.2) * r * 0.2, ph = hash(x, y) * 6;
    g.lineCap = 'round';
    for (let i = 0; i < 5; i++) {
      const rr = r * (0.16 + i * 0.075);
      g.lineWidth = Math.max(0.6 / px, r * 0.026);
      g.strokeStyle = rgba(darken(col, 0.4), 0.14);
      g.beginPath();
      g.arc(fx, fy, rr, ph + i * 0.5, ph + i * 0.5 + 3.9);
      g.stroke();
      g.strokeStyle = 'rgba(255,245,225,.13)';
      g.beginPath();
      g.arc(fx - r * 0.012, fy - r * 0.012, rr, ph + i * 0.5, ph + i * 0.5 + 3.9);
      g.stroke();
    }
  }
  g.restore();
  // soft contour, keeps the silhouette readable on cream
  g.lineWidth = Math.max(0.8 / px, r * 0.028);
  g.strokeStyle = rgba(darken(col, 0.5), 0.38);
  circle(g, x, y, r);
  g.stroke();
  g.restore();
}

/** A soft dust puff. */
function puff(g, x, y, r, tone, a) {
  const lx = x - r * 0.25, ly = y - r * 0.3;
  const gr = g.createRadialGradient(lx, ly, 0, x, y, r);
  gr.addColorStop(0, rgba(lighten(tone, 0.5), 0.95 * a));
  gr.addColorStop(0.55, rgba(tone, 0.85 * a));
  gr.addColorStop(0.9, rgba(darken(tone, 0.12), 0.4 * a));
  gr.addColorStop(1, rgba(darken(tone, 0.12), 0));
  g.fillStyle = gr;
  circle(g, x, y, r);
  g.fill();
}

/** Flung clay blob, stretched along its direction of travel. */
function blob(g, x, y, r, col, ang, stretch, ctx) {
  g.save();
  g.translate(x, y);
  g.rotate(ang);
  g.scale(stretch, 1 / Math.sqrt(stretch));
  g.rotate(-ang - ctx.rot * 0);
  clay(g, 0, 0, r, col, { noShadow: true }, { ...ctx, px: ctx.px });
  g.restore();
}

function ribbon(g, pts) {
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
}

export default {
  id: '10-soft-clay',
  name: 'Soft Clay',
  blurb: 'Matte claymorphism with a stop-motion feel. Soft grainy spheres with fingerprints and occlusion, warm sage, rose and ochre on paper, puffy embossed UI, an extruded soapy rope for the beam.',
  fonts: { display: 'Lato, sans-serif', ui: 'Lato, sans-serif', displayWeight: 800 },
  palette: {
    bg: '#efe3cb',
    text: '#4d3629',
    accent: '#b9715f',
    team: { player: PLAYER, enemy: TIER },
    swatches: [
      { name: 'cream', color: '#f3e8d2' },
      { name: 'paper', color: '#e2d0b0' },
      { name: 'sage', color: '#86ad94' },
      { name: 'rose', color: '#d78d95' },
      { name: 'terracotta', color: '#c4533f' },
      { name: 'ochre', color: '#dcab4e' },
      { name: 'plum', color: '#9c5a7e' },
      { name: 'cocoa', color: '#4d3629' },
    ],
  },

  background(g, d, ctx) {
    const { w, h } = ctx;
    const bg = g.createRadialGradient(w * 0.3, h * 0.2, 0, w * 0.3, h * 0.2, Math.hypot(w, h) * 0.85);
    bg.addColorStop(0, '#f6ecd6');
    bg.addColorStop(1, '#dfcba8');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    const r = ctx.rng(d.kind.length * 9 + Math.round(w));
    // felt mottling
    const tones = ['#9bbba4', '#e2a8a0', '#e6c37a', '#c8b08a'];
    for (let i = 0; i < Math.round(clamp((w * h) / 70000, 3, 12)); i++) {
      const rad = 60 + r() * Math.min(260, w * 0.35), x = r() * w, y = r() * h, c = tones[i % 4];
      const mg = g.createRadialGradient(x, y, 0, x, y, rad);
      mg.addColorStop(0, rgba(c, 0.16));
      mg.addColorStop(1, rgba(c, 0));
      g.fillStyle = mg;
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    // paper fibres
    g.lineCap = 'round';
    for (let i = 0; i < (w * h) / 2600; i++) {
      const x = r() * w, y = r() * h, a = r() * TAU, l = 3 + r() * 9;
      g.strokeStyle = r() < 0.5 ? 'rgba(255,250,238,.5)' : 'rgba(120,85,55,.13)';
      g.lineWidth = 0.8;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + Math.cos(a) * l * 0.6, y + Math.sin(a + 0.8) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l);
      g.stroke();
    }
    g.fillStyle = grain(g);
    g.fillRect(0, 0, w, h);
    const vg = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.4, w / 2, h / 2, Math.hypot(w, h) * 0.62);
    vg.addColorStop(0, 'rgba(120,80,40,0)');
    vg.addColorStop(1, 'rgba(120,80,40,.28)');
    g.fillStyle = vg;
    g.fillRect(0, 0, w, h);
  },

  arena(g, a) {
    g.save();
    g.beginPath();
    g.rect(a.cx - a.r * 3, a.cy - a.r * 3, a.r * 6, a.r * 6);
    g.arc(a.cx, a.cy, a.r, 0, TAU, true);
    g.fillStyle = 'rgba(120,85,55,.14)';
    g.fill('evenodd');
    // soft cast shadow of the rim
    g.save();
    g.filter = 'blur(6px)';
    g.lineWidth = 12;
    g.strokeStyle = 'rgba(80,48,28,.3)';
    circle(g, a.cx + 7, a.cy + 9, a.r);
    g.stroke();
    g.restore();
    // raised clay rim
    g.lineWidth = 12;
    g.strokeStyle = '#e5c79a';
    circle(g, a.cx, a.cy, a.r);
    g.stroke();
    g.lineWidth = 3;
    g.strokeStyle = 'rgba(255,248,232,.75)';
    g.beginPath();
    g.arc(a.cx, a.cy, a.r - 3, -2.9, -1.4);
    g.stroke();
    g.strokeStyle = 'rgba(130,85,50,.35)';
    g.beginPath();
    g.arc(a.cx, a.cy, a.r + 3, 0.2, 1.8);
    g.stroke();
    g.lineWidth = 2;
    g.strokeStyle = 'rgba(110,70,40,.22)';
    circle(g, a.cx, a.cy, a.r - 8);
    g.stroke();
    g.restore();
  },

  tankUnder(g, t, ctx) {
    const tint = t.team === 'player' ? PLAYER : TIER[clamp(t.tier - 1, 0, 7)];
    const R = t.extent * 1.1;
    g.save();
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, R);
    gr.addColorStop(0, rgba(tint, 0.18));
    gr.addColorStop(0.7, rgba(tint, 0.07));
    gr.addColorStop(1, rgba(tint, 0));
    g.fillStyle = gr;
    circle(g, 0, 0, R);
    g.fill();
    g.restore();
  },

  bubble(g, b, ctx) {
    if (b.kind === 'free') {
      const a = 0.3 + 0.5 * (b.depth ?? 0.5);
      clay(g, b.x, b.y, b.r, '#efe0c4', { alpha: a }, ctx);
      return;
    }
    clay(g, b.x, b.y, b.r, clayColor(b, ctx.palette), { alpha: (b.alpha ?? 1) * (b.kind === 'debris' ? 0.95 : 1) }, ctx);
  },

  pickup(g, p, ctx) {
    const col = mix(p.color, '#e8d6b8', 0.3);
    clay(g, p.x, p.y, p.r * 1.25, col, {}, ctx);
    // debossed centre button
    const L = LIGHT - ctx.rot;
    g.save();
    g.lineWidth = Math.max(1 / ctx.px, p.r * 0.14);
    g.strokeStyle = rgba(darken(col, 0.45), 0.5);
    g.beginPath();
    g.arc(p.x, p.y, p.r * 0.5, L + 0.2, L + Math.PI - 0.2);
    g.stroke();
    g.strokeStyle = 'rgba(255,246,228,.65)';
    g.beginPath();
    g.arc(p.x, p.y, p.r * 0.5, L + Math.PI + 0.2, L + TAU - 0.2);
    g.stroke();
    g.restore();
  },

  projectile(g, p, ctx) {
    const big = p.kind === 'big', tr = p.trail ?? [];
    const col = mix(p.color, '#e6cfae', 0.28);
    g.save();
    for (let i = 0; i < tr.length; i++) {
      const t = tr[i];
      puff(g, t.x, t.y, t.r * (big ? 1.4 : 1.1) * (0.6 + 0.5 * (i / tr.length)), '#f1e3c8', t.a * 0.5);
    }
    g.restore();
    clay(g, p.x, p.y, p.r, col, {}, ctx);
  },

  beam(g, b, ctx) {
    const dx = b.x1 - b.x0, dy = b.y1 - b.y0, len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
    const W = Math.max(16, b.width * 1.6), t = b.t, N = 80;
    const centre = [];
    for (let i = 0; i <= N; i++) {
      const u = i / N, env = Math.pow(Math.sin(Math.PI * clamp(u, 0, 1)), 0.3);
      const wob = (Math.sin(u * 8 + t * 2.4) * 0.09 + Math.sin(u * 3.4 - t * 1.6) * 0.08) * W * (0.2 + 0.8 * env);
      centre.push([b.x0 + dx * u + nx * wob, b.y0 + dy * u + ny * wob]);
    }
    const up = (dyy) => centre.map((p) => [p[0], p[1] + dyy]);
    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    // soft shadow on the paper
    g.save();
    g.filter = `blur(${(W * 0.35).toFixed(1)}px)`;
    g.lineWidth = W * 1.0;
    g.strokeStyle = 'rgba(80,48,28,.3)';
    ribbon(g, centre.map((p) => [p[0] + W * 0.28, p[1] + W * 0.55]));
    g.stroke();
    // warm halo
    g.lineWidth = W * 2.4;
    g.strokeStyle = 'rgba(255,196,130,.3)';
    ribbon(g, centre);
    g.stroke();
    g.restore();
    // extruded layers, each a little further up so the rope reads as round and soft
    const layers = [[1.0, '#d98f64', 0.0], [0.9, '#eaa97c', -0.04], [0.7, '#f5c79b', -0.09], [0.46, '#fbe0bc', -0.14], [0.22, '#fff4de', -0.18]];
    for (const [m, c, o] of layers) {
      g.lineWidth = W * m;
      g.strokeStyle = c;
      ribbon(g, up(o * W));
      g.stroke();
    }
    // twisting strands
    g.save();
    g.beginPath();
    ribbon(g, centre);
    g.lineWidth = W * 0.96;
    g.lineCap = 'round';
    const step = W * 0.62, off = (t * 8) % step;
    for (let d = off; d < len; d += step) {
      const i = Math.min(N, Math.round((d / len) * N)), p = centre[i];
      const sl = W * 0.34, hw = W * 0.34;
      g.lineWidth = W * 0.2;
      g.strokeStyle = 'rgba(255,250,236,.5)';
      g.beginPath();
      g.moveTo(p[0] - nx * hw - ux * sl, p[1] - ny * hw - uy * sl - W * 0.08);
      g.lineTo(p[0] + nx * hw + ux * sl, p[1] + ny * hw + uy * sl - W * 0.08);
      g.stroke();
      g.lineWidth = W * 0.1;
      g.strokeStyle = 'rgba(190,105,70,.3)';
      g.beginPath();
      g.moveTo(p[0] - nx * hw - ux * sl + ux * step * 0.5, p[1] - ny * hw - uy * sl + uy * step * 0.5 - W * 0.05);
      g.lineTo(p[0] + nx * hw + ux * sl + ux * step * 0.5, p[1] + ny * hw + uy * sl + uy * step * 0.5 - W * 0.05);
      g.stroke();
    }
    g.restore();
    // grain over the rope
    g.save();
    g.globalAlpha = 0.5;
    g.lineWidth = W;
    g.strokeStyle = grain(g);
    ribbon(g, centre);
    g.stroke();
    g.restore();
    // puffy muzzle
    puff(g, b.x0, b.y0, W * 1.2, '#fff0d6', 0.95);
    puff(g, b.x0 + ux * W * 0.2, b.y0 + uy * W * 0.2, W * 0.7, '#ffd9a6', 0.9);
    // cream puffs drifting along the rope
    const r = ctx.rng(4);
    for (let i = 0; i < 9; i++) {
      const u = r(), o = (r() - 0.5) * W * 1.8;
      puff(g, b.x0 + dx * u + nx * o, b.y0 + dy * u + ny * o - W * 0.1, W * (0.12 + r() * 0.2), '#fff4e0', 0.8);
    }
    g.restore();
  },

  impact(g, i, ctx) {
    const k = i.age, fade = Math.pow(1 - k, 1.1);
    const col = mix(i.color, '#e6cfae', 0.3);
    g.save();
    if (i.kind === 'beam') {
      const R = i.r, ang = i.angle;
      const gl = g.createRadialGradient(i.x, i.y, 0, i.x, i.y, R * 0.95);
      gl.addColorStop(0, 'rgba(255,238,205,.95)');
      gl.addColorStop(0.5, 'rgba(255,190,125,.5)');
      gl.addColorStop(1, 'rgba(255,170,100,0)');
      g.fillStyle = gl;
      circle(g, i.x, i.y, R * 0.95);
      g.fill();
      const rr = ctx.rng(31);
      for (let n = 0; n < 9; n++) {
        const a = ang + Math.PI + (n - 4) * 0.5 + (rr() - 0.5) * 0.3, d = R * (0.18 + rr() * 0.5);
        puff(g, i.x + Math.cos(a) * d, i.y + Math.sin(a) * d - R * 0.08, R * (0.22 + rr() * 0.22), n % 2 ? '#fff1d9' : '#f5d2ac', 0.95);
      }
      puff(g, i.x, i.y, R * 0.3, '#fffaf0', 1);
      for (let n = 0; n < 7; n++) {
        const a = ang + Math.PI + (n - 3) * 0.45 + (rr() - 0.5) * 0.2, d = R * (0.8 + rr() * 0.7);
        blob(g, i.x + Math.cos(a) * d, i.y + Math.sin(a) * d, 2.6 + rr() * 3.2, n % 2 ? '#e8a77a' : '#f1d4a6', a, 1.25, ctx);
      }
      g.restore();
      return;
    }
    const big = i.kind === 'burst', R = i.r;
    // dust cloud
    const np = big ? 9 : 7;
    for (let n = 0; n < np; n++) {
      const a = (n / np) * TAU + hash(n, 2), d = R * (0.12 + 0.5 * k) * (0.7 + 0.5 * hash(n, 6)), pr = R * (0.2 + 0.2 * k) * (0.8 + 0.4 * hash(n, 4));
      puff(g, i.x + Math.cos(a) * d, i.y + Math.sin(a) * d - R * 0.06 * k, pr, n % 3 === 0 ? mix(col, '#f6ead4', 0.5) : '#f6ead4', 0.95 * fade);
    }
    puff(g, i.x, i.y, R * (0.28 + 0.25 * k), '#fffaf0', 0.95 * fade);
    // soft burst dashes, early only
    if (k < 0.6) {
      g.lineCap = 'round';
      g.lineWidth = Math.max(3, R * 0.07);
      g.strokeStyle = `rgba(255,250,236,${0.9 * (1 - k / 0.6)})`;
      for (let n = 0; n < (big ? 10 : 7); n++) {
        const a = (n / (big ? 10 : 7)) * TAU + 0.2, l0 = R * (0.62 + k * 0.5), l1 = l0 + R * 0.16;
        g.beginPath();
        g.moveTo(i.x + Math.cos(a) * l0, i.y + Math.sin(a) * l0);
        g.lineTo(i.x + Math.cos(a) * l1, i.y + Math.sin(a) * l1);
        g.stroke();
      }
    }
    // flung clay blobs
    const nb = big ? 9 : 6;
    for (let n = 0; n < nb; n++) {
      const a = (n / nb) * TAU + hash(n, 11) * 0.6 + (i.angle ?? 0), d = R * (0.35 + k * (0.55 + 0.7 * hash(n, 3))), s = R * (0.07 + 0.08 * hash(n, 8));
      g.save();
      g.globalAlpha *= Math.min(1, fade * 1.6);
      blob(g, i.x + Math.cos(a) * d, i.y + Math.sin(a) * d + k * k * R * 0.25, Math.max(1.6, s), n % 3 === 0 ? '#f1d4a6' : col, a, 1.3, ctx);
      g.restore();
    }
    g.restore();
  },

  particle(g, p, ctx) {
    g.save();
    g.globalAlpha *= p.alpha;
    if (hash(p.x, p.y) < 0.35) puff(g, p.x, p.y, Math.max(2, p.r * 1.9), '#f6ead4', 0.9);
    else clay(g, p.x, p.y, Math.max(1.4, p.r * 1.2), mix(p.color, '#e6cfae', 0.3), { noShadow: true }, ctx);
    g.restore();
  },

  pop(g, p, ctx) {
    const k = p.age, fade = 1 - k, R = p.r * (0.8 + k * 1.0);
    g.save();
    for (let n = 0; n < 7; n++) {
      const a = (n / 7) * TAU + 0.4, d = R * 0.9;
      puff(g, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, p.r * (0.35 + 0.25 * k), n % 2 ? '#f6ead4' : '#ecd9bb', 0.9 * fade);
    }
    for (let n = 0; n < 6; n++) {
      const a = (n / 6) * TAU + 0.9, d = R * (1.35 + k * 0.5);
      blob(g, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, 2 + (n % 3), n % 2 ? '#e0a39a' : '#a9c4b0', a, 1.2, ctx);
    }
    g.restore();
  },

  hud(g, h, ctx) {
    const { w, h: H } = ctx, F = ctx.fonts.ui;
    const puffy = (x, y, ww, hh, rad, col = '#f0dfc2') => {
      g.save();
      g.shadowColor = 'rgba(90,55,30,.32)';
      g.shadowBlur = 16;
      g.shadowOffsetY = 7;
      g.beginPath();
      g.roundRect(x, y, ww, hh, rad);
      const gr = g.createLinearGradient(0, y, 0, y + hh);
      gr.addColorStop(0, lighten(col, 0.3));
      gr.addColorStop(1, darken(col, 0.06));
      g.fillStyle = gr;
      g.fill();
      g.restore();
      g.beginPath();
      g.roundRect(x + 1, y + 1, ww - 2, hh - 2, rad);
      const e = g.createLinearGradient(x, y, x + ww * 0.4, y + hh);
      e.addColorStop(0, 'rgba(255,255,255,.85)');
      e.addColorStop(0.5, 'rgba(255,255,255,0)');
      e.addColorStop(1, 'rgba(140,90,50,.3)');
      g.lineWidth = 2;
      g.strokeStyle = e;
      g.stroke();
    };
    const inset = (x, y, ww, hh, rad) => {
      g.beginPath();
      g.roundRect(x, y, ww, hh, rad);
      g.fillStyle = 'rgba(150,105,65,.2)';
      g.fill();
      const e = g.createLinearGradient(x, y, x, y + hh);
      e.addColorStop(0, 'rgba(110,70,40,.45)');
      e.addColorStop(0.5, 'rgba(110,70,40,.1)');
      e.addColorStop(1, 'rgba(255,255,255,.7)');
      g.lineWidth = 1.6;
      g.strokeStyle = e;
      g.stroke();
    };
    const label = (s, x, y, o) => {
      ctx.util.text(g, s, x, y + 1.3, { ...o, font: F, color: 'rgba(255,250,238,.85)' });
      ctx.util.text(g, s, x, y, { ...o, font: F, color: COCOA });
    };
    const capsule = (x, y, ww, hh, frac, col) => {
      inset(x, y, ww, hh, hh / 2);
      const fw = Math.max(hh, (ww - 4) * frac);
      g.beginPath();
      g.roundRect(x + 2, y + 2, fw, hh - 4, (hh - 4) / 2);
      const gr = g.createLinearGradient(0, y, 0, y + hh);
      gr.addColorStop(0, lighten(col, 0.28));
      gr.addColorStop(1, darken(col, 0.14));
      g.fillStyle = gr;
      g.fill();
      g.beginPath();
      g.roundRect(x + 5, y + 4, Math.max(2, fw - 7), Math.max(1.5, (hh - 4) * 0.25), 2);
      g.fillStyle = 'rgba(255,248,232,.5)';
      g.fill();
    };
    const m = h.minimap;
    puffy(24, 24, m.w, m.h, 22);
    inset(34, 34, m.w - 20, m.h - 20, 14);
    for (const d of m.dots) {
      const x = 40 + d.x * (m.w - 32), y = 40 + d.y * (m.h - 32);
      clay(g, x, y, d.team === 'player' ? 6 : 4.8, d.team === 'player' ? PLAYER : '#d98f8a', { noShadow: true }, { ...ctx, px: 1, rot: 0 });
    }
    puffy(w - 280, 22, 256, 46, 23);
    label(h.level, w - 258, 54, { size: 21, weight: 900, spacing: 2 });
    capsule(w - 188, 36, 150, 16, h.xp, OCHRE);
    puffy(24, H - 86, w - 48, 62, 31);
    label(h.name.toUpperCase(), 54, H - 56, { size: 15, weight: 900, spacing: 2.4 });
    label(h.left.toUpperCase(), w - 54, H - 56, { size: 12, weight: 800, spacing: 2, align: 'right' });
    capsule(54, H - 46, w - 108, 16, h.hp, PLAYER);
  },

  menuTitle(g, m, ctx) {
    const size = m.size + 10, y = m.cy + 24;
    g.save();
    g.font = `900 ${size}px ${ctx.fonts.display}`;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.letterSpacing = '3px';
    g.lineJoin = 'round';
    // cast shadow
    g.save();
    g.filter = 'blur(8px)';
    g.lineWidth = 7;
    g.strokeStyle = 'rgba(80,48,28,.4)';
    g.fillStyle = 'rgba(80,48,28,.4)';
    g.strokeText(m.title, m.cx + 12, y + 20);
    g.fillText(m.title, m.cx + 12, y + 20);
    g.restore();
    // extrusion
    g.lineWidth = 7;
    g.strokeStyle = '#a45f52';
    g.fillStyle = '#a45f52';
    for (let d = 11; d >= 1; d--) {
      g.strokeText(m.title, m.cx, y + d);
      g.fillText(m.title, m.cx, y + d);
    }
    // puffy face
    const gr = g.createLinearGradient(0, y - size * 0.7, 0, y);
    gr.addColorStop(0, '#fad6c6');
    gr.addColorStop(1, '#e79f8c');
    g.strokeStyle = '#eeae9b';
    g.fillStyle = gr;
    g.strokeText(m.title, m.cx, y);
    g.fillText(m.title, m.cx, y);
    // pressed-in grain
    g.globalAlpha = 0.9;
    g.fillStyle = grain(g);
    g.fillText(m.title, m.cx, y);
    g.restore();
  },

  menuButton(g, it, ctx) {
    const { cx, cy, w, h } = it, hov = !!it.hovered;
    const col = it.primary ? PLAYER : '#e2aaa0';
    const lift = hov ? -3 : 0;
    g.save();
    g.translate(0, lift);
    g.save();
    g.shadowColor = 'rgba(90,55,30,.4)';
    g.shadowBlur = hov ? 20 : 14;
    g.shadowOffsetY = hov ? 12 : 8;
    g.beginPath();
    g.ellipse(cx, cy, w / 2, h / 2, 0, 0, TAU);
    const gr = g.createRadialGradient(cx - w * 0.15, cy - h * 0.25, 0, cx, cy, w * 0.62);
    gr.addColorStop(0, lighten(col, hov ? 0.42 : 0.34));
    gr.addColorStop(0.55, col);
    gr.addColorStop(1, darken(col, 0.18));
    g.fillStyle = gr;
    g.fill();
    g.restore();
    g.save();
    g.beginPath();
    g.ellipse(cx, cy, w / 2, h / 2, 0, 0, TAU);
    g.clip();
    g.fillStyle = grain(g);
    g.fillRect(cx - w / 2, cy - h / 2, w, h);
    g.restore();
    g.save();
    g.lineWidth = 2.2;
    const e = g.createLinearGradient(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2);
    e.addColorStop(0, 'rgba(255,250,236,.85)');
    e.addColorStop(0.5, 'rgba(255,250,236,0)');
    e.addColorStop(1, 'rgba(110,65,40,.4)');
    g.strokeStyle = e;
    g.beginPath();
    g.ellipse(cx, cy, w / 2 - 1.5, h / 2 - 1.5, 0, 0, TAU);
    g.stroke();
    g.restore();
    // embossed icon: light edge below, dark body
    ctx.util.icon(g, it.icon, cx, cy + 2, it.iconSize, it.primary ? 'rgba(45,80,62,.6)' : 'rgba(255,248,232,.55)', it.primary ? 3 : 2.6);
    ctx.util.icon(g, it.icon, cx, cy, it.iconSize, it.primary ? '#fff6e2' : COCOA, it.primary ? 3 : 2.6);
    g.restore();
    if (hov) ctx.util.text(g, it.label.toUpperCase(), cx, cy + h / 2 + 24, { font: ctx.fonts.ui, size: 10, weight: 900, color: COCOA, align: 'center', spacing: 2.6 });
  },
};
