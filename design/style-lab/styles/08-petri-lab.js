// Style 8: Petri Lab. Life under a microscope: pale clinical field with soft vignette and out-of-focus cells,
// faint reticle and ruler details. Bubbles are stained cells (methylene blue, eosin pink, fluorescent green):
// translucent membrane that pools stain at the rim, thin dark outline, nucleus with an inner highlight.
// UI is a precise instrument readout in a fine mono face. Hits rupture the membrane and leak vesicles; the beam
// is a laser scalpel with heat shimmer, a range scale and a white-hot cauterising point.
import { mix, lighten, darken, hueOf, rgba, clamp, TAU } from '../lib/util.js';

const LIGHT = -2.3;
const MONO = '"Ubuntu Sans Mono", "DejaVu Sans Mono", monospace';
const hash = (a, b) => {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

const PLAYER = '#2563d8'; // methylene blue
const TIER = ['#1fb37a', '#12a3b8', '#6a6ee0', '#a24fd1', '#e0457f', '#ee7a3a', '#d9a21a', '#c8372f'];
const INK = '#143038';
const TEAL = '#1f7a8c';
const LASER = '#ff2d55';

function stain(b, pal) {
  const h = hueOf(b.base);
  const tint = b.team === 'player' ? pal.team.player : b.team === 'enemy' ? pal.team.enemy[clamp(b.tier - 1, 0, 7)] : null;
  if (!tint) return darken(b.base, 0.12);
  if (h > 150 && h < 260) return tint;
  return mix(b.base, '#ee8a1c', 0.45);
}

function circle(g, x, y, r) {
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
}

/** Small leaked vesicle: translucent stained bead with a dark rim and a wet glint. */
function vesicle(g, x, y, r, col, al, px) {
  g.save();
  g.globalAlpha *= al;
  circle(g, x, y, r);
  g.fillStyle = rgba(lighten(col, 0.35), 0.6);
  g.fill();
  g.lineWidth = Math.max(0.9 / px, r * 0.2);
  g.strokeStyle = rgba(darken(col, 0.6), 0.9);
  g.stroke();
  if (r * px > 2.2) {
    g.fillStyle = 'rgba(255,255,255,.85)';
    circle(g, x - r * 0.3, y - r * 0.32, r * 0.26);
    g.fill();
  }
  g.restore();
}

/** A stained cell. o: alpha, nucleus (bool). */
function cell(g, x, y, r, col, o, ctx) {
  const px = ctx.px, rp = r * px, L = LIGHT - ctx.rot;
  g.save();
  g.globalAlpha *= o.alpha ?? 1;
  // cytoplasm: stain multiplies into the field and pools toward the membrane
  g.globalCompositeOperation = 'multiply';
  const gr = g.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, rgba(lighten(col, 0.6), 0.3));
  gr.addColorStop(0.68, rgba(lighten(col, 0.32), 0.42));
  gr.addColorStop(0.93, rgba(col, 0.66));
  gr.addColorStop(1, rgba(darken(col, 0.15), 0.78));
  circle(g, x, y, r);
  g.fillStyle = gr;
  g.fill();
  g.globalCompositeOperation = 'source-over';
  if (rp < 4) {
    g.lineWidth = Math.max(0.8 / px, r * 0.22);
    g.strokeStyle = rgba(darken(col, 0.55), 0.85);
    g.stroke();
    g.restore();
    return;
  }
  // thin dark membrane rim
  g.lineWidth = Math.max(1 / px, r * 0.04);
  g.strokeStyle = rgba(darken(col, 0.62), 0.88);
  g.stroke();
  if (rp > 10) {
    g.lineWidth = Math.max(0.7 / px, r * 0.018);
    g.strokeStyle = rgba(darken(col, 0.4), 0.38);
    circle(g, x, y, r * 0.86);
    g.stroke();
  }
  // granules
  if (rp > 15) {
    for (let i = 0; i < 6; i++) {
      const a = hash(x + i, y) * TAU, d = r * (0.35 + 0.45 * hash(y + i, x));
      g.fillStyle = rgba(darken(col, 0.45), 0.3);
      circle(g, x + Math.cos(a) * d, y + Math.sin(a) * d, Math.max(0.5 / px, r * 0.022));
      g.fill();
    }
  }
  // nucleus with its own highlight
  if (rp > 8 && o.nucleus !== false) {
    const nr = r * 0.3, nx = x - Math.cos(L) * r * 0.1, ny = y - Math.sin(L) * r * 0.1;
    const ng = g.createRadialGradient(nx - nr * 0.3, ny - nr * 0.3, 0, nx, ny, nr);
    ng.addColorStop(0, rgba(lighten(col, 0.25), 0.7));
    ng.addColorStop(1, rgba(darken(col, 0.42), 0.8));
    circle(g, nx, ny, nr);
    g.fillStyle = ng;
    g.fill();
    g.lineWidth = Math.max(0.8 / px, r * 0.022);
    g.strokeStyle = rgba(darken(col, 0.68), 0.85);
    g.stroke();
    g.fillStyle = rgba(darken(col, 0.7), 0.7);
    circle(g, nx + nr * 0.25, ny + nr * 0.2, nr * 0.2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,.88)';
    g.beginPath();
    g.ellipse(nx - nr * 0.38, ny - nr * 0.4, nr * 0.3, nr * 0.16, L + Math.PI / 2 + 0.3, 0, TAU);
    g.fill();
  } else if (rp > 4.5) {
    g.fillStyle = rgba(darken(col, 0.45), 0.5);
    circle(g, x, y, r * 0.2);
    g.fill();
  }
  // wet glint on the membrane
  if (rp > 6) {
    g.lineCap = 'round';
    g.lineWidth = Math.max(1 / px, r * 0.05);
    g.strokeStyle = 'rgba(255,255,255,.9)';
    g.beginPath();
    g.arc(x, y, r * 0.8, L - 0.34, L + 0.34);
    g.stroke();
  }
  g.restore();
}

