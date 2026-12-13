// Style 9: Liquid Chrome. Mercury droplets in a dark graphite studio. Bubbles are mirror-metal spheres with an
// environment reflection (sky, bright horizon line, dark ground, floor bounce) and sharp softbox speculars,
// cool steel-blue for the player and rose-gold / copper for enemies. Thin metal UI strokes. Hits throw beading
// metal droplets; the beam is a molten white-hot streak with liquid-metal spatter.
import { mix, lighten, darken, hueOf, rgba, clamp, TAU } from '../lib/util.js';

const LIGHT = -2.3;
const hash = (a, b) => {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

const PLAYER = '#6fa6e6';
const TIER = ['#f2b8a6', '#eba08c', '#e38a72', '#da7656', '#cf6840', '#c15a30', '#d9a04a', '#f1d58a'];

/** Environment colours for a metal: sky, horizon, ground, floor bounce, rim. */
function env(c) {
  return { sky: mix(c, '#2a3441', 0.35), hor: lighten(c, 0.82), gnd: darken(c, 0.9), bounce: mix(c, '#ffffff', 0.05), rim: lighten(c, 0.5) };
}
const BRASS = env('#d6ae56');
const PLAYER_ENV = { sky: '#4d6e98', hor: '#eef6ff', gnd: '#070d15', bounce: '#5d8fc8', rim: '#cfe4fa' };
const metalFor = (b, pal) => {
  const h = hueOf(b.base);
  const body = h > 150 && h < 260;
  const tint = b.team === 'player' ? pal.team.player : b.team === 'enemy' ? pal.team.enemy[clamp(b.tier - 1, 0, 7)] : null;
  if (!tint) return env(mix(b.base, '#b8c4d2', 0.5));
  if (body) return b.team === 'player' ? PLAYER_ENV : env(tint);
  return { ...BRASS, bounce: mix(BRASS.bounce, tint, 0.25) };
};

function circle(g, x, y, r) {
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
}

/** One mirror sphere. m: environment colours. */
function chrome(g, x, y, r, m, o, ctx) {
  const px = ctx.px, rp = r * px, L = LIGHT - ctx.rot;
  const down = Math.PI / 2 - ctx.rot;
  g.save();
  g.globalAlpha *= o.alpha ?? 1;
  if (rp < 3.2) {
    circle(g, x, y, r);
    g.fillStyle = mix(m.sky, m.hor, 0.55);
    g.fill();
    g.lineWidth = Math.max(0.8 / px, r * 0.18);
    g.strokeStyle = 'rgba(0,0,0,.6)';
    g.stroke();
    g.restore();
    return;
  }
  // soft contact shadow toward world-down, also reads as occlusion on neighbours
  if (!o.noShadow) {
    const sx = x + Math.cos(down) * r * 0.32, sy = y + Math.sin(down) * r * 0.32;
    const sh = g.createRadialGradient(sx, sy, r * 0.55, sx, sy, r * 1.4);
    sh.addColorStop(0, 'rgba(0,0,0,.5)');
    sh.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = sh;
    circle(g, sx, sy, r * 1.4);
    g.fill();
  }
  g.save();
  circle(g, x, y, r);
  g.clip();
  g.translate(x, y);
  g.rotate(-ctx.rot + (hash(x, y) - 0.5) * 0.35);
  // mirrored environment
  const gr = g.createLinearGradient(0, -r, 0, r);
  gr.addColorStop(0, darken(m.sky, 0.25));
  gr.addColorStop(0.3, m.sky);
  gr.addColorStop(0.46, mix(m.sky, m.hor, 0.55));
  gr.addColorStop(0.495, m.hor);
  gr.addColorStop(0.505, m.gnd);
  gr.addColorStop(0.6, mix(m.gnd, m.bounce, 0.12));
  gr.addColorStop(0.86, mix(m.gnd, m.bounce, 0.55));
  gr.addColorStop(1, m.bounce);
  g.fillStyle = gr;
  g.fillRect(-r, -r, r * 2, r * 2);
  // sphere falloff: edges roll off darker, with a thin bright rim at the very edge
  g.rotate(ctx.rot - (hash(x, y) - 0.5) * 0.35);
  const ed = g.createRadialGradient(0, 0, r * 0.4, 0, 0, r);
  ed.addColorStop(0, 'rgba(0,0,0,0)');
  ed.addColorStop(0.8, 'rgba(0,0,0,.14)');
  ed.addColorStop(1, 'rgba(0,0,0,.5)');
  g.fillStyle = ed;
  g.fillRect(-r, -r, r * 2, r * 2);
  if (rp > 6) {
    // sharp speculars: a rectangular softbox and a thin strip light
    g.save();
    g.rotate(L + Math.PI / 2);
    g.translate(0, -r * 0.55);
    const w = r * 0.46, h = r * 0.2;
    g.fillStyle = 'rgba(255,255,255,.18)';
    g.beginPath();
    g.roundRect(-w * 1.25, -h * 1.5, w * 2.5, h * 3, h);
    g.fill();
    g.fillStyle = '#fff';
    g.beginPath();
    g.roundRect(-w, -h, w * 2, h * 2, h * 0.5);
    g.fill();
    g.restore();
    g.lineCap = 'round';
    g.lineWidth = Math.max(0.9 / px, r * 0.045);
    g.strokeStyle = 'rgba(255,255,255,.55)';
    g.beginPath();
    g.arc(0, 0, r * 0.82, L + Math.PI - 0.75, L + Math.PI - 0.3);
    g.stroke();
    if (rp > 11) {
      g.fillStyle = 'rgba(255,255,255,.8)';
      circle(g, -Math.cos(L) * r * 0.5, -Math.sin(L) * r * 0.5, r * 0.05);
      g.fill();
    }
  } else {
    g.fillStyle = '#fff';
    circle(g, Math.cos(L) * r * 0.4, Math.sin(L) * r * 0.4, Math.max(0.6 / px, r * 0.16));
    g.fill();
  }
  g.restore();
  // outline: dark edge for separation plus a fine tinted rim
  g.lineWidth = Math.max(0.9 / px, r * 0.035);
  g.strokeStyle = 'rgba(2,4,6,.75)';
  circle(g, x, y, r);
  g.stroke();
  if (rp > 7) {
    g.lineWidth = Math.max(0.7 / px, r * 0.02);
    g.strokeStyle = rgba(m.rim, 0.5);
    circle(g, x, y, r * 0.965);
    g.stroke();
  }
  g.restore();
}

/** A tiny flying metal bead in a given base colour, with a speed tail. */
function bead(g, x, y, r, col, ctx, tail) {
  const m = env(col);
  if (tail) {
    const len = Math.hypot(tail[0], tail[1]);
    if (len > 0.5) {
      const nx = -tail[1] / len, ny = tail[0] / len;
      const tx = x - tail[0], ty = y - tail[1];
      const gr = g.createLinearGradient(x, y, tx, ty);
      gr.addColorStop(0, rgba(lighten(col, 0.5), 0.85));
      gr.addColorStop(1, rgba(col, 0));
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(x + nx * r, y + ny * r);
      g.lineTo(tx, ty);
      g.lineTo(x - nx * r, y - ny * r);
      g.closePath();
      g.fill();
    }
  }
  chrome(g, x, y, r, m, { noShadow: true }, ctx);
}

function ribbon(g, pts) {
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
}

const chromeGrad = (g, x0, y0, x1, y1, a = 1) => {
  const gr = g.createLinearGradient(x0, y0, x1, y1);
  gr.addColorStop(0, `rgba(235,244,255,${a})`);
  gr.addColorStop(0.35, `rgba(120,142,168,${a * 0.8})`);
  gr.addColorStop(0.5, `rgba(30,38,48,${a * 0.9})`);
  gr.addColorStop(0.7, `rgba(150,172,198,${a * 0.85})`);
  gr.addColorStop(1, `rgba(240,247,255,${a})`);
  return gr;
};

export default {
  id: '09-liquid-chrome',
  name: 'Liquid Chrome',
  blurb: 'Mercury droplets in a graphite studio. Mirror-metal bubbles with a horizon reflection and sharp speculars, steel-blue for the player and rose-gold or copper for enemies. Thin metal UI, molten beam.',
  fonts: { display: 'Lato, sans-serif', ui: 'Lato, sans-serif', displayWeight: 300 },
  palette: {
    bg: '#0e1013',
    text: '#e6ecf3',
    accent: '#a9c4e4',
    team: { player: PLAYER, enemy: TIER },
    swatches: [
      { name: 'graphite', color: '#0e1013' },
      { name: 'studio', color: '#2a3038' },
      { name: 'steel', color: '#6fa6e6' },
      { name: 'mirror', color: '#eef6ff' },
      { name: 'rose gold', color: '#f2b8a6' },
      { name: 'copper', color: '#c15a30' },
      { name: 'brass', color: '#d6ae56' },
      { name: 'molten', color: '#ffd9a0' },
    ],
  },

  background(g, d, ctx) {
    const { w, h } = ctx;
    const hz = h * 0.56;
    const wall = g.createLinearGradient(0, 0, 0, hz);
    wall.addColorStop(0, '#1b2026');
    wall.addColorStop(1, '#2b323b');
    g.fillStyle = wall;
    g.fillRect(0, 0, w, hz);
    const floor = g.createLinearGradient(0, hz, 0, h);
    floor.addColorStop(0, '#222830');
    floor.addColorStop(0.35, '#13171c');
    floor.addColorStop(1, '#07090b');
    g.fillStyle = floor;
    g.fillRect(0, hz, w, h - hz);
    g.save();
    g.globalCompositeOperation = 'lighter';
    // soft light sweeps on the backdrop
    g.save();
    g.rotate(0.45);
    for (let i = 0; i < 3; i++) {
      const sx = (i - 0.3) * w * 0.38, sw = w * (0.1 + 0.05 * i);
      const sh = g.createLinearGradient(sx, 0, sx + sw, 0);
      sh.addColorStop(0, 'rgba(150,175,205,0)');
      sh.addColorStop(0.5, 'rgba(150,175,205,.06)');
      sh.addColorStop(1, 'rgba(150,175,205,0)');
      g.fillStyle = sh;
      g.fillRect(sx, -h * 0.3, sw, h * 1.8);
    }
    g.restore();
    // pool of light on the floor, flattened
    g.save();
    g.translate(w * 0.46, h * 0.72);
    g.scale(1, 0.38);
    const pool = g.createRadialGradient(0, 0, 0, 0, 0, w * 0.5);
    pool.addColorStop(0, 'rgba(140,170,205,.2)');
    pool.addColorStop(1, 'rgba(140,170,205,0)');
    g.fillStyle = pool;
    g.fillRect(-w, -w, w * 2, w * 2);
    g.restore();
    // horizon haze line
    const hl = g.createLinearGradient(0, hz - 14, 0, hz + 14);
    hl.addColorStop(0, 'rgba(180,200,225,0)');
    hl.addColorStop(0.5, 'rgba(180,200,225,.12)');
    hl.addColorStop(1, 'rgba(180,200,225,0)');
    g.fillStyle = hl;
    g.fillRect(0, hz - 14, w, 28);
    // floor reflection of the light source, a pale vertical streak
    g.restore();
    // fine dust
    const r = ctx.rng(d.kind.length * 5 + Math.round(w));
    for (let i = 0; i < (w * h) / 30000; i++) {
      g.fillStyle = `rgba(210,225,245,${0.04 + r() * 0.1})`;
      circle(g, r() * w, r() * h, 0.5 + r() * 1);
      g.fill();
    }
    const vg = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.4, w / 2, h / 2, Math.hypot(w, h) * 0.62);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,.6)');
    g.fillStyle = vg;
    g.fillRect(0, 0, w, h);
  },

  arena(g, a) {
    g.save();
    g.beginPath();
    g.rect(a.cx - a.r * 3, a.cy - a.r * 3, a.r * 6, a.r * 6);
    g.arc(a.cx, a.cy, a.r, 0, TAU, true);
    g.fillStyle = 'rgba(0,0,0,.28)';
    g.fill('evenodd');
    g.lineWidth = 12;
    g.strokeStyle = 'rgba(0,0,0,.35)';
    circle(g, a.cx, a.cy, a.r + 5);
    g.stroke();
    const c = g.createConicGradient(0.6, a.cx, a.cy);
    for (const [p, v] of [[0, 235], [0.12, 70], [0.25, 200], [0.4, 40], [0.55, 220], [0.7, 60], [0.85, 210], [1, 235]]) c.addColorStop(p, `rgba(${v},${v + 8},${v + 18},.9)`);
    g.lineWidth = 3;
    g.strokeStyle = c;
    circle(g, a.cx, a.cy, a.r);
    g.stroke();
    g.lineWidth = 1;
    g.strokeStyle = 'rgba(190,210,235,.22)';
    circle(g, a.cx, a.cy, a.r - 10);
    g.stroke();
    g.restore();
  },

  tankUnder(g, t, ctx) {
    const tint = t.team === 'player' ? PLAYER : TIER[clamp(t.tier - 1, 0, 7)];
    const R = t.extent * 1.15;
    g.save();
    g.globalCompositeOperation = 'lighter';
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, R);
    gr.addColorStop(0, rgba(tint, 0.13));
    gr.addColorStop(0.6, rgba(tint, 0.05));
    gr.addColorStop(1, rgba(tint, 0));
    g.fillStyle = gr;
    circle(g, 0, 0, R);
    g.fill();
    g.restore();
  },

  bubble(g, b, ctx) {
    if (b.kind === 'free') {
      const a = 0.2 + 0.4 * (b.depth ?? 0.5);
      g.save();
      g.globalAlpha *= a;
      circle(g, b.x, b.y, b.r);
      g.fillStyle = 'rgba(150,175,205,.07)';
      g.fill();
      g.lineWidth = Math.max(1 / ctx.px, b.r * 0.08);
      g.strokeStyle = 'rgba(190,212,238,.7)';
      g.stroke();
      if (b.r * ctx.px > 5) {
        g.fillStyle = 'rgba(255,255,255,.9)';
        circle(g, b.x - b.r * 0.4, b.y - b.r * 0.4, b.r * 0.12);
        g.fill();
      }
      g.restore();
      return;
    }
    chrome(g, b.x, b.y, b.r, metalFor(b, ctx.palette), { alpha: (b.alpha ?? 1) * (b.kind === 'debris' ? 0.95 : 1) }, ctx);
  },

  pickup(g, p, ctx) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    const gl = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 3);
    gl.addColorStop(0, rgba(p.color, 0.3));
    gl.addColorStop(1, rgba(p.color, 0));
    g.fillStyle = gl;
    circle(g, p.x, p.y, p.r * 3);
    g.fill();
    g.restore();
    chrome(g, p.x, p.y, p.r * 1.2, env(p.color), {}, ctx);
    g.save();
    g.lineWidth = 1 / ctx.px;
    g.strokeStyle = rgba(lighten(p.color, 0.5), 0.6);
    circle(g, p.x, p.y, p.r * 1.7);
    g.stroke();
    g.restore();
  },

  projectile(g, p, ctx) {
    const big = p.kind === 'big', tr = p.trail ?? [];
    g.save();
    g.globalCompositeOperation = 'lighter';
    if (tr.length > 1) {
      const pts = tr.concat([{ x: p.x, y: p.y, r: p.r * 0.9 }]);
      const k = big ? 0.95 : 0.7;
      const top = pts.map((t) => [t.x - Math.sin(p.angle) * t.r * k, t.y + Math.cos(p.angle) * t.r * k]);
      const bot = pts.map((t) => [t.x + Math.sin(p.angle) * t.r * k, t.y - Math.cos(p.angle) * t.r * k]).reverse();
      const t0 = tr[0], gr = g.createLinearGradient(t0.x, t0.y, p.x, p.y);
      gr.addColorStop(0, rgba(p.color, 0));
      gr.addColorStop(1, rgba(lighten(p.color, 0.3), big ? 0.6 : 0.4));
      g.fillStyle = gr;
      ribbon(g, top.concat(bot));
      g.closePath();
      g.fill();
      g.lineWidth = Math.max(1 / ctx.px, p.r * 0.1);
      g.strokeStyle = gr;
      ribbon(g, pts.map((t) => [t.x, t.y]));
      g.stroke();
    }
    const gl = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * (big ? 3.4 : 2.6));
    gl.addColorStop(0, rgba(p.color, 0.5));
    gl.addColorStop(1, rgba(p.color, 0));
    g.fillStyle = gl;
    circle(g, p.x, p.y, p.r * (big ? 3.4 : 2.6));
    g.fill();
    g.restore();
    if (big) for (let i = 2; i < tr.length; i += 3) bead(g, tr[i].x, tr[i].y + (i % 2 ? 6 : -6), tr[i].r * 0.26, p.color, ctx);
    chrome(g, p.x, p.y, p.r, env(lighten(p.color, 0.15)), { noShadow: true }, ctx);
    g.save();
    g.globalCompositeOperation = 'lighter';
    const core = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 0.6);
    core.addColorStop(0, 'rgba(255,255,255,.5)');
    core.addColorStop(1, rgba(p.color, 0));
    g.fillStyle = core;
    circle(g, p.x, p.y, p.r * 0.6);
    g.fill();
    g.restore();
  },

  beam(g, b, ctx) {
    const dx = b.x1 - b.x0, dy = b.y1 - b.y0, len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
    const W = Math.max(6, b.width * 0.5), t = b.t, N = 90;
    const centre = [], wid = [];
    for (let i = 0; i <= N; i++) {
      const u = i / N, env2 = Math.pow(Math.sin(Math.PI * clamp(u, 0, 1)), 0.3);
      const wob = (Math.sin(u * 15 + t * 3.4) * 0.14 + Math.sin(u * 5.5 - t * 2.2) * 0.1) * W * (0.2 + 0.8 * env2);
      centre.push([b.x0 + dx * u + nx * wob, b.y0 + dy * u + ny * wob]);
      wid.push(0.7 + 0.22 * Math.sin(u * 22 + t * 5) + 0.12 * Math.sin(u * 51 - t * 3));
    }
    const seg = (mult, color, alpha) => {
      g.strokeStyle = color;
      for (let i = 0; i < N; i++) {
        g.lineWidth = W * mult * wid[i] * (0.65 + 0.35 * Math.min(1, i / 6));
        g.globalAlpha = alpha;
        g.beginPath();
        g.moveTo(centre[i][0], centre[i][1]);
        g.lineTo(centre[i + 1][0], centre[i + 1][1]);
        g.stroke();
      }
    };
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.lineCap = 'round';
    seg(5, 'rgb(255,110,40)', 0.045);
    seg(3, 'rgb(255,130,50)', 0.08);
    seg(1.8, 'rgb(255,150,60)', 0.16);
    seg(1.05, 'rgb(255,180,90)', 0.75);
    seg(0.6, 'rgb(255,225,170)', 0.95);
    seg(0.26, 'rgb(255,255,255)', 1);
    g.globalAlpha = 1;
    // glow where the metal pours out
    const mb = g.createRadialGradient(b.x0, b.y0, 0, b.x0, b.y0, W * 2);
    mb.addColorStop(0, 'rgba(255,245,225,.95)');
    mb.addColorStop(0.3, 'rgba(255,170,80,.5)');
    mb.addColorStop(1, 'rgba(255,110,40,0)');
    g.fillStyle = mb;
    circle(g, b.x0, b.y0, W * 2);
    g.fill();
    // heat shimmer: faint wavering threads
    g.lineWidth = 1;
    for (let k = 0; k < 4; k++) {
      const side = k % 2 ? 1 : -1, off = (1.2 + (k >> 1) * 0.5) * W;
      g.strokeStyle = `rgba(255,170,110,${0.2 - k * 0.03})`;
      ribbon(g, centre.map((p, i) => {
        const u = i / N, o = side * (off + Math.sin(u * 14 + t * 5 + k) * W * 0.18);
        return [p[0] + nx * o, p[1] + ny * o];
      }));
      g.stroke();
    }
    g.restore();
    // liquid-metal spatter riding and leaving the beam
    const r = ctx.rng(11);
    for (let i = 0; i < 26; i++) {
      const u = 0.04 + r() * 0.92, side = r() < 0.5 ? -1 : 1, o = side * W * (0.9 + r() * 2.4), s = 1.6 + r() * 3.4;
      const ci = centre[Math.round(u * N)];
      const bx = ci[0] + nx * o, by = ci[1] + ny * o;
      bead(g, bx, by, s, '#f0c9a4', ctx, [-ux * s * (3 + r() * 6) + nx * side * s * 1.5, -uy * s * (3 + r() * 6) + ny * side * s * 1.5]);
    }
    // bright flecks
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 20; i++) {
      const u = r(), o = (r() - 0.5) * W * 1.1;
      g.fillStyle = `rgba(255,255,255,${0.4 + r() * 0.5})`;
      circle(g, b.x0 + dx * u + nx * o, b.y0 + dy * u + ny * o, 0.8 + r() * 1.3);
      g.fill();
    }
    g.restore();
  },

  impact(g, i, ctx) {
    const k = i.age, fade = Math.pow(1 - k, 1.1);
    g.save();
    if (i.kind === 'beam') {
      const ang = i.angle, R = i.r;
      g.globalCompositeOperation = 'lighter';
      const pool = g.createRadialGradient(i.x, i.y, 0, i.x, i.y, R * 0.95);
      pool.addColorStop(0, 'rgba(255,255,255,1)');
      pool.addColorStop(0.18, 'rgba(255,225,160,.95)');
      pool.addColorStop(0.5, 'rgba(255,120,50,.45)');
      pool.addColorStop(1, 'rgba(255,90,30,0)');
      g.fillStyle = pool;
      circle(g, i.x, i.y, R * 0.95);
      g.fill();
      g.save();
      g.translate(i.x, i.y);
      g.rotate(ang);
      g.scale(0.5, 1);
      for (let n = 0; n < 3; n++) {
        g.lineWidth = 2.6 - n * 0.7;
        g.strokeStyle = `rgba(255,${230 - n * 40},${200 - n * 70},${0.9 - n * 0.22})`;
        circle(g, 0, 0, R * (0.3 + n * 0.17));
        g.stroke();
      }
      g.restore();
      g.globalCompositeOperation = 'source-over';
      const r = ctx.rng(21);
      for (let n = 0; n < 16; n++) {
        const a = ang + Math.PI + (n - 7.5) * 0.24 + (r() - 0.5) * 0.15, d = R * (0.45 + r() * 0.95), s = 1.6 + r() * 2.6;
        const bx = i.x + Math.cos(a) * d, by = i.y + Math.sin(a) * d + d * d * 0.0016;
        bead(g, bx, by, s, '#f3c9a0', ctx, [Math.cos(a) * s * 5, Math.sin(a) * s * 5]);
      }
      g.globalCompositeOperation = 'lighter';
      g.lineWidth = 1.3;
      g.strokeStyle = 'rgba(255,230,190,.9)';
      for (let n = 0; n < 10; n++) {
        const a = ang + Math.PI + (n - 4.5) * 0.35, l0 = R * 0.25, l1 = R * (0.6 + 0.3 * r());
        g.beginPath();
        g.moveTo(i.x + Math.cos(a) * l0, i.y + Math.sin(a) * l0);
        g.lineTo(i.x + Math.cos(a) * l1, i.y + Math.sin(a) * l1);
        g.stroke();
      }
      g.restore();
      return;
    }
    const big = i.kind === 'burst', col = i.color;
    g.globalCompositeOperation = 'lighter';
    const fl = g.createRadialGradient(i.x, i.y, 0, i.x, i.y, i.r * (0.5 + 0.5 * k));
    fl.addColorStop(0, `rgba(255,255,255,${0.95 * (1 - k) ** 1.5})`);
    fl.addColorStop(0.4, rgba(col, 0.5 * fade));
    fl.addColorStop(1, rgba(col, 0));
    g.fillStyle = fl;
    circle(g, i.x, i.y, i.r * (0.5 + 0.5 * k));
    g.fill();
    // splash crown: thin chrome ring, flattened toward the hit direction
    g.save();
    g.translate(i.x, i.y);
    g.rotate(i.angle ?? 0);
    g.scale(0.62, 1);
    for (let n = 0; n < (big ? 2 : 1); n++) {
      g.lineWidth = 2.6 - n;
      g.strokeStyle = chromeGrad(g, -i.r, -i.r, i.r, i.r, fade * 0.95);
      circle(g, 0, 0, i.r * (0.3 + k * (0.7 + n * 0.3)));
      g.stroke();
    }
    g.restore();
    // beading metal droplets with speed tails, scattering and arcing
    g.globalCompositeOperation = 'source-over';
    const nd = big ? 16 : 11, base = i.angle ?? 0;
    for (let n = 0; n < nd; n++) {
      const a = (n / nd) * TAU + hash(n, 7) * 0.4 + base, sp = 0.45 + 0.7 * hash(n, 3);
      const d = i.r * (0.28 + k * sp * 1.15), s = i.r * (0.04 + 0.07 * hash(n, 9)) * (1 - k * 0.35);
      const x = i.x + Math.cos(a) * d, y = i.y + Math.sin(a) * d + k * k * i.r * 0.25;
      g.save();
      g.globalAlpha *= Math.min(1, fade * 1.5);
      bead(g, x, y, Math.max(1.2, s), mix(col, '#e9eef5', 0.4), ctx, [Math.cos(a) * s * (3 + 5 * (1 - k)), Math.sin(a) * s * (3 + 5 * (1 - k))]);
      g.restore();
    }
    g.restore();
  },

  particle(g, p, ctx) {
    g.save();
    g.globalAlpha *= p.alpha;
    bead(g, p.x, p.y, Math.max(1.3, p.r * 1.25), mix(p.color, '#dfe8f2', 0.35), ctx);
    g.restore();
  },

  pop(g, p, ctx) {
    const k = p.age, fade = 1 - k, R = p.r * (1.05 + k * 1.2);
    g.save();
    g.globalAlpha *= fade;
    g.lineWidth = 1.8;
    g.strokeStyle = chromeGrad(g, p.x - R, p.y - R, p.x + R, p.y + R, 1);
    circle(g, p.x, p.y, R);
    g.stroke();
    for (let n = 0; n < 10; n++) {
      const a = (n / 10) * TAU + 0.3, d = R * (1 + k * 0.7);
      bead(g, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, 1.8 + (n % 3) * 0.9, '#cfd9e6', ctx, [Math.cos(a) * 6, Math.sin(a) * 6]);
    }
    g.restore();
  },

  hud(g, h, ctx) {
    const { w, h: H } = ctx, F = ctx.fonts.ui, T = 'rgba(230,236,243,';
    const plate = (x, y, ww, hh, r) => {
      g.beginPath();
      g.roundRect(x, y, ww, hh, r);
      g.fillStyle = 'rgba(10,13,17,.55)';
      g.fill();
      g.lineWidth = 1.2;
      g.strokeStyle = chromeGrad(g, x, y, x + ww, y + hh, 0.8);
      g.stroke();
    };
    const m = h.minimap;
    plate(24, 24, m.w, m.h, 12);
    g.strokeStyle = 'rgba(170,195,225,.1)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(24 + m.w / 2, 30);
    g.lineTo(24 + m.w / 2, 18 + m.h);
    g.moveTo(30, 24 + m.h / 2);
    g.lineTo(18 + m.w, 24 + m.h / 2);
    g.stroke();
    for (const d of m.dots) {
      const x = 40 + d.x * (m.w - 32), y = 40 + d.y * (m.h - 32);
      bead(g, x, y, d.team === 'player' ? 4.2 : 3.2, d.team === 'player' ? PLAYER : '#d9805c', ctx);
    }
    ctx.util.text(g, h.level, w - 260, 52, { font: F, size: 21, weight: 300, color: `${T}.95)`, spacing: 4 });
    const bar = (x, y, ww, frac, hh) => {
      g.fillStyle = 'rgba(190,210,235,.15)';
      g.beginPath();
      g.roundRect(x, y, ww, hh, hh / 2);
      g.fill();
      const gr = g.createLinearGradient(0, y, 0, y + hh);
      gr.addColorStop(0, '#f4f9ff');
      gr.addColorStop(0.45, '#8fb0d6');
      gr.addColorStop(0.55, '#2b3a4d');
      gr.addColorStop(1, '#9ab8da');
      g.fillStyle = gr;
      g.beginPath();
      g.roundRect(x, y, Math.max(hh, ww * frac), hh, hh / 2);
      g.fill();
      bead(g, x + Math.max(hh, ww * frac), y + hh / 2, hh * 0.95, '#a9c4e4', ctx);
    };
    bar(w - 188, 43, 160, h.xp, 3);
    ctx.util.text(g, 'XP', w - 24, 36, { font: F, size: 10, weight: 400, color: `${T}.5)`, spacing: 2, align: 'right' });
    plate(24, H - 82, w - 48, 58, 14);
    ctx.util.text(g, h.name.toUpperCase(), 46, H - 53, { font: F, size: 14, weight: 500, color: `${T}.95)`, spacing: 3 });
    ctx.util.text(g, h.left.toUpperCase(), w - 46, H - 53, { font: F, size: 12, weight: 400, color: `${T}.65)`, align: 'right', spacing: 2.4 });
    bar(46, H - 40, w - 92 - 6, h.hp, 4);
  },

  menuTitle(g, m, ctx) {
    const size = m.size + 8, y = m.cy + 22;
    g.save();
    g.font = `800 ${size}px ${ctx.fonts.display}`;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.letterSpacing = '3px';
    // reflection in the floor
    g.save();
    g.translate(0, y + 10);
    g.scale(1, -0.55);
    const rf = g.createLinearGradient(0, -size * 0.7, 0, 0);
    rf.addColorStop(0, 'rgba(160,185,215,0)');
    rf.addColorStop(1, 'rgba(160,185,215,.22)');
    g.fillStyle = rf;
    g.fillText(m.title, m.cx, 0);
    g.restore();
    g.lineJoin = 'round';
    g.lineWidth = 5;
    g.strokeStyle = 'rgba(0,0,0,.65)';
    g.strokeText(m.title, m.cx, y);
    const gr = g.createLinearGradient(0, y - size * 0.72, 0, y);
    gr.addColorStop(0, '#f6faff');
    gr.addColorStop(0.28, '#9fb9d6');
    gr.addColorStop(0.5, '#e4eefa');
    gr.addColorStop(0.53, '#1c2631');
    gr.addColorStop(0.72, '#46586c');
    gr.addColorStop(1, '#b9cfe8');
    g.fillStyle = gr;
    g.shadowColor = 'rgba(140,180,230,.4)';
    g.shadowBlur = 18;
    g.fillText(m.title, m.cx, y);
    g.shadowBlur = 0;
    g.lineWidth = 1;
    g.strokeStyle = 'rgba(255,255,255,.55)';
    g.strokeText(m.title, m.cx, y);
    g.restore();
  },

  menuButton(g, it, ctx) {
    const { cx, cy, w, h } = it, hov = !!it.hovered;
    g.save();
    if (hov) {
      g.shadowColor = 'rgba(150,195,245,.8)';
      g.shadowBlur = 20;
    } else {
      g.shadowColor = 'rgba(0,0,0,.6)';
      g.shadowBlur = 12;
      g.shadowOffsetY = 4;
    }
    g.beginPath();
    g.ellipse(cx, cy, w / 2, h / 2, 0, 0, TAU);
    const face = g.createLinearGradient(0, cy - h / 2, 0, cy + h / 2);
    if (it.primary) {
      face.addColorStop(0, '#9fc3ee');
      face.addColorStop(0.46, '#4f78a8');
      face.addColorStop(0.5, '#10202f');
      face.addColorStop(1, '#4d82bf');
    } else {
      face.addColorStop(0, '#2c3540');
      face.addColorStop(1, '#10151b');
    }
    g.fillStyle = face;
    g.fill();
    g.restore();
    g.save();
    g.lineWidth = it.primary ? 2.6 : 2;
    g.strokeStyle = chromeGrad(g, cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2, hov ? 1 : 0.9);
    g.beginPath();
    g.ellipse(cx, cy, w / 2, h / 2, 0, 0, TAU);
    g.stroke();
    g.lineWidth = 1;
    g.strokeStyle = 'rgba(255,255,255,.18)';
    g.beginPath();
    g.ellipse(cx, cy, w / 2 - 5, h / 2 - 5, 0, 0, TAU);
    g.stroke();
    g.lineCap = 'round';
    g.lineWidth = it.primary ? 3 : 2;
    g.strokeStyle = 'rgba(255,255,255,.75)';
    g.beginPath();
    g.ellipse(cx, cy, w / 2 - 8, h / 2 - 7, 0, Math.PI * 1.1, Math.PI * 1.38);
    g.stroke();
    g.restore();
    ctx.util.icon(g, it.icon, cx, cy, it.iconSize, it.primary ? '#ffffff' : '#dfe9f5', it.primary ? 2 : 1.5);
    if (hov) ctx.util.text(g, it.label.toUpperCase(), cx, cy + h / 2 + 22, { font: ctx.fonts.ui, size: 9, weight: 400, color: 'rgba(230,236,243,.85)', align: 'center', spacing: 2.6 });
  },
};
