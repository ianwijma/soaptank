// Draws one 2400x1600 board for one style. Layout, geometry and scene content live here and in scene.js;
// a style only supplies hooks (see README.md).
import * as util from './util.js';
import { defaults } from './defaults.js';
import { BOARD, PANELS, MENU, GAME, HIT, HEAVY, COLORS, freeBubbles } from './scene.js';

const { rng, TAU, text, wrap } = util;

export function mergeStyle(style) {
  return {
    ...defaults,
    ...style,
    palette: { ...defaults.palette, ...style.palette, team: { ...defaults.palette.team, ...style.palette?.team } },
    fonts: { ...defaults.fonts, ...style.fonts },
  };
}

export async function loadFonts(style) {
  for (const f of style.fonts?.faces ?? []) {
    const face = new FontFace(f.family, `url(${f.url})`, { weight: String(f.weight ?? 400) });
    document.fonts.add(await face.load());
  }
  await document.fonts.ready;
}

function makeCtx(S, panel, w, h, extra = {}) {
  return { w, h, px: 1, rot: 0, t: 3.7, panel, style: S, util, palette: S.palette, fonts: S.fonts, rng, ...extra };
}

/** Clip to a rounded panel, move the origin to its corner, draw, and frame it. */
function inPanel(g, r, fn, radius = 16) {
  g.save();
  g.translate(r.x, r.y);
  g.beginPath();
  g.roundRect(0, 0, r.w, r.h, radius);
  g.clip();
  fn();
  g.restore();
  g.save();
  g.translate(r.x, r.y);
  g.strokeStyle = 'rgba(255,255,255,.10)';
  g.lineWidth = 1;
  g.beginPath();
  g.roundRect(0.5, 0.5, r.w - 1, r.h - 1, radius);
  g.stroke();
  g.restore();
}

function drawTank(g, S, tank, o, ctx) {
  const meta = { name: tank.name, tier: tank.tier, team: o.team, extent: tank.extent };
  g.save();
  g.translate(o.x, o.y);
  g.rotate(o.angle ?? 0);
  g.scale(o.scale, o.scale);
  const c = { ...ctx, px: ctx.px * o.scale, rot: ctx.rot + (o.angle ?? 0) };
  S.tankUnder?.(g, meta, c);
  for (const b of tank.bubbles) S.bubble(g, { ...b, team: o.team, tier: tank.tier, kind: 'tank' }, c);
  S.tankOver?.(g, meta, c);
  g.restore();
}

function protoBubble(tank) {
  return tank.bubbles.reduce((a, b) => (b.r > a.r ? b : a));
}
/** A real bubble of a real tank, resized to radius r: used as the hit target. */
function targetBubble(proto, r, team, tier, kind = 'target') {
  const k = r / proto.r;
  return {
    ...proto,
    x: 0,
    y: 0,
    r,
    lineWidth: Math.max(1, proto.lineWidth * k),
    glints: proto.glints.map((q) => ({ ...q, x: (q.x - proto.x) * k, y: (q.y - proto.y) * k, rx: q.rx * k, ry: q.ry * k })),
    team,
    tier,
    kind,
  };
}

function drawDebris(g, S, list, proto, team, tier, ctx) {
  for (const d of list) {
    if (d.popped) continue;
    g.save();
    g.translate(d.x, d.y);
    S.bubble(g, { ...targetBubble(proto, d.r, team, tier, 'debris'), alpha: d.alpha, motion: d.m }, ctx);
    g.restore();
  }
}

function drawTarget(g, S, proto, t, team, tier, cx, cy, ctx) {
  g.save();
  g.translate(cx + (t.dx ?? 0), cy);
  g.scale(t.sx ?? 1, t.sy ?? 1);
  S.bubble(g, targetBubble(proto, t.r, team, tier), ctx);
  g.restore();
}

function drawProjectile(g, S, p, ctx) {
  g.save();
  if (p.alpha != null) g.globalAlpha = p.alpha;
  S.projectile(g, p, ctx);
  g.restore();
}