function ribbon(g, pts) {
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
}

export default {
  id: '08-petri-lab',
  name: 'Petri Lab',
  blurb: 'Life under a microscope. Pale clinical field, soft vignette, out-of-focus cells, ruler and reticle details. Stained cell bubbles with nuclei, a laser-scalpel beam, instrument readout UI.',
  fonts: { display: 'Lato, sans-serif', ui: MONO, displayWeight: 300 },
  palette: {
    bg: '#eaf3f1',
    text: '#143038',
    accent: '#1f7a8c',
    team: { player: PLAYER, enemy: TIER },
    swatches: [
      { name: 'slide', color: '#eef6f4' },
      { name: 'field', color: '#cfe3e1' },
      { name: 'ink', color: '#143038' },
      { name: 'methylene', color: '#2563d8' },
      { name: 'eosin', color: '#e0457f' },
      { name: 'fluor', color: '#1fb37a' },
      { name: 'violet', color: '#a24fd1' },
      { name: 'laser', color: '#ff2d55' },
    ],
  },

  background(g, d, ctx) {
    const { w, h } = ctx;
    const gr = g.createRadialGradient(w * 0.5, h * 0.45, 0, w * 0.5, h * 0.45, Math.hypot(w, h) * 0.62);
    gr.addColorStop(0, '#f8fcfa');
    gr.addColorStop(0.55, '#e4f0ee');
    gr.addColorStop(1, '#c3dad8');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    const r = ctx.rng(d.kind.length * 11 + Math.round(w));
    // out-of-focus cells, bigger ones softer
    const n = Math.round(clamp((w * h) / 60000, 4, 18));
    const stains = [PLAYER, '#e0457f', '#1fb37a', '#a24fd1', '#12a3b8'];
    g.save();
    g.globalCompositeOperation = 'multiply';
    for (let i = 0; i < n; i++) {
      const rad = 22 + Math.pow(r(), 1.8) * Math.min(130, w * 0.2), x = r() * w, y = r() * h;
      const col = stains[i % stains.length];
      g.filter = `blur(${(2.5 + rad / 11).toFixed(1)}px)`;
      const bk = g.createRadialGradient(x, y, 0, x, y, rad);
      bk.addColorStop(0, rgba(col, 0.03));
      bk.addColorStop(0.75, rgba(col, 0.07));
      bk.addColorStop(0.95, rgba(col, 0.2));
      bk.addColorStop(1, rgba(col, 0));
      g.fillStyle = bk;
      circle(g, x, y, rad);
      g.fill();
      g.fillStyle = rgba(col, 0.1);
      circle(g, x + rad * 0.1, y + rad * 0.05, rad * 0.3);
      g.fill();
      g.filter = 'none';
    }
    g.restore();
    // slide dust
    for (let i = 0; i < (w * h) / 9000; i++) {
      g.fillStyle = `rgba(20,60,70,${0.05 + r() * 0.1})`;
      circle(g, r() * w, r() * h, 0.5 + r() * 1.2);
      g.fill();
    }
    // reticle: dashed ring, gapped crosshair, centre mark
    const cx = w / 2, cy = h / 2, rr = Math.min(w, h) * 0.24;
    g.save();
    g.strokeStyle = 'rgba(31,122,140,.2)';
    g.lineWidth = 1;
    g.setLineDash([2, 6]);
    circle(g, cx, cy, rr);
    g.stroke();
    g.setLineDash([]);
    g.beginPath();
    for (const [sx, sy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      g.moveTo(cx + sx * rr * 0.55, cy + sy * rr * 0.55);
      g.lineTo(cx + sx * rr * 1.18, cy + sy * rr * 1.18);
    }
    g.moveTo(cx - 6, cy);
    g.lineTo(cx + 6, cy);
    g.moveTo(cx, cy - 6);
    g.lineTo(cx, cy + 6);
    g.stroke();
    // rulers
    const step = w > 600 ? 10 : 8;
    g.strokeStyle = 'rgba(20,60,70,.34)';
    g.beginPath();
    for (let i = 0, x = step; x < w; x += step, i++) {
      const big = (i + 1) % 10 === 0, mid = (i + 1) % 5 === 0;
      g.moveTo(x, 0);
      g.lineTo(x, big ? 11 : mid ? 7 : 4);
    }
    for (let i = 0, y = step; y < h; y += step, i++) {
      const big = (i + 1) % 10 === 0, mid = (i + 1) % 5 === 0;
      g.moveTo(0, y);
      g.lineTo(big ? 11 : mid ? 7 : 4, y);
    }
    g.stroke();
    if (w > 500) {
      for (let x = step * 10; x < w - 60; x += step * 10) ctx.util.text(g, String(x), x + 3, 22, { font: MONO, size: 9, color: 'rgba(20,60,70,.45)' });
    }
    // scale bar
    if (d.kind !== 'game') {
      const top = d.kind !== 'menu';
      const bw = Math.round(Math.min(70, w * 0.22)), bx = w - 22 - bw, by = top ? 46 : h - 34;
      g.strokeStyle = 'rgba(20,60,70,.75)';
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(bx, by);
      g.lineTo(bx + bw, by);
      g.moveTo(bx, by - 4);
      g.lineTo(bx, by + 4);
      g.moveTo(bx + bw, by - 4);
      g.lineTo(bx + bw, by + 4);
      g.stroke();
      ctx.util.text(g, '50 µm', bx + bw / 2, by - 8, { font: MONO, size: 10, color: 'rgba(20,60,70,.75)', align: 'center', spacing: 1 });
    }
    g.restore();
    // vignette
    const vg = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.38, w / 2, h / 2, Math.hypot(w, h) * 0.62);
    vg.addColorStop(0, 'rgba(30,70,80,0)');
    vg.addColorStop(1, 'rgba(30,70,80,.36)');
    g.fillStyle = vg;
    g.fillRect(0, 0, w, h);
  },

  arena(g, a) {
    g.save();
    g.beginPath();
    g.rect(a.cx - a.r * 3, a.cy - a.r * 3, a.r * 6, a.r * 6);
    g.arc(a.cx, a.cy, a.r, 0, TAU, true);
    g.fillStyle = 'rgba(30,80,92,.13)';
    g.fill('evenodd');
    // meniscus band inside the dish wall
    const m = g.createRadialGradient(a.cx, a.cy, a.r - 26, a.cx, a.cy, a.r);
    m.addColorStop(0, 'rgba(255,255,255,0)');
    m.addColorStop(1, 'rgba(255,255,255,.55)');
    g.fillStyle = m;
    circle(g, a.cx, a.cy, a.r);
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = 'rgba(20,48,56,.7)';
    circle(g, a.cx, a.cy, a.r);
    g.stroke();
    g.lineWidth = 1;
    g.strokeStyle = 'rgba(20,48,56,.35)';
    circle(g, a.cx, a.cy, a.r - 9);
    g.stroke();
    // dial ticks
    g.strokeStyle = 'rgba(20,48,56,.55)';
    g.beginPath();
    for (let i = 0; i < 120; i++) {
      const ang = (i / 120) * TAU, big = i % 10 === 0, l = big ? 14 : i % 5 === 0 ? 9 : 5;
      g.moveTo(a.cx + Math.cos(ang) * (a.r - 9), a.cy + Math.sin(ang) * (a.r - 9));
      g.lineTo(a.cx + Math.cos(ang) * (a.r - 9 - l), a.cy + Math.sin(ang) * (a.r - 9 - l));
    }
    g.stroke();
    g.restore();
  },

  tankUnder(g, t, ctx) {
    const tint = t.team === 'player' ? PLAYER : TIER[clamp(t.tier - 1, 0, 7)];
    const R = t.extent * 1.12;
    g.save();
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, R);
    gr.addColorStop(0, rgba(tint, 0.1));
    gr.addColorStop(1, rgba(tint, 0));
    g.fillStyle = gr;
    circle(g, 0, 0, R);
    g.fill();
    g.lineWidth = 1 / ctx.px;
    g.strokeStyle = rgba(tint, 0.4);
    g.setLineDash([3 / ctx.px, 5 / ctx.px]);
    circle(g, 0, 0, R);
    g.stroke();
    g.restore();
  },

  bubble(g, b, ctx) {
    if (b.kind === 'free') {
      const a = 0.22 + 0.45 * (b.depth ?? 0.5);
      g.save();
      g.globalAlpha *= a;
      circle(g, b.x, b.y, b.r);
      g.fillStyle = 'rgba(255,255,255,.35)';
      g.fill();
      g.lineWidth = Math.max(1 / ctx.px, b.r * 0.08);
      g.strokeStyle = 'rgba(31,122,140,.8)';
      g.stroke();
      g.restore();
      return;
    }
    cell(g, b.x, b.y, b.r, stain(b, ctx.palette), { alpha: (b.alpha ?? 1) * (b.kind === 'debris' ? 0.92 : 1) }, ctx);
  },

  pickup(g, p, ctx) {
    g.save();
    const gl = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 3);
    gl.addColorStop(0, rgba(p.color, 0.3));
    gl.addColorStop(1, rgba(p.color, 0));
    g.fillStyle = gl;
    circle(g, p.x, p.y, p.r * 3);
    g.fill();
    g.lineWidth = 1 / ctx.px;
    g.strokeStyle = rgba(darken(p.color, 0.55), 0.7);
    g.setLineDash([2 / ctx.px, 3 / ctx.px]);
    circle(g, p.x, p.y, p.r * 1.9);
    g.stroke();
    g.setLineDash([]);
    g.restore();
    cell(g, p.x, p.y, p.r * 1.2, p.color, {}, ctx);
  },

  projectile(g, p, ctx) {
    const big = p.kind === 'big', tr = p.trail ?? [];
    g.save();
    if (tr.length > 1) {
      const pts = tr.concat([{ x: p.x, y: p.y, r: p.r * 0.9 }]);
      const k = big ? 0.9 : 0.6;
      const top = pts.map((t) => [t.x - Math.sin(p.angle) * t.r * k, t.y + Math.cos(p.angle) * t.r * k]);
      const bot = pts.map((t) => [t.x + Math.sin(p.angle) * t.r * k, t.y - Math.cos(p.angle) * t.r * k]).reverse();
      const t0 = tr[0], gr = g.createLinearGradient(t0.x, t0.y, p.x, p.y);
      gr.addColorStop(0, rgba(p.color, 0));
      gr.addColorStop(1, rgba(p.color, big ? 0.55 : 0.4));
      g.fillStyle = gr;
      ribbon(g, top.concat(bot));
      g.closePath();
      g.fill();
      g.strokeStyle = rgba(darken(p.color, 0.55), 0.5);
      g.lineWidth = 1 / ctx.px;
      g.setLineDash([2 / ctx.px, 4 / ctx.px]);
      ribbon(g, top);
      g.stroke();
      g.setLineDash([]);
    }
    const gl = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 2.6);
    gl.addColorStop(0, rgba(p.color, 0.45));
    gl.addColorStop(1, rgba(p.color, 0));
    g.fillStyle = gl;
    circle(g, p.x, p.y, p.r * 2.6);
    g.fill();
    g.restore();
    cell(g, p.x, p.y, p.r, p.color, {}, ctx);
    if (big) {
      g.save();
      g.lineWidth = 1 / ctx.px;
      g.strokeStyle = rgba(darken(p.color, 0.5), 0.6);
      g.setLineDash([3 / ctx.px, 4 / ctx.px]);
      circle(g, p.x, p.y, p.r * 1.6);
      g.stroke();
      g.restore();
    }
  },

  beam(g, b, ctx) {
    const dx = b.x1 - b.x0, dy = b.y1 - b.y0, len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
    const W = Math.max(5, b.width * 0.7), t = b.t, N = 70;
    const centre = [];
    for (let i = 0; i <= N; i++) {
      const u = i / N, j = Math.sin(u * 70 + t * 38) * 0.35 * (0.3 + u);
      centre.push([b.x0 + dx * u + nx * j, b.y0 + dy * u + ny * j]);
    }
    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    // heat shimmer: wavering fine lines either side, distorting the field
    for (let k = 0; k < 8; k++) {
      const side = k % 2 ? 1 : -1, off = (1.5 + (k >> 1) * 0.85) * W, ph = k * 1.7;
      const pts = centre.map((p, i) => {
        const u = i / N, o = side * (off + Math.sin(u * 16 + t * 4.5 + ph) * W * 0.4);
        return [p[0] + nx * o, p[1] + ny * o];
      });
      g.lineWidth = 1.3;
      g.strokeStyle = k % 4 < 2 ? `rgba(255,110,70,${0.3 - (k >> 1) * 0.05})` : `rgba(20,60,70,${0.2 - (k >> 1) * 0.035})`;
      ribbon(g, pts);
      g.stroke();
    }
    // rangefinder ticks on one side
    g.strokeStyle = 'rgba(20,48,56,.5)';
    g.lineWidth = 1;
    g.beginPath();
    for (let d = 20, i = 0; d < len; d += 20, i++) {
      const o0 = W * 4.2, o1 = o0 + (i % 5 === 4 ? 9 : 4);
      g.moveTo(b.x0 + ux * d + nx * o0, b.y0 + uy * d + ny * o0);
      g.lineTo(b.x0 + ux * d + nx * o1, b.y0 + uy * d + ny * o1);
    }
    g.stroke();
    ctx.util.text(g, `ΔL ${(len * 0.37).toFixed(1)} µm`, b.x0 + dx * 0.5 + nx * (W * 4.2 + 22), b.y0 + dy * 0.5 + ny * (W * 4.2 + 22), { font: MONO, size: 11, color: 'rgba(20,48,56,.8)', align: 'center', spacing: 1 });
    // haze, halo, hot body, white core
    for (const [m, a] of [[4.2, 0.06], [2.6, 0.1], [1.5, 0.22]]) {
      g.lineWidth = W * m;
      g.strokeStyle = `rgba(255,45,85,${a})`;
      ribbon(g, centre);
      g.stroke();
    }
    g.lineWidth = W * 0.78;
    g.strokeStyle = 'rgba(255,60,70,.9)';
    ribbon(g, centre);
    g.stroke();
    g.lineWidth = W * 0.4;
    g.strokeStyle = '#ffb25a';
    ribbon(g, centre);
    g.stroke();
    g.lineWidth = W * 0.16;
    g.strokeStyle = '#fffaf0';
    ribbon(g, centre);
    g.stroke();
    // emitter lens
    g.lineWidth = 1.4;
    g.strokeStyle = 'rgba(20,48,56,.8)';
    circle(g, b.x0, b.y0, W * 1.5);
    g.stroke();
    const mb = g.createRadialGradient(b.x0, b.y0, 0, b.x0, b.y0, W * 2);
    mb.addColorStop(0, 'rgba(255,255,255,.95)');
    mb.addColorStop(0.35, 'rgba(255,140,80,.6)');
    mb.addColorStop(1, 'rgba(255,45,85,0)');
    g.fillStyle = mb;
    circle(g, b.x0, b.y0, W * 2);
    g.fill();
    // heat motes lifting off the beam
    const r = ctx.rng(5);
    for (let i = 0; i < 18; i++) {
      const u = r(), o = (r() - 0.5) * W * 2.4, s = 0.8 + r() * 1.4;
      g.fillStyle = `rgba(255,${120 + r() * 80 | 0},70,${0.4 + r() * 0.5})`;
      circle(g, b.x0 + dx * u + nx * o, b.y0 + dy * u + ny * o, s);
      g.fill();
    }
    g.restore();
  },

  impact(g, i, ctx) {
    const k = i.age, fade = Math.pow(1 - k, 1.15), px = ctx.px;
    g.save();
    if (i.kind === 'beam') {
      const ang = i.angle, R = i.r;
      // scorch / cauterised ring, dark and flattened to the surface
      g.save();
      g.translate(i.x, i.y);
      g.rotate(ang);
      g.scale(0.55, 1);
      g.lineWidth = 3.5;
      g.strokeStyle = 'rgba(70,30,20,.4)';
      circle(g, 0, 0, R * 0.5);
      g.stroke();
      g.lineWidth = 1.5;
      g.strokeStyle = 'rgba(255,90,60,.7)';
      circle(g, 0, 0, R * 0.38);
      g.stroke();
      g.restore();
      // smoke curls
      g.strokeStyle = 'rgba(60,80,86,.28)';
      g.lineWidth = 2;
      for (let n = 0; n < 3; n++) {
        const a = ang + Math.PI + (n - 1) * 0.5;
        g.beginPath();
        g.moveTo(i.x + Math.cos(a) * R * 0.2, i.y + Math.sin(a) * R * 0.2);
        g.bezierCurveTo(i.x + Math.cos(a) * R * 0.6, i.y + Math.sin(a) * R * 0.6 - 6, i.x + Math.cos(a + 0.5) * R * 0.8, i.y + Math.sin(a) * R * 0.9 - 14, i.x + Math.cos(a + 0.2) * R * 1.1, i.y + Math.sin(a) * R * 1.1 - 26);
        g.stroke();
      }
      // molten glow, hot core
      const gl = g.createRadialGradient(i.x, i.y, 0, i.x, i.y, R * 0.8);
      gl.addColorStop(0, 'rgba(255,255,255,1)');
      gl.addColorStop(0.18, 'rgba(255,214,120,.95)');
      gl.addColorStop(0.45, 'rgba(255,90,60,.55)');
      gl.addColorStop(1, 'rgba(255,45,85,0)');
      g.fillStyle = gl;
      circle(g, i.x, i.y, R * 0.8);
      g.fill();
      // sparks spat back along the surface
      for (let n = 0; n < 12; n++) {
        const a = ang + Math.PI + (n - 5.5) * 0.28 + (hash(n, 3) - 0.5) * 0.2, l0 = R * 0.2, l1 = R * (0.55 + 0.5 * hash(n, 9));
        g.lineWidth = 1.6;
        g.strokeStyle = n % 3 ? '#ff8a1e' : '#ff3355';
        g.beginPath();
        g.moveTo(i.x + Math.cos(a) * l0, i.y + Math.sin(a) * l0);
        g.lineTo(i.x + Math.cos(a) * l1, i.y + Math.sin(a) * l1);
        g.stroke();
        g.fillStyle = '#fff3d0';
        circle(g, i.x + Math.cos(a) * l1, i.y + Math.sin(a) * l1, 1.6);
        g.fill();
      }
      // leaked vesicles
      for (let n = 0; n < 5; n++) {
        const a = ang + Math.PI + (n - 2) * 0.7, d = R * (0.7 + 0.3 * n * 0.25);
        vesicle(g, i.x + Math.cos(a) * d, i.y + Math.sin(a) * d, 3 + (n % 2) * 1.8, '#e0457f', 0.9, px);
      }
      g.restore();
      return;
    }
    const big = i.kind === 'burst', col = i.color;
    // stain splat
    g.save();
    g.globalCompositeOperation = 'multiply';
    g.beginPath();
    const lobes = 14, sr = i.r * (0.5 + 0.55 * k);
    for (let n = 0; n <= lobes; n++) {
      const a = (n / lobes) * TAU, rr = sr * (0.7 + 0.6 * hash(n, 2));
      g.lineTo(i.x + Math.cos(a) * rr, i.y + Math.sin(a) * rr);
    }
    g.closePath();
    g.fillStyle = rgba(col, 0.6 * fade);
    g.fill();
    g.restore();
    // flash
    const fl = g.createRadialGradient(i.x, i.y, 0, i.x, i.y, i.r * (0.4 + 0.4 * k));
    fl.addColorStop(0, `rgba(255,255,255,${0.95 * (1 - k) ** 2})`);
    fl.addColorStop(0.4, rgba(col, 0.45 * fade));
    fl.addColorStop(1, rgba(col, 0));
    g.fillStyle = fl;
    circle(g, i.x, i.y, i.r * (0.4 + 0.4 * k));
    g.fill();
    // torn membrane edge: gapped, jagged ring with outward shards
    const R = i.r * (0.32 + 0.6 * k), n = 18;
    g.lineWidth = big ? 2 : 1.6;
    g.strokeStyle = rgba(darken(col, 0.6), 0.95 * fade);
    g.lineJoin = 'miter';
    const P = (j) => {
      const a = (j / n) * TAU + 0.3, rr = R * (j % 2 ? 1.14 : 0.92) * (0.9 + 0.2 * hash(j, 5));
      return [i.x + Math.cos(a) * rr, i.y + Math.sin(a) * rr];
    };
    for (let j = 0; j < n; j++) {
      if ((j * 7 + 2) % 5 === 0) continue;
      const a = P(j), c = P(j + 1);
      g.beginPath();
      g.moveTo(a[0], a[1]);
      g.lineTo(c[0], c[1]);
      g.stroke();
    }
    for (let j = 1; j < n; j += 3) {
      const a = P(j), ang = Math.atan2(a[1] - i.y, a[0] - i.x), l = i.r * 0.13;
      g.beginPath();
      g.moveTo(a[0] - Math.sin(ang) * 2.2, a[1] + Math.cos(ang) * 2.2);
      g.lineTo(a[0] + Math.cos(ang) * l, a[1] + Math.sin(ang) * l);
      g.lineTo(a[0] + Math.sin(ang) * 2.2, a[1] - Math.cos(ang) * 2.2);
      g.stroke();
    }
    // leaking fluid jets and vesicles
    const nv = big ? 12 : 8;
    for (let j = 0; j < nv; j++) {
      const a = (j / nv) * TAU + hash(j, 1) * 0.5, d = i.r * (0.4 + k * (0.6 + 0.8 * hash(j, 4))), vr = i.r * (0.06 + 0.09 * hash(j, 8));
      g.lineWidth = Math.max(1, vr * 0.5);
      g.strokeStyle = rgba(col, 0.5 * fade);
      g.beginPath();
      g.moveTo(i.x + Math.cos(a) * R * 0.8, i.y + Math.sin(a) * R * 0.8);
      g.lineTo(i.x + Math.cos(a) * d, i.y + Math.sin(a) * d);
      g.stroke();
      vesicle(g, i.x + Math.cos(a) * d, i.y + Math.sin(a) * d, vr, col, Math.min(1, 1.6 * fade), px);
    }
    g.restore();
  },

  particle(g, p, ctx) {
    vesicle(g, p.x, p.y, Math.max(1.2, p.r * 1.3), p.color, p.alpha, ctx.px);
  },

  pop(g, p, ctx) {
    const k = p.age, fade = 1 - k, R = p.r * (1.05 + k * 1.1);
    g.save();
    g.globalAlpha *= fade;
    g.lineWidth = 1.6;
    g.strokeStyle = 'rgba(20,48,56,.85)';
    g.setLineDash([R * 0.35, R * 0.3]);
    circle(g, p.x, p.y, R);
    g.stroke();
    g.setLineDash([]);
    for (let n = 0; n < 10; n++) {
      const a = (n / 10) * TAU + 0.3, d = R * (0.9 + k * 0.8);
      vesicle(g, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, 1.8 + (n % 3) * 0.9, [PLAYER, '#e0457f', '#1fb37a'][n % 3], 1, ctx.px);
    }
    g.restore();
  },

  hud(g, h, ctx) {
    const { w, h: H } = ctx, F = MONO, T = 'rgba(20,48,56,';
    const panel = (x, y, ww, hh, a = 0.66) => {
      g.save();
      g.shadowColor = 'rgba(20,60,70,.18)';
      g.shadowBlur = 12;
      g.shadowOffsetY = 3;
      g.fillStyle = `rgba(250,254,253,${a})`;
      g.fillRect(x, y, ww, hh);
      g.restore();
      g.strokeStyle = `${T}.55)`;
      g.lineWidth = 1;
      g.strokeRect(x + 0.5, y + 0.5, ww - 1, hh - 1);
    };
    const m = h.minimap;
    panel(24, 24, m.w, m.h, 0.7);
    g.save();
    g.beginPath();
    g.rect(25, 25, m.w - 2, m.h - 2);
    g.clip();
    g.strokeStyle = 'rgba(31,122,140,.16)';
    g.lineWidth = 1;
    g.beginPath();
    for (let x = 24 + 20; x < 24 + m.w; x += 20) {
      g.moveTo(x, 24);
      g.lineTo(x, 24 + m.h);
    }
    for (let y = 24 + 20; y < 24 + m.h; y += 20) {
      g.moveTo(24, y);
      g.lineTo(24 + m.w, y);
    }
    g.stroke();
    g.setLineDash([3, 4]);
    g.strokeStyle = 'rgba(31,122,140,.5)';
    g.beginPath();
    g.moveTo(24 + m.w / 2, 24);
    g.lineTo(24 + m.w / 2, 24 + m.h);
    g.moveTo(24, 24 + m.h / 2);
    g.lineTo(24 + m.w, 24 + m.h / 2);
    g.stroke();
    g.setLineDash([]);
    g.restore();
    ctx.util.text(g, 'SCAN 40x', 24 + 8, 24 + m.h - 8, { font: F, size: 9, color: `${T}.55)`, spacing: 1.5 });
    for (const d of m.dots) {
      const x = 40 + d.x * (m.w - 32), y = 40 + d.y * (m.h - 32);
      const c = d.team === 'player' ? PLAYER : '#e0457f';
      g.fillStyle = rgba(c, 0.4);
      circle(g, x, y, 5.5);
      g.fill();
      g.lineWidth = 1.2;
      g.strokeStyle = rgba(darken(c, 0.5), 0.95);
      circle(g, x, y, 3.2);
      g.stroke();
      g.fillStyle = c;
      circle(g, x, y, 1.6);
      g.fill();
    }
    // level / xp readout
    panel(w - 280, 24, 256, 40, 0.7);
    ctx.util.text(g, h.level.toUpperCase(), w - 266, 51, { font: F, size: 19, weight: 700, color: `${T}.95)`, spacing: 2 });
    ctx.util.text(g, `XP ${String(Math.round(h.xp * 100)).padStart(3, '0')}%`, w - 36, 38, { font: F, size: 10, color: `${T}.7)`, spacing: 1.5, align: 'right' });
    const seg = (x, y, ww, hh, frac, col) => {
      g.fillStyle = 'rgba(20,48,56,.12)';
      g.fillRect(x, y, ww, hh);
      g.fillStyle = col;
      g.fillRect(x, y, ww * frac, hh);
      g.strokeStyle = 'rgba(250,254,253,.9)';
      g.lineWidth = 1.5;
      g.beginPath();
      for (let sx = x + 6; sx < x + ww; sx += 6) {
        g.moveTo(sx, y);
        g.lineTo(sx, y + hh);
      }
      g.stroke();
      g.strokeStyle = `${T}.6)`;
      g.lineWidth = 1;
      g.strokeRect(x + 0.5, y + 0.5, ww - 1, hh - 1);
    };
    seg(w - 190, 46, 154, 8, h.xp, TEAL);
    // bottom plate
    panel(24, H - 82, w - 48, 58);
    ctx.util.text(g, h.name.toUpperCase(), 46, H - 55, { font: F, size: 14, weight: 700, color: `${T}.95)`, spacing: 2.4 });
    ctx.util.text(g, `HP ${String(Math.round(h.hp * 100)).padStart(3, '0')}%`, w / 2, H - 55, { font: F, size: 12, weight: 600, color: `${T}.75)`, spacing: 2, align: 'center' });
    ctx.util.text(g, h.left.toUpperCase(), w - 46, H - 55, { font: F, size: 12, color: `${T}.75)`, align: 'right', spacing: 2 });
    seg(46, H - 44, w - 92, 10, h.hp, '#12a58a');
  },

  menuTitle(g, m, ctx) {
    g.save();
    g.font = `300 ${m.size + 8}px ${ctx.fonts.display}`;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.letterSpacing = '5px';
    const y = m.cy + 22;
    g.fillStyle = 'rgba(20,48,56,.97)';
    g.fillText(m.title, m.cx, y);
    g.restore();
    ctx.util.text(g, 'SPECIMEN 001  /  CULTURE: SOAP TANK  /  400x', m.cx, m.cy - m.size * 0.7 - 6, { font: MONO, size: 9.5, color: 'rgba(31,122,140,.9)', align: 'center', spacing: 2 });
    g.save();
    g.strokeStyle = 'rgba(20,48,56,.6)';
    g.lineWidth = 1;
    const y2 = y + 30;
    g.beginPath();
    g.moveTo(m.cx - 90, y2);
    g.lineTo(m.cx + 90, y2);
    for (let i = -9; i <= 9; i++) {
      g.moveTo(m.cx + i * 10, y2);
      g.lineTo(m.cx + i * 10, y2 + (i % 3 === 0 ? 7 : 3.5));
    }
    g.stroke();
    g.restore();
  },

  menuButton(g, it, ctx) {
    const { cx, cy, w, h } = it, hov = !!it.hovered;
    g.save();
    g.shadowColor = hov ? 'rgba(31,160,140,.6)' : 'rgba(20,60,70,.25)';
    g.shadowBlur = hov ? 16 : 10;
    g.shadowOffsetY = hov ? 0 : 3;
    g.beginPath();
    g.ellipse(cx, cy, w / 2, h / 2, 0, 0, TAU);
    const gr = g.createRadialGradient(cx - w * 0.15, cy - h * 0.2, 0, cx, cy, w * 0.6);
    if (it.primary) {
      gr.addColorStop(0, '#4d86f0');
      gr.addColorStop(1, '#1d4fb8');
    } else {
      gr.addColorStop(0, 'rgba(255,255,255,.95)');
      gr.addColorStop(1, 'rgba(226,240,238,.9)');
    }
    g.fillStyle = gr;
    g.fill();
    g.restore();
    g.save();
    g.lineWidth = hov ? 2 : 1.3;
    g.strokeStyle = hov ? '#12a58a' : 'rgba(20,48,56,.85)';
    g.beginPath();
    g.ellipse(cx, cy, w / 2, h / 2, 0, 0, TAU);
    g.stroke();
    g.lineWidth = 1;
    g.strokeStyle = it.primary ? 'rgba(255,255,255,.5)' : 'rgba(31,122,140,.4)';
    g.setLineDash([2, 3]);
    g.beginPath();
    g.ellipse(cx, cy, w / 2 - 5, h / 2 - 5, 0, 0, TAU);
    g.stroke();
    g.restore();
    ctx.util.icon(g, it.icon, cx, cy, it.iconSize, it.primary ? '#ffffff' : '#143038', 1.6);
    if (hov) ctx.util.text(g, it.label.toUpperCase(), cx, cy + h / 2 + 22, { font: MONO, size: 10, weight: 600, color: 'rgba(20,48,56,.9)', align: 'center', spacing: 2.4 });
  },
};