export async function renderBoard(canvas, style, tanks) {
  const S = mergeStyle(style);
  await loadFonts(S);
  canvas.width = BOARD.w;
  canvas.height = BOARD.h;
  const g = canvas.getContext('2d');
  g.fillStyle = '#090b10';
  g.fillRect(0, 0, BOARD.w, BOARD.h);
  const cap = (x, y, s) => text(g, s, x, y, { font: 'Lato, sans-serif', size: 14, weight: 500, color: '#8793a6', spacing: 1.2 });
  const protoEnemy = protoBubble(tanks.enemy2);

  // 1 Menu ------------------------------------------------------------------------------------------
  const M = PANELS.menu;
  cap(M.x, M.y - 12, M.label.toUpperCase());
  inPanel(g, M, () => {
    S.background(g, { kind: 'menu' }, makeCtx(S, 'menu', M.w, M.h));
    const k = Math.min(M.w / MENU.stage.w, M.h / MENU.stage.h);
    g.save();
    g.translate((M.w - MENU.stage.w * k) / 2, (M.h - MENU.stage.h * k) / 2);
    g.scale(k, k);
    const c = makeCtx(S, 'menu', MENU.stage.w, MENU.stage.h, { px: k });
    for (const b of freeBubbles(11, 16, c.w, c.h, 2, 7)) S.bubble(g, { ...b, base: S.palette.accent, rim: '#ffffff', lineWidth: 0.6, glints: [], kind: 'free', team: 'none', tier: 0 }, c);
    S.menuTitle(g, { title: MENU.title.text, cx: MENU.title.cx, cy: MENU.title.cy, size: MENU.title.size }, c);
    for (const it of MENU.items) S.menuButton(g, it, c);
    g.restore();
  });

  // 2 Gameplay --------------------------------------------------------------------------------------
  const G = PANELS.game;
  cap(G.x, G.y - 12, G.label.toUpperCase());
  inPanel(g, G, () => {
    const c = makeCtx(S, 'game', G.w, G.h);
    S.background(g, { kind: 'game' }, c);
    S.arena(g, GAME.arena, c);
    const avoid = GAME.tanks.map((t) => ({ x: t.x, y: t.y, r: tanks[t.slot].extent * t.scale }));
    for (const b of freeBubbles(5, 34, G.w, G.h, 2, 9, avoid))
      S.bubble(g, { ...b, base: S.palette.accent, rim: '#ffffff', lineWidth: 0.8, glints: [], kind: 'free', team: 'none', tier: 0 }, c);
    for (const p of GAME.pickups) S.pickup(g, p, c);
    for (const t of GAME.tanks) drawTank(g, S, tanks[t.slot], t, c);
    for (const s of GAME.shots) {
      const dir = s.angle;
      const trail = Array.from({ length: 6 }, (_, i) => ({ x: s.x - Math.cos(dir) * (i + 1) * 9, y: s.y - Math.sin(dir) * (i + 1) * 9, r: s.r * (1 - (i + 1) / 8), a: 1 - (i + 1) / 7 })).reverse();
      drawProjectile(g, S, { x: s.x, y: s.y, r: s.r, angle: dir, kind: s.kind, color: s.kind === 'enemy' ? COLORS.enemyShot : COLORS.playerShot, trail }, c);
    }
    // a hit on the small enemy: flash, blown-off bubbles, droplets
    const h = GAME.hit;
    const debris = [[-2.3, 30, 8], [-1.6, 38, 6], [-2.9, 44, 5], [-0.9, 26, 5]].map(([a, d, r]) => ({ x: h.x + Math.cos(a) * d, y: h.y + Math.sin(a) * d, r, alpha: 0.9 }));
    drawDebris(g, S, debris, protoEnemy, 'enemy', 2, c);
    S.impact(g, { x: h.x, y: h.y, r: 54, age: 0.22, angle: h.angle, kind: 'hit', color: COLORS.playerShot }, c);
    const r1 = rng(21);
    for (let i = 0; i < 10; i++) {
      const a = -2.2 + (r1() - 0.5) * 3, d = 12 + r1() * 48;
      S.particle(g, { x: h.x + Math.cos(a) * d, y: h.y + Math.sin(a) * d, r: 1 + r1() * 1.8, age: 0.4, alpha: 0.5 + r1() * 0.5, kind: 'droplet', color: '#ffffff' }, c);
    }
    const mini = { w: 232, h: 150, dots: GAME.tanks.map((t) => ({ x: t.x / G.w, y: t.y / G.h, team: t.team })) };
    S.hud(g, { ...GAME.hud, minimap: mini }, c);
  });

  // 3 Hit strip -------------------------------------------------------------------------------------
  const H = PANELS.hit;
  cap(H.x, H.y - 12, H.label.toUpperCase());
  (S.hitFx ? HIT.framesV2() : HIT.frames()).forEach((f, i) => {
    const r = { x: H.x + i * (HIT.box.w + HIT.box.gap), y: H.y, w: HIT.box.w, h: H.h };
    inPanel(g, r, () => {
      const c = makeCtx(S, 'hit', r.w, r.h);
      S.background(g, { kind: 'hit' }, c);
      g.save();
      g.translate(0, (r.h - HIT.box.h) / 2 - 8);
      drawDebris(g, S, f.debris, protoEnemy, 'enemy', 3, c);
      drawTarget(g, S, protoEnemy, f.target, 'enemy', 3, HIT.target.x, HIT.target.y, c);
      if (f.projectile) drawProjectile(g, S, { ...f.projectile, kind: 'player', color: COLORS.playerShot, trail: [1, 2, 3, 4].map((n) => ({ x: f.projectile.x - n * 10, y: f.projectile.y, r: 9 * (1 - n / 5.5), a: 1 - n / 5 })).reverse() }, c);
      for (const p of f.pops ?? []) S.pop(g, { ...p, color: '#ffffff' }, c);
      if (f.impact) S.impact(g, { ...f.impact, kind: 'hit', color: COLORS.playerShot }, c);
      for (const d of f.drops) S.particle(g, { ...d, kind: 'droplet', color: '#ffffff' }, c);
      g.restore();
      text(g, `${i + 1}  ${HIT.labels[i]}`, r.w / 2, r.h - 18, { font: S.fonts.ui, size: 14, color: S.palette.text, alpha: 0.6, align: 'center', spacing: 1.4 });
    });
  });

  // 4 Heavy weapons ---------------------------------------------------------------------------------
  const W = PANELS.heavy;
  cap(W.x, W.y - 12, W.label.toUpperCase());
  const ra = { x: W.x + HEAVY.a.x, y: W.y, w: HEAVY.a.w, h: W.h };
  inPanel(g, ra, () => {
    const c = makeCtx(S, 'heavy', ra.w, ra.h);
    S.background(g, { kind: 'heavy' }, c);
    const T = HEAVY.target, B = HEAVY.burst;
    drawTarget(g, S, protoEnemy, { r: T.r - 4, sx: 0.94, sy: 1.04, dx: 3 }, 'enemy', 5, T.x, T.y, c);
    const rr = rng(8);
    const deb = Array.from({ length: 6 }, (_, i) => {
      const a = Math.PI + (i - 2.5) * 0.55, d = 70 + rr() * 60;
      return { x: B.x + Math.cos(a) * d, y: B.y + Math.sin(a) * d, r: 5 + rr() * 9, alpha: 0.9 - i * 0.05 };
    });
    drawDebris(g, S, deb, protoEnemy, 'enemy', 5, c);
    S.impact(g, { ...B, angle: 0, kind: 'burst', color: COLORS.playerShot }, c);
    for (let i = 0; i < 26; i++) {
      const a = Math.PI + (rr() - 0.5) * 4, d = 20 + rr() * 150;
      S.particle(g, { x: B.x + Math.cos(a) * d, y: B.y + Math.sin(a) * d, r: 1 + rr() * 2.4, age: 0.3 + rr() * 0.5, alpha: 0.4 + rr() * 0.6, kind: 'droplet', color: '#ffffff' }, c);
    }
    const s = HEAVY.shot;
    drawProjectile(g, S, { x: s.x, y: s.y, r: s.r, angle: s.angle, kind: 'big', color: COLORS.playerShot, trail: HEAVY.trail() }, c);
    text(g, 'big-bubble shot', ra.w / 2, ra.h - 18, { font: S.fonts.ui, size: 14, color: S.palette.text, alpha: 0.6, align: 'center', spacing: 1.4 });
  });
  const rb = { x: W.x + HEAVY.b.x, y: W.y, w: HEAVY.b.w, h: W.h };
  inPanel(g, rb, () => {
    const c = makeCtx(S, 'heavy', rb.w, rb.h);
    S.background(g, { kind: 'heavy' }, c);
    const a = HEAVY.beamSrc, d = HEAVY.beamDst, ang = Math.atan2(d.y - a.y, d.x - a.x);
    const small = tanks.small;
    const sc = 2.3;
    const mz = small.extent * sc * 0.92;
    drawTank(g, S, small, { x: a.x - Math.cos(ang) * mz, y: a.y - Math.sin(ang) * mz, scale: sc, angle: ang, team: 'player' }, c);
    const T = HEAVY.beamTarget;
    drawTarget(g, S, protoEnemy, { r: T.r, sx: 0.96, sy: 1.02, dx: 2 }, 'enemy', 4, T.x, T.y, c);
    S.beam(g, { x0: a.x, y0: a.y, x1: d.x, y1: d.y, width: 26, color: COLORS.beam, t: c.t }, c);
    S.impact(g, { x: d.x, y: d.y, r: 64, age: 0.45, angle: ang, kind: 'beam', color: COLORS.beam }, c);
    const rr = rng(33);
    for (let i = 0; i < 22; i++) {
      const aa = Math.PI + ang + (rr() - 0.5) * 2.6, dd = 8 + rr() * 80;
      S.particle(g, { x: d.x + Math.cos(aa) * dd, y: d.y + Math.sin(aa) * dd, r: 1 + rr() * 2.2, age: 0.3 + rr() * 0.5, alpha: 0.4 + rr() * 0.6, kind: 'droplet', color: '#ffffff' }, c);
    }
    text(g, 'beam weapon', rb.w / 2, rb.h - 18, { font: S.fonts.ui, size: 14, color: S.palette.text, alpha: 0.6, align: 'center', spacing: 1.4 });
  });

  // 5 Close-ups + info ------------------------------------------------------------------------------
  cap(PANELS.close[0].x, PANELS.close[0].y - 12, PANELS.closeLabel.toUpperCase());
  for (const r of PANELS.close) {
    const tank = tanks[r.slot];
    inPanel(g, r, () => {
      const c = makeCtx(S, 'closeup', r.w, r.h);
      S.background(g, { kind: 'closeup' }, c);
      const scale = Math.min(4.6, 150 / tank.extent);
      drawTank(g, S, tank, { x: r.w / 2, y: r.h / 2 - 12, scale, angle: 0, team: 'player' }, c);
      text(g, tank.name, 24, r.h - 40, { font: S.fonts.ui, size: 19, weight: 500, color: S.palette.text });
      text(g, `tier ${tank.tier}  /  ${tank.bubbles.length} bubbles`, 24, r.h - 18, { font: S.fonts.ui, size: 13, color: S.palette.text, alpha: 0.55, spacing: 1 });
    });
  }
  const I = PANELS.info;
  inPanel(g, I, () => {
    const c = makeCtx(S, 'info', I.w, I.h);
    S.background(g, { kind: 'closeup' }, c);
    if (S.infoCard) return S.infoCard(g, { name: S.name, id: S.id, blurb: S.blurb }, c);
    text(g, `STYLE ${S.id.slice(0, 2)}`, 32, 50, { font: S.fonts.ui, size: 13, weight: 500, color: S.palette.accent, spacing: 3 });
    const nameFont = `${S.fonts.displayWeight ?? 400} 52px ${S.fonts.display}`;
    const lines = wrap(g, S.name, I.w - 64, nameFont);
    lines.forEach((l, i) => text(g, l, 32, 108 + i * 58, { font: S.fonts.display, size: 52, weight: S.fonts.displayWeight ?? 400, color: S.palette.text }));
    const by = 108 + lines.length * 58 - 14;
    wrap(g, S.blurb ?? '', I.w - 64, `15px ${S.fonts.ui}`).forEach((l, i) => text(g, l, 32, by + 24 + i * 22, { font: S.fonts.ui, size: 15, color: S.palette.text, alpha: 0.7 }));
    const sw = S.palette.swatches, n = sw.length, gap = 10, cw = (I.w - 64 - gap * (n - 1)) / n;
    sw.forEach((s, i) => {
      const x = 32 + i * (cw + gap);
      g.fillStyle = s.color;
      g.beginPath();
      g.roundRect(x, I.h - 118, cw, 54, 10);
      g.fill();
      g.strokeStyle = 'rgba(255,255,255,.18)';
      g.stroke();
      text(g, s.name, x + cw / 2, I.h - 46, { font: S.fonts.ui, size: 11, color: S.palette.text, alpha: 0.65, align: 'center', spacing: 0.6 });
    });
    text(g, 'Aa  Hellbug 36', 32, I.h - 20, { font: S.fonts.display, size: 17, color: S.palette.text, alpha: 0.7, spacing: 1 });
  });
}
