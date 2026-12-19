/* main.js: the phone speed test. Scenes (sim), the two ways of drawing, the measuring run, the screens.
   Rendering only: nothing here is a game rule. Units are per frame (sim steps at 50 per second, never scaled by time).
   No network requests: images come from assets.js as data URIs, results stay on this page. */
"use strict";
(function () {
const G = SoapGL;
const { W, H, MAXB, TAU, mulberry32, clamp, wrapA, turnToward, LAYOUT, mkRS, zeroRS, kick, stepRS, gunTilt } = G;
const $ = id => document.getElementById(id);

/* ---------------------------------------------------------------- stage + arena, in game px at the game's scale
   The field is the game's: radius 423.75 (FIELD_RADIUS), centred on the 550x450 stage. The screen shows the game's
   550x450 at the game's size and, on a phone held upright, more water above and below (no black bars).
   Tanks stay in the 550x450 box that every screen shows, so every phone draws the same scene. */
const CX = W / 2, CY = H / 2, AR = 423.75;
const PLAY_RX = 230, PLAY_RY = 180;          // where tanks wander: inside the always-visible 550x450 box
const GIANT = { cx: CX, cy: CY, R: AR, seed: 3, m: [0.004, 0, 0.003, 0.002], bump: [0, 0, 40], rip: [null, null, null, null], rup: [0, -1, 0] };
const NTANK = 400;                            // pool: the load ramp goes up to 400 tanks (4000 bubbles)

/* ---------------------------------------------------------------- SIM (per-frame units, seeded) */
const EV_HIT = 1, EV_FIRE = 2, EV_POP = 3, EV_POPEND = 4, EV_GUNLOST = 5, EV_BURST = 6, EV_MERGE = 7;
const EVN = 1024, EV = []; for (let i = 0; i < EVN; i++) EV.push({ t: 0, a: 0, b: 0, c: 0, d: 0, x: 0, y: 0 });
let evW = 0, evR = 0;
function emit(t, a, b, c, d, x, y) { const e = EV[evW & (EVN - 1)]; e.t = t; e.a = a; e.b = b; e.c = c; e.d = d; e.x = x; e.y = y; evW++; }
let srand = mulberry32(7), frand = mulberry32(107);

function mkBubble() { return { lx: 0, ly: 0, lr: 0, x: 0, y: 0, R: 0, state: 0, popAt: -1, popFrame: -1, popAngle: 0, hitFrame: -999, thr: 0, _k: 0 }; }
function mkTank(i) { const b = []; for (let k = 0; k < MAXB; k++) b.push(mkBubble());
  return { id: i, ai: 0, scale: 1, x: 0, y: 0, vx: 0, vy: 0, ax: 0, ay: 0, heading: 0, angVel: 0, angAcc: 0, hp: 100, maxHp: 100, nb: 0, bubbles: b,
    tx: 0, ty: 0, maxSpeed: 2.2, accel: 0.12, turn: 0.06, fireCd: 0, fireEvery: 40, gunLost: false, host: 0, nSched: 0, lastHx: 0, lastHy: 0,
    dead: false, deadFrame: 0, wanderT: 0, victim: -1, radius: 60, fireReq: false, kind: 'player' }; }
const TANKPOOL = []; for (let i = 0; i < NTANK; i++) TANKPOOL.push(mkTank(i));
const BULLETS = []; for (let i = 0; i < 160; i++) BULLETS.push({ on: false, x: 0, y: 0, vx: 0, vy: 0, r: 4, owner: -1, state: 0, age: 0, ht: 0, hb: 0, nx: 1, ny: 0, fate: 0, ign: -1, ignUntil: 0 });

const S = { frame: 0, scene: 'duel', tanks: [], px: CX - 90, py: CY, auto: true, enemyFires: true, route: 'sprite' };
const SCENES = {
  duel: { label: '1 vs 1', bubbles: '13 bubbles' },
  fight: { label: 'Busy fight', bubbles: '80 bubbles' },
  stress: { label: 'Stress', bubbles: '400 bubbles' },
  journey: { label: 'Pinch-off journey', bubbles: 'one tank' },
  ramp: { label: 'Load ramp', bubbles: 'more and more bubbles until under 55 fps' }
};

function placeBubbles(t) {
  const c = Math.cos(t.heading), s = Math.sin(t.heading), sc = t.scale;
  for (let i = 0; i < t.nb; i++) { const b = t.bubbles[i]; b.x = t.x + (b.lx * c - b.ly * s) * sc; b.y = t.y + (b.lx * s + b.ly * c) * sc; b.R = b.lr * sc; }
}
function resetTank(t, kind, x, y, heading, scale, hp, ai) {
  const L = LAYOUT[kind]; t.kind = kind; t.scale = scale; t.x = x; t.y = y; t.vx = t.vy = t.ax = t.ay = 0; t.heading = heading; t.angVel = t.angAcc = 0;
  t.hp = t.maxHp = hp; t.nb = L.length; t.ai = ai; t.tx = x; t.ty = y; t.gunLost = false; t.host = 0; t.nSched = 0; t.dead = false; t.fireCd = 20 + Math.floor(srand() * 30); t.fireReq = false; t.victim = -1; t.wanderT = 0;
  let rad = 0;
  for (let i = 0; i < t.nb; i++) { const b = t.bubbles[i]; b.lx = L[i].x; b.ly = L[i].y; b.lr = L[i].r; b.state = 0; b.popAt = -1; b.popFrame = -1; b.hitFrame = -999; b.thr = 0;
    rad = Math.max(rad, Math.hypot(b.lx, b.ly) + b.lr); }
  t.radius = rad * scale; t.lastHx = x; t.lastHy = y;
  if (ai === 0) { t.maxSpeed = 2.2; t.accel = 0.12; t.turn = 0.06; }
  else if (ai === 1) { t.maxSpeed = 0.8; t.accel = 0.04; t.turn = 0.03; t.fireEvery = 70; }
  else { t.maxSpeed = 1.2; t.accel = 0.06; t.turn = 0.05; t.fireEvery = 40; }
  placeBubbles(t); rerank(t, x, y);
}
function aliveCount(t) { let n = 0; for (let i = 0; i < t.nb; i++) if (t.bubbles[i].state < 2) n++; return n; }
const _L = [];
function rerank(t, qx, qy) {
  _L.length = 0;
  for (let i = 0; i < t.nb; i++) { const b = t.bubbles[i]; if (b.state === 0 && b.popAt < 0) { b._k = Math.hypot(b.x - qx, b.y - qy) - b.R * 0.3 + (i === t.host ? 40 * t.scale : 0); _L.push(b); } }
  _L.sort((a, b) => a._k - b._k);
  if (_L.length > 1 && _L[_L.length - 1] === t.bubbles[t.host]) { const k = _L.length - 1; const tmp = _L[k]; _L[k] = _L[k - 1]; _L[k - 1] = tmp; }
  const N = t.nb;
  for (let j = 0; j < _L.length; j++) _L[j].thr = t.maxHp * (1 - (t.nSched + j + 1) / (N + 1));
}
function schedulePop(t, bi, at, angle) { const b = t.bubbles[bi]; if (b.state !== 0 || b.popAt >= 0) return; b.popAt = at; b.popAngle = angle; t.nSched++; }
function popNow(t, bi) {
  const b = t.bubbles[bi]; if (b.state !== 0) return;
  b.popFrame = S.frame; emit(EV_POP, t.id, bi, b.popAngle, 0, b.x, b.y);
  if (bi === t.host && !t.gunLost) { t.gunLost = true; emit(EV_GUNLOST, t.id, bi, t.heading, 0, b.x, b.y); }
  b.state = 1;
}
function checkDead(t) { if (!t.dead && aliveCount(t) === 0) { t.dead = true; t.deadFrame = S.frame; t.hp = 0; } }
function checkHealth(t) {
  if (t.hp <= 0) {
    for (let i = 0; i < t.nb; i++) { const b = t.bubbles[i]; if (b.state !== 0 || b.popAt >= 0) continue;
      const d = Math.hypot(b.x - t.lastHx, b.y - t.lastHy);
      schedulePop(t, i, S.frame + 2 + Math.floor(d / 3), Math.atan2(t.lastHy - b.y, t.lastHx - b.x)); }
    return;
  }
  rerank(t, t.lastHx, t.lastHy);
  let cnt = 0;
  for (let j = 0; j < _L.length; j++) { const b = _L[j]; if (t.hp <= b.thr) {
    schedulePop(t, t.bubbles.indexOf(b), S.frame + 6 + 5 * cnt, Math.atan2(t.lastHy - b.y, t.lastHx - b.x)); cnt++; } else break; }
}
function registerHit(t, bi, ang, kind, dmg, x, y) {
  const b = t.bubbles[bi]; b.hitFrame = S.frame; emit(EV_HIT, t.id, bi, ang, kind, x, y);
  if (dmg > 0) { t.hp = Math.max(0, t.hp - dmg); t.lastHx = x; t.lastHy = y; checkHealth(t); }
}
function spawnBullet(x, y, vx, vy, r, owner) {
  for (let i = 0; i < BULLETS.length; i++) { const b = BULLETS[i]; if (b.on) continue;
    b.on = true; b.x = x; b.y = y; b.vx = vx; b.vy = vy; b.r = r; b.owner = owner; b.state = 0; b.age = 0; b.ign = -1; b.ignUntil = 0; return b; }
  return null;
}
function fireTank(t) {
  if (t.gunLost || t.dead) return false;
  const h = t.bubbles[t.host]; if (h.state !== 0) return false;
  const dx = Math.cos(t.heading), dy = Math.sin(t.heading), m = h.R * 0.5 + 21 * t.scale;
  const b = spawnBullet(h.x + dx * m, h.y + dy * m, dx * 5 + t.vx * 0.3, dy * 5 + t.vy * 0.3, 4 * Math.max(0.6, t.scale), t.id);
  t.vx -= dx * 0.3; t.vy -= dy * 0.3; t.ax -= dx * 0.3; t.ay -= dy * 0.3;
  emit(EV_FIRE, t.id, t.host, t.heading, 0, h.x + dx * m, h.y + dy * m);
  return !!b;
}
// a random point in the play box (an ellipse), shrunk by `margin` px
function pickTarget(t, margin) { const a = srand() * TAU, d = Math.sqrt(srand()); t.tx = CX + Math.cos(a) * d * (PLAY_RX - margin); t.ty = CY + Math.sin(a) * d * (PLAY_RY - margin); }

function updateTank(t) {
  if (t.dead || aliveCount(t) === 0) { t.ax = t.ay = 0; t.vx *= 0.95; t.vy *= 0.95; t.x += t.vx; t.y += t.vy; placeBubbles(t); return; }
  const other = S.tanks; let aimA = NaN;
  if (t.ai === 0) {
    if (S.auto) { const f = S.frame; S.px = CX + 100 * Math.cos(f * 0.011), S.py = CY + 70 * Math.sin(f * 0.017); }
    t.tx = S.px; t.ty = S.py;
    const e = other[1]; if (S.auto && e && !e.dead) aimA = Math.atan2(e.y - t.y, e.x - t.x);
    if (S.auto && t.fireCd <= 0) t.fireReq = true;
  } else if (t.ai === 1) {
    if (--t.wanderT <= 0) { t.wanderT = 150; pickTarget(t, 60); }
    const p = other[0]; if (p && !p.dead) aimA = Math.atan2(p.y - t.y, p.x - t.x);
  } else {
    if (--t.wanderT <= 0) { t.wanderT = 90 + Math.floor(srand() * 110); pickTarget(t, 25); }
    if (t.victim < 0 || other[t.victim].dead || t.wanderT % 30 === 0) { let bd = 1e9, bi = -1; for (let j = 0; j < other.length; j++) { if (j === t.id || other[j].dead) continue;
      const d = Math.hypot(other[j].x - t.x, other[j].y - t.y); if (d < bd) { bd = d; bi = j; } } t.victim = bi; }
    if (t.victim >= 0) aimA = Math.atan2(other[t.victim].y - t.y, other[t.victim].x - t.x);
  }
  const dx = t.tx - t.x, dy = t.ty - t.y, d = Math.hypot(dx, dy);
  const sp = Math.min(t.maxSpeed, d * 0.05);
  const dvx = d > 0.5 ? dx / d * sp : 0, dvy = d > 0.5 ? dy / d * sp : 0;
  let ex = dvx - t.vx, ey = dvy - t.vy; const el = Math.hypot(ex, ey);
  if (el > t.accel) { ex *= t.accel / el; ey *= t.accel / el; }
  t.ax = ex; t.ay = ey; t.vx += ex; t.vy += ey; t.x += t.vx; t.y += t.vy;
  // stay inside the arena edge
  const ox = t.x - CX, oy = t.y - CY, od = Math.hypot(ox, oy), lim = AR - t.radius * 0.7;
  if (od > lim) { const nx = ox / od, ny = oy / od; t.x = CX + nx * lim; t.y = CY + ny * lim; const vn = t.vx * nx + t.vy * ny; if (vn > 0) { t.vx -= nx * vn; t.vy -= ny * vn; } }
  let ta = t.heading;
  if (!isNaN(aimA)) ta = aimA; else if (Math.hypot(t.vx, t.vy) > 0.15) ta = Math.atan2(t.vy, t.vx);
  const nh = turnToward(t.heading, ta, t.turn); const av = wrapA(nh - t.heading);
  t.angAcc = av - t.angVel; t.angVel = av; t.heading = wrapA(nh);
  placeBubbles(t);
  if (t.fireCd > 0) t.fireCd--;
  if (t.fireReq) { if (t.fireCd <= 0 || t.ai === 0) { fireTank(t); t.fireCd = 30; } t.fireReq = false; }
  else if (t.ai === 1 && S.enemyFires && t.fireCd <= 0) { fireTank(t); t.fireCd = t.fireEvery; }
  else if (t.ai === 2 && t.fireCd <= 0) { fireTank(t); t.fireCd = t.fireEvery; }
}
function bulletsStep() {
  for (let i = 0; i < BULLETS.length; i++) {
    const b = BULLETS[i]; if (!b.on) continue; b.age++;
    if (b.state === 0) {
      b.x += b.vx; b.y += b.vy;
      if (Math.hypot(b.x - CX, b.y - CY) > AR + 10) { b.on = false; continue; }
      const sp = Math.hypot(b.vx, b.vy); let hit = false;
      for (let ti = 0; ti < S.tanks.length && !hit; ti++) {
        const t = S.tanks[ti]; if (ti === b.owner || t.dead) continue;
        const rr = t.radius + b.r + 4; if ((b.x - t.x) * (b.x - t.x) + (b.y - t.y) * (b.y - t.y) > rr * rr) continue;
        for (let bi = 0; bi < t.nb; bi++) {
          const bb = t.bubbles[bi]; if (bb.state !== 0) continue;
          if (b.ign === ti * 32 + bi && S.frame < b.ignUntil) continue;
          const dx = b.x - bb.x, dy = b.y - bb.y, R = bb.R + b.r;
          if (dx * dx + dy * dy < R * R) {
            const dist = Math.hypot(dx, dy) || 1e-3, nx = dx / dist, ny = dy / dist;
            const cosA = clamp(-(b.vx * nx + b.vy * ny) / sp, -1, 1), alpha = Math.acos(cosA) * 180 / Math.PI;
            const ang = Math.atan2(ny, nx); const coin = srand(); hit = true;
            if (alpha < 50) { b.state = 1; b.age = 0; b.ht = ti; b.hb = bi; b.nx = nx; b.ny = ny; b.fate = coin < 0.5 ? 0 : 1; registerHit(t, bi, ang, 0, 8, b.x, b.y); }
            else { b.state = 2; b.age = 0; b.ht = ti; b.hb = bi; b.nx = nx; b.ny = ny;
              const sg = (b.vx * -ny + b.vy * nx) >= 0 ? 1 : -1, s2 = sp * 0.7; b.vx = -ny * sg * s2; b.vy = nx * sg * s2; registerHit(t, bi, ang, 1, 2, b.x, b.y); }
            break;
          }
        }
      }
    } else {
      const t = S.tanks[b.ht], bb = t.bubbles[b.hb];
      if (bb.state !== 0 || t.dead) { emit(EV_BURST, b.ht, b.hb, Math.atan2(b.ny, b.nx), 0, b.x, b.y); b.on = false; continue; }
      if (b.state === 1) {
        const dent = 0.25 * Math.sin(Math.PI * Math.min(b.age, 6) / 6);
        b.x = bb.x + b.nx * (bb.R * (1 - dent * 0.9) + b.r * 0.55); b.y = bb.y + b.ny * (bb.R * (1 - dent * 0.9) + b.r * 0.55);
        if (b.age >= 6) { if (b.fate === 0) { emit(EV_BURST, b.ht, b.hb, Math.atan2(b.ny, b.nx), 0, b.x, b.y); b.on = false; }
          else { b.state = 3; b.age = 0; emit(EV_MERGE, b.ht, b.hb, Math.atan2(b.ny, b.nx), 0, b.x, b.y); } }
      } else if (b.state === 3) { b.x = bb.x + b.nx * (bb.R * 0.98); b.y = bb.y + b.ny * (bb.R * 0.98); if (b.age >= 8) b.on = false; }
      else if (b.state === 2) {
        const sp = Math.hypot(b.vx, b.vy); b.x += b.vx; b.y += b.vy;
        let dx = b.x - bb.x, dy = b.y - bb.y; const dist = Math.hypot(dx, dy) || 1e-3; dx /= dist; dy /= dist;
        const td = bb.R + b.r * 0.5; b.x = bb.x + dx * td; b.y = bb.y + dy * td; b.nx = dx; b.ny = dy;
        const sg = (b.vx * -dy + b.vy * dx) >= 0 ? 1 : -1; b.vx = -dy * sg * sp; b.vy = dx * sg * sp;
        if (b.age >= 10) { b.vx = (-dy * sg * 0.9 + dx * 0.35) * sp; b.vy = (dx * sg * 0.9 + dy * 0.35) * sp; b.state = 0; b.age = 0; b.ign = b.ht * 32 + b.hb; b.ignUntil = S.frame + 25; }
      }
    }
  }
}
function respawnPos() {
  const a = srand() * TAU, d = Math.sqrt(srand());
  return [CX + Math.cos(a) * d * (PLAY_RX - 30), CY + Math.sin(a) * d * (PLAY_RY - 30)];
}
function simStep() {
  S.frame++;
  const T = S.tanks;
  for (let i = 0; i < T.length; i++) updateTank(T[i]);
  bulletsStep();
  for (let i = 0; i < T.length; i++) {
    const t = T[i];
    for (let k = 0; k < t.nb; k++) { const b = t.bubbles[k];
      if (b.state === 0 && b.popAt >= 0 && S.frame >= b.popAt) popNow(t, k);
      else if (b.state === 1 && S.frame - b.popFrame >= 12) { b.state = 2; emit(EV_POPEND, t.id, k, b.R, 0, b.x, b.y); checkDead(t); } }
    if (t.dead && S.frame - t.deadFrame > 120) {
      if (S.scene === 'duel') resetTank(t, t.kind, t.ai === 0 ? CX - 90 : CX + 90, CY, t.ai === 0 ? 0 : Math.PI, 1, t.ai === 0 ? 100 : 60, t.ai);
      else { const p = respawnPos(); resetTank(t, 'stress', p[0], p[1], srand() * TAU, t.scale, 100, 2); }
    }
  }
}
// nTanks: only for 'ramp' (stress tanks, 10 bubbles each)
function buildScene(scene, nTanks) {
  S.scene = scene; srand = mulberry32(7); frand = mulberry32(107); S.frame = 0;
  for (let i = 0; i < BULLETS.length; i++) BULLETS[i].on = false;
  evR = evW;
  if (scene === 'duel' || scene === 'free') {
    S.tanks = TANKPOOL.slice(0, 2); S.tanks[0].id = 0; S.tanks[1].id = 1;
    resetTank(S.tanks[0], 'player', CX - 90, CY, 0, 1, 100, 0);
    resetTank(S.tanks[1], 'enemy', CX + 90, CY, Math.PI, 1, 60, 1);
    S.px = CX - 90; S.py = CY; S.auto = scene === 'duel'; S.enemyFires = scene === 'duel';
  } else {
    const n = scene === 'fight' ? 8 : scene === 'ramp' ? Math.min(NTANK, nTanks || 40) : 40, sc = scene === 'fight' ? 0.6 : 0.45;
    S.tanks = TANKPOOL.slice(0, n); S.auto = false; S.enemyFires = true;
    for (let i = 0; i < n; i++) { const t = S.tanks[i]; t.id = i; const p = respawnPos(); resetTank(t, 'stress', p[0], p[1], srand() * TAU, sc, 100, 2); }
  }
  resetRender();
}

/* ---------------------------------------------------------------- RENDER-ONLY behaviour (live film: wobble, ripples, tiny bubbles) */
const RT = []; for (let i = 0; i < NTANK; i++) { const b = []; for (let k = 0; k < MAXB; k++) b.push(mkRS(i * 16 + k + 1));
  RT.push({ b, grec: 0, grecv: 0, gun: { on: false, x: 0, y: 0, vx: 0, vy: 0, ang: 0, spin: 0, age: 0, R: 0, sc: 1 } }); }
const PT = G.makeParticles(700, 450);
// team colour of the film: the player tank (id 0) is blue, every other tank is an enemy (pink)
const tintOf = t => t.id === 0 ? 0 : 1;
function resetRender() { for (let i = 0; i < NTANK; i++) { const rt = RT[i]; rt.grec = rt.grecv = 0; rt.gun.on = false; for (let k = 0; k < MAXB; k++) zeroRS(rt.b[k]); } PT.clear(); }

function handleEvents(film) {
  if (evW - evR > EVN) evR = evW - EVN;
  while (evR < evW) {
    const e = EV[evR & (EVN - 1)]; evR++;
    const t = S.tanks[e.a], rt = RT[e.a]; if (!t) continue;
    switch (e.t) {
      case EV_HIT: { if (!film) break;
        const rs = rt.b[e.b], bb = t.bubbles[e.b], head = e.d === 0, k = head ? 1 : 0.25;
        const sc = Math.min(1.6, Math.sqrt(22.5 / Math.max(bb.R, 4)));
        rs.rAge = 0; rs.rAmp = head ? 0.05 : 0.02; rs.rC = Math.cos(e.c); rs.rS = Math.sin(e.c);
        kick(rs, 0, -0.045 * k * sc, e.c, 2); kick(rs, 2, -0.03 * k * sc, e.c, 3); kick(rs, 4, -0.02 * k * sc, e.c, 4);
        rs.ovx -= Math.cos(e.c) * 0.5 * k; rs.ovy -= Math.sin(e.c) * 0.5 * k;
        for (let j = 0; j < t.nb; j++) { if (j === e.b) continue; const o = t.bubbles[j]; if (o.state !== 0) continue;
          if (Math.hypot(o.x - bb.x, o.y - bb.y) < (o.R + bb.R) * 1.15) kick(rt.b[j], 0, -0.02 * k, Math.atan2(e.y - o.y, e.x - o.x), 2); }
        break; }
      case EV_FIRE: { if (!film) break; const h = rt.b[e.b]; kick(h, 0, -0.035, e.c, 2); kick(h, 2, 0.02, e.c, 3); rt.grecv = 1.4;
        for (let j = 0; j < t.nb; j++) { if (j === e.b || t.bubbles[j].state !== 0) continue; kick(rt.b[j], 0, -0.012, e.c, 2); } break; }
      case EV_MERGE: { if (film) { rt.b[e.b].swv += 0.014; kick(rt.b[e.b], 0, 0.01, e.c, 2); } break; }
      case EV_BURST: { const n = 5 + Math.floor(frand() * 4);
        for (let i = 0; i < n; i++) { const a = e.c + (frand() - 0.5) * 1.9, s = 0.8 + frand() * 2.2; PT.spawnDrop(e.x, e.y, Math.cos(a) * s, Math.sin(a) * s, 0.8 + frand() * 0.9, 25 + frand() * 20); }
        break; }
      case EV_POP: { if (!film) break; const bb = t.bubbles[e.b];
        for (let j = 0; j < t.nb; j++) { if (j === e.b) continue; const o = t.bubbles[j]; if (o.state !== 0) continue;
          const dx = bb.x - o.x, dy = bb.y - o.y, d = Math.hypot(dx, dy) || 1;
          if (d < (o.R + bb.R) * 1.3) { const rs = rt.b[j]; rs.ovx += dx / d * 0.5; rs.ovy += dy / d * 0.5; kick(rs, 0, 0.04, Math.atan2(dy, dx), 2); } }
        break; }
      case EV_POPEND: { const R = e.c, nd = 4 + Math.floor(frand() * 4);
        for (let i = 0; i < nd; i++) { const a = frand() * TAU, s = 0.6 + frand() * 1.9;
          PT.spawnDrop(e.x + Math.cos(a) * R * 0.9, e.y + Math.sin(a) * R * 0.9, Math.cos(a) * s + t.vx * 0.5, Math.sin(a) * s + t.vy * 0.5, 0.8 + frand() * 0.9, 30 + frand() * 20); }
        const nt = 2 + Math.floor(frand() * 3);
        for (let i = 0; i < nt; i++) { const a = frand() * TAU, d = frand() * R * 0.7, s = 0.25 + frand() * 0.5;
          PT.spawnTiny(e.x + Math.cos(a) * d, e.y + Math.sin(a) * d, Math.cos(a) * s, Math.sin(a) * s - 0.15, (1.5 + frand() * 1.5) * Math.max(0.6, t.scale * 1.4), 70 + frand() * 40, frand()); }
        break; }
      case EV_GUNLOST: { const g = rt.gun, h = t.bubbles[e.b], rs = rt.b[e.b];
        g.on = true; g.x = h.x + rs.ox; g.y = h.y + rs.oy; g.vx = t.vx + Math.cos(e.c) * 0.4 + (frand() - 0.5) * 0.8; g.vy = t.vy + Math.sin(e.c) * 0.4 + (frand() - 0.5) * 0.8;
        g.ang = e.c; g.spin = (frand() - 0.5) * 0.22; g.age = 0; g.R = h.R; g.sc = t.scale; break; }
    }
  }
}
function updateBubblesReal(t, rt) {
  const am = Math.hypot(t.ax, t.ay), phi = Math.atan2(t.ay, t.ax), c2a = Math.cos(2 * phi), s2a = Math.sin(2 * phi);
  for (let bi = 0; bi < t.nb; bi++) {
    const bb = t.bubbles[bi]; if (bb.state === 2) continue;
    const rs = rt.b[bi], R = bb.R; let st = 0;
    if (bb.state === 0) { const band = t.maxHp / (t.nb + 1) * 0.9; st = clamp(1 - (t.hp - bb.thr) / band, 0, 1); if (t.hp >= t.maxHp) st = 0; }
    if (bb.popAt >= 0) st = Math.max(st, 0.8);
    rs.stress += (st - rs.stress) * 0.08;
    const kf = 0.2 * (R / 22.5), psi = Math.atan2(bb.y - t.y, bb.x - t.x);
    stepRS(rs, R, kf * am * c2a, kf * am * s2a, 6 * t.angAcc * Math.cos(3 * psi), 6 * t.angAcc * Math.sin(3 * psi), rs.stress * 0.006, t.ax, t.ay, frand);
  }
  for (let i = 0; i < BULLETS.length; i++) { const b = BULLETS[i]; if (!b.on || b.state === 0 || b.state === 3) continue;
    if (S.tanks[b.ht] !== t) continue; const rs = rt.b[b.hb], bb = t.bubbles[b.hb];
    rs.dentA = b.state === 1 ? 0.25 * Math.sin(Math.PI * Math.min(b.age, 6) / 6) : 0.09 * Math.sin(Math.PI * Math.min(b.age, 10) / 10);
    const dx = b.x - bb.x, dy = b.y - bb.y, d = Math.hypot(dx, dy) || 1; rs.dentC = dx / d; rs.dentS = dy / d; }
  rt.grecv += -0.15 * rt.grec - 0.25 * rt.grecv; rt.grec += rt.grecv;
}
function updateFx() {
  for (let ti = 0; ti < S.tanks.length; ti++) { const g = RT[ti].gun; if (!g.on) continue;
    g.age++; g.x += g.vx; g.y += g.vy; g.vx *= 0.975; g.vy = g.vy * 0.975 + 0.01; g.ang += g.spin; g.spin *= 0.985; if (g.age >= 90) g.on = false; }
  PT.update();
}
function stepOnce() {
  simStep(); const film = S.route === 'film';
  handleEvents(film);
  if (film) for (let ti = 0; ti < S.tanks.length; ti++) updateBubblesReal(S.tanks[ti], RT[ti]);
  updateFx();
}
function bubbleCount() { let n = 0; for (let i = 0; i < S.tanks.length; i++) n += aliveCount(S.tanks[i]); return n; }

/* ---------------------------------------------------------------- DRAW: two ways */
/* ---------------------------------------------------------------- errors: never silent
   Every failure (no WebGL2, shader compile or link, framebuffer, texture upload, lost context, script error) is shown
   on screen in the red box and goes into "Copy result". */
const ERRORS = [];
function reportError(where, e) {
  const msg = where + ': ' + String(e && e.message ? e.message : e).replace(/\s+/g, ' ').slice(0, 500);
  if (ERRORS.indexOf(msg) < 0) ERRORS.push(msg);
  const box = $('errBox'); box.textContent = ERRORS.join('\n'); box.hidden = false;
  try { console.error(msg); } catch (x) { /* ignore */ }
}
addEventListener('error', e => reportError('script error', (e.message || 'unknown') + (e.filename ? ' (' + e.filename.split('/').pop() + ':' + e.lineno + ')' : '')));
addEventListener('unhandledrejection', e => reportError('promise', e.reason));

const cv = $('cv');
let r = null, glError = '';
try { r = G.createRenderer(cv, { maxSprites: 1400, maxSt: 4400, maxGuns: 2 * NTANK + 8 }); } catch (e) { glError = String(e.message || e); reportError('WebGL setup', e); }
cv.addEventListener('webglcontextlost', e => { e.preventDefault(); reportError('WebGL', 'the GPU context was lost (memory or a GPU reset); reload the page'); stopRequested = true; });

function drawGuns() {
  r.gunBegin();
  for (let ti = 0; ti < S.tanks.length; ti++) {
    const t = S.tanks[ti], rt = RT[ti];
    if (t.dead || aliveCount(t) === 0 && !rt.gun.on) continue;
    if (!t.gunLost) {
      const h = t.bubbles[t.host]; if (h.state === 2) continue; const rs = rt.b[t.host];
      if (S.route === 'film') gunTilt(rs, t.heading); else { gunTilt.rot = 0; gunTilt.f = 0; }
      r.gunAssembly(h.x + (S.route === 'film' ? rs.ox : 0), h.y + (S.route === 'film' ? rs.oy : 0), t.heading + gunTilt.rot, h.R * (1 + gunTilt.f), t.scale, S.route === 'film' ? -rt.grec * t.scale : 0, 1);
    }
    if (rt.gun.on) { const g = rt.gun, al = clamp(1 - g.age / 90, 0, 1); r.gunAssembly(g.x, g.y, g.ang, g.R, g.sc * (1 - 0.15 * g.age / 90), 0, al); }
  }
  r.gunFlush();
}
// Live film: the film shader per bubble, wobble, shared walls (one draw per tank), live arena edge
function drawFilm() {
  r.beginFrame();
  r.drawGiant(S.frame, GIANT);
  r.bubBegin(S.frame, 1, 0);
  for (let ti = 0; ti < S.tanks.length; ti++) {
    const t = S.tanks[ti], rt = RT[ti];
    let n = 0, x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let bi = 0; bi < t.nb; bi++) { const bb = t.bubbles[bi]; if (bb.state === 2) continue;
      r.fillBubble(n++, bb, rt.b[bi], 1, bb.state === 1 ? S.frame - bb.popFrame : -1, tintOf(t)); const m = bb.R * 1.5 + 8;
      x0 = Math.min(x0, bb.x - m); y0 = Math.min(y0, bb.y - m); x1 = Math.max(x1, bb.x + m); y1 = Math.max(y1, bb.y + m); }
    if (n) r.bubDraw(n, x0, y0, x1, y1);
  }
  drawGuns();
  r.sprBegin();
  for (let i = 0; i < PT.NT; i++) if (PT.TL[i] > 0) r.sprPush(PT.TX[i], PT.TY[i], PT.TR[i], PT.TS[i], 1, Math.min(1, PT.TL[i] / 30), 0);
  for (let i = 0; i < BULLETS.length; i++) { const b = BULLETS[i]; if (!b.on) continue;
    const rad = b.state === 3 ? b.r * (1 - b.age / 8) : b.r; if (rad > 0.3) r.sprPush(b.x, b.y, rad, (i * 0.37) % 1, 1, 1, 0); }
  for (let i = 0; i < PT.ND; i++) if (PT.DL[i] > 0) r.sprPush(PT.DX[i], PT.DY[i], PT.DS[i], 0, 0, clamp(PT.DL[i] / (PT.DM[i] * 0.6), 0, 1), 0);
  r.sprFlush(S.frame);
}
// Sprites: two pre-made sprites per bubble (film body + rim/highlight), moving light and tint, baked arena edge
function drawSprites() {
  r.beginFrame();
  r.arenaBlit();
  r.stBegin();
  const f = S.frame;
  for (let ti = 0; ti < S.tanks.length; ti++) {
    const t = S.tanks[ti];
    for (let bi = 0; bi < t.nb; bi++) { const bb = t.bubbles[bi]; if (bb.state === 2) continue;
      let R = bb.R, a = 1;
      if (bb.state === 1) { const q = (f - bb.popFrame) / 12; R *= 1 + 0.18 * q; a = 1 - q; }
      const seed = ((ti * 16 + bi) * 0.6180339) % 1;
      const ang = 0.12 * Math.sin(f * 0.01 + seed * 6) + 0.06 * Math.sin(f * 0.004 + ti);   // calm: the highlight barely moves
      r.stPush(bb.x, bb.y, R, seed, a, ang, tintOf(t));
    }
  }
  for (let i = 0; i < PT.NT; i++) if (PT.TL[i] > 0) r.stPush(PT.TX[i], PT.TY[i], PT.TR[i], PT.TS[i], Math.min(1, PT.TL[i] / 30), 0, -1);
  for (let i = 0; i < BULLETS.length; i++) { const b = BULLETS[i]; if (!b.on) continue;
    const rad = b.state === 3 ? b.r * (1 - b.age / 8) : b.r; if (rad > 0.3) r.stPush(b.x, b.y, rad, (i * 0.37) % 1, 1, 0, -1); }
  for (let i = 0; i < PT.ND; i++) if (PT.DL[i] > 0) r.stPush(PT.DX[i], PT.DY[i], PT.DS[i] * 0.9, 0.5, clamp(PT.DL[i] / (PT.DM[i] * 0.6), 0, 1) * 0.6, 0, -1);
  r.stFlush();
  drawGuns();
}
function drawFrame() { if (S.route === 'film') drawFilm(); else drawSprites(); }

/* ---------------------------------------------------------------- canvas resolution: the game's rule (render/sharpness.ts) */
const RESOLUTION_STEP = 0.25, FALLBACK_MAX_CANVAS_SIDE = 4096, MAX_CANVAS_SIDE_BOUND = 8192;
// viewSide: the longest side of the view in game px (the canvas is that times the result)
function stageResolution(cssScale, dpr, maxSide, viewSide) {
  const wanted = cssScale * dpr; if (!isFinite(wanted) || wanted <= 0) return 1;
  const stepped = Math.ceil(wanted / RESOLUTION_STEP - 1e-9) * RESOLUTION_STEP;
  const lim = Math.min(MAX_CANVAS_SIDE_BOUND, maxSide || FALLBACK_MAX_CANVAS_SIDE);
  return Math.min(Math.max(RESOLUTION_STEP, stepped), lim / Math.max(W, H, viewSide || 0));
}
let layout = { cssScale: 1, res: 1, cssW: W, cssH: H, viewW: W, viewH: H };
function maxCanvasSide() {
  if (!r) return FALLBACK_MAX_CANVAS_SIDE; const gl = r.gl;
  const a = gl.getParameter(gl.MAX_TEXTURE_SIZE), b = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE);
  return Math.min(a || FALLBACK_MAX_CANVAS_SIDE, b || FALLBACK_MAX_CANVAS_SIDE);
}
// The scene fills the whole screen. Its scale is the game's (view-geometry.ts: the 550x450 stage fitted inside the
// screen), so tanks are as large as in the game; the rest of the screen shows more of the field around it.
function fitStage() {
  const box = $('stage'), bw = Math.max(1, box.clientWidth), bh = Math.max(1, box.clientHeight);
  const cssScale = Math.max(0.2, Math.min(bw / W, bh / H));
  const viewW = bw / cssScale, viewH = bh / cssScale;
  const res = stageResolution(cssScale, window.devicePixelRatio || 1, maxCanvasSide(), Math.max(viewW, viewH));
  layout = { cssScale, res, cssW: bw, cssH: bh, viewW, viewH };
  if (r) { r.setView(CX, CY, viewW, viewH, res); if (journeyLab) journeyLab.resize(r.BW, r.BH); }
  return layout;
}

/* ---------------------------------------------------------------- assets */
function loadImg(src) { return new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('image failed')); i.src = src; }); }
let assetsReady = null;
function ensureAssets() {
  if (assetsReady) return assetsReady;
  assetsReady = (async () => {
    if (!r) throw new Error(glError || 'WebGL2 is not available');
    const img = await loadImg(SOAP_ASSETS.bg[0]);
    r.loadReef(img); r.bakeAtlas(); r.setArena(GIANT);
  })();
  return assetsReady;
}

/* ---------------------------------------------------------------- measuring */
const timerExt = r ? r.gl.getExtension('EXT_disjoint_timer_query_webgl2') : null;
const gpuQueue = [];
let gpuSum = 0, gpuN = 0;
function gpuBegin() { if (!timerExt) return null; const gl = r.gl, q = gl.createQuery(); gl.beginQuery(timerExt.TIME_ELAPSED_EXT, q); return q; }
function gpuEnd(q) { if (!q) return; r.gl.endQuery(timerExt.TIME_ELAPSED_EXT); gpuQueue.push(q); }
function gpuPoll(record) {
  const gl = r.gl;
  while (gpuQueue.length) {
    const q = gpuQueue[0];
    if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
    gpuQueue.shift();
    if (!gl.getParameter(timerExt.GPU_DISJOINT_EXT)) { const ns = gl.getQueryParameter(q, gl.QUERY_RESULT); if (record) { gpuSum += ns / 1e6; gpuN++; } }
    gl.deleteQuery(q);
  }
  if (gpuQueue.length > 8) { for (const q of gpuQueue.splice(0, gpuQueue.length - 4)) gl.deleteQuery(q); }
}
const NIV = 4000;
const M = { on: false, iv: new Float32Array(NIV), n: 0, js: 0, bub: 0, calls: 0 };
function measureStart() { M.on = true; M.n = 0; M.js = 0; M.bub = 0; M.calls = 0; gpuSum = 0; gpuN = 0; }
let refreshMs = 1000 / 60, hz = 60;
function summarize(scene, route) {
  const n = M.n, a = Array.from(M.iv.subarray(0, n)).sort((x, y) => x - y);
  let sum = 0, missed = 0; for (let i = 0; i < n; i++) { sum += M.iv[i]; missed += Math.max(0, Math.round(M.iv[i] / refreshMs) - 1); }
  const avg = n ? sum / n : 0, fps = avg ? 1000 / avg : 0, p95 = n ? a[Math.min(n - 1, Math.floor(n * 0.95))] : 0;
  const o = { scene, route, ok: n > 10, frames: n, fps, p95, missed, missedPct: n ? 100 * missed / (n + missed) : 0, js: n ? M.js / n : 0, gpu: gpuN > 3 ? gpuSum / gpuN : null,
    bubbles: n ? Math.round(M.bub / n) : 0, calls: M.calls };
  o.verdict = verdictOf(o); return o;
}
// good: a steady 60 fps or better. too slow: clearly under 40 fps or long stalls. In between: borderline.
function verdictOf(o) {
  if (!o.ok) return 'failed';
  if (o.fps >= 55 && o.p95 <= 25) return 'good';
  if (o.fps < 40 || o.p95 > 40) return 'slow';
  return 'border';
}
const VERDICT_TEXT = { good: 'Good', border: 'Borderline', slow: 'Too slow', failed: 'Failed' };

/* ---------------------------------------------------------------- frame loop */
let mode = 'idle';          // idle | test | free | journey
let lastNow = 0, acc = 0, hzSamples = null;
let freeFpsT = 0, freeFrames = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = lastNow ? now - lastNow : 16.7; lastNow = now;
  if (hzSamples) { if (dt > 0 && dt < 100) hzSamples.push(dt); }
  if (M.on && dt < 1000) { if (M.n < NIV) M.iv[M.n++] = dt; }
  if (mode === 'test' || mode === 'free') {
    const t0 = performance.now();
    acc += Math.min(dt, 100) / 20; let k = 0;
    while (acc >= 1 && k < 4) { acc -= 1; stepOnce(); k++; }
    if (k === 4) acc = 0;
    const q = gpuBegin();
    drawFrame();
    gpuEnd(q);
    const js = performance.now() - t0;
    if (timerExt) gpuPoll(M.on);
    if (M.on) { M.js += js; M.bub += bubbleCount(); M.calls = r.drawCalls; }
    if (mode === 'free') {
      freeFrames++; if (now - freeFpsT > 500) { $('freeFps').textContent = Math.round(freeFrames * 1000 / (now - freeFpsT)) + ' fps'; freeFpsT = now; freeFrames = 0; }
    }
  } else if ((mode === 'journey' || mode === 'journeyWarm') && journeyLab) {
    const t0 = performance.now();
    let running = true;
    try { running = journeyLab.advance(Math.min(dt, 100) / 1000); } catch (e) { reportError('journey', e); running = false; }
    if (M.on) M.js += performance.now() - t0;
    if (!running && mode === 'journey') mode = 'journeyDone';
  }
}
requestAnimationFrame(frame);
const wait = ms => new Promise(res => setTimeout(res, ms));
function nextFrames(n) { return new Promise(res => { let i = 0; const f = () => { if (++i >= n) res(); else requestAnimationFrame(f); }; requestAnimationFrame(f); }); }

/* ---------------------------------------------------------------- the run */
const QUICK = new URLSearchParams(location.search).get('quick') === '1';   // ?quick=1: short runs, only to check that everything works
const WARM_MS = QUICK ? 300 : 1500, MEAS_MS = QUICK ? 800 : 6000;
const FULL_PLAN = [['duel', 'sprite'], ['duel', 'film'], ['fight', 'sprite'], ['fight', 'film'], ['stress', 'sprite'], ['stress', 'film'], ['journey', 'film'], ['ramp', 'film']];
const FULL_EST_MS = 900 + 6 * (WARM_MS + MEAS_MS) + 9000 + 8 * 2200;
let RUN_PLAN = FULL_PLAN, EST_TOTAL_MS = FULL_EST_MS;   // "Journey only" swaps these for one step
let stopRequested = false, results = [], wakeLock = null, runStart = 0, runInfo = null;

function show(screen) { document.body.className = 's-' + screen; }
function setProgress(label, frac) { $('runLabel').textContent = label; $('bar').style.width = Math.round(100 * clamp(frac, 0, 1)) + '%'; }
async function keepAwake() {
  try { if (navigator.wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); return true; } } catch (e) { /* not allowed here */ }
  return false;
}
function releaseAwake() { try { if (wakeLock) wakeLock.release(); } catch (e) { /* ignore */ } wakeLock = null; }
document.addEventListener('visibilitychange', () => {
  if (document.hidden && mode === 'test') { stopRequested = true; $('abortNote').textContent = 'The page was hidden, so the test was stopped. Run it again and keep it in front.'; }
  else if (!document.hidden && document.body.className === 's-run') keepAwake();
});

async function detectHz() {
  hzSamples = []; await wait(1000); const a = hzSamples.sort((x, y) => x - y); hzSamples = null;
  const med = a.length ? a[a.length >> 1] : 16.7;
  const cand = [30, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 240]; let best = 60, bd = 1e9;
  for (const c of cand) { const d = Math.abs(1000 / c - med); if (d < bd) { bd = d; best = c; } }
  hz = best; refreshMs = 1000 / best; return best;
}
async function deviceInfo() {
  let phone = '';
  try { const u = navigator.userAgentData; if (u && u.getHighEntropyValues) { const h = await u.getHighEntropyValues(['model', 'platformVersion']);
    phone = [h.model, (u.platform || '') + (h.platformVersion ? ' ' + h.platformVersion : '')].filter(Boolean).join(', '); } } catch (e) { /* ignore */ }
  if (!phone || /^\s*,?\s*$/.test(phone)) {
    const ua = navigator.userAgent || ''; let m = ua.match(/Android [\d.]+;\s*([^;)]+)/);
    if (m) phone = m[1].trim() + ' (Android)'; else if (/iPhone|iPad/.test(ua)) phone = (ua.match(/iPhone|iPad/)[0]) + ' (' + ((ua.match(/OS ([\d_]+)/) || [])[1] || '').replace(/_/g, '.') + ')'; else phone = ua.slice(0, 60);
  }
  let gpu = 'unknown';
  if (r) { const gl = r.gl, ext = gl.getExtension('WEBGL_debug_renderer_info'); try { gpu = (ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || 'unknown'; } catch (e) { /* ignore */ } }
  return { phone, gpu };
}

async function runScene(scene, route, idx) {
  const name = SCENES[scene].label + ', ' + (route === 'film' ? 'Live film' : 'Sprites');
  S.route = route; buildScene(scene); acc = 0; mode = 'test';
  const t0 = performance.now();
  const upd = () => setProgress(`Step ${idx + 1} of ${RUN_PLAN.length}: ${name}`, (performance.now() - runStart) / EST_TOTAL_MS);
  const tick = setInterval(upd, 250); upd();
  await wait(WARM_MS); if (stopRequested) { clearInterval(tick); return null; }
  measureStart(); await wait(MEAS_MS); M.on = false; clearInterval(tick);
  if (stopRequested) return null;
  return summarize(scene, route);
}
/* The pinch-off journey runs in this page, on this canvas, with this one WebGL2 context (no iframe: the published
   page is sandboxed with an opaque origin, and its frame-ancestors 'self' rule blocks any nested frame). journeys.js
   is loaded once and draws into the same context; film.js rebuilds its cached layers afterwards. */
let journeyLab = null, journeyLoad = null;
function loadScript(src) { return new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('could not load ' + src)); document.head.appendChild(s); }); }
/* journeys.js is a normal script tag in index.html (like the other files). If that failed, retry it here once,
   then the repo path once; when all fail, every error is reported. */
let journeyFile = null;
function ensureJourneyFile() {
  if (journeyFile) return journeyFile;
  journeyFile = (async () => {
    window.JOURNEY_HOSTED = true;
    const errs = (window.JOURNEY_ERRORS || []).slice();
    for (const src of ['journeys.js', '../journeys/journeys.js']) {
      for (let k = 0; k < 2 && typeof createJourneyLab !== 'function'; k++) {
        try { await loadScript(src + (src === 'journeys.js' ? '?retry=' + Date.now() + k : '')); } catch (e) { errs.push(e.message); await wait(400); }
      }
      if (typeof createJourneyLab === 'function') break;
    }
    if (typeof createJourneyLab !== 'function') throw new Error('journey not available: ' + (errs.join('; ') || 'journeys.js did not define createJourneyLab'));
  })();
  journeyFile.catch(() => { journeyFile = null; });   // a later "Run again" tries once more
  return journeyFile;
}
function ensureJourney() {
  if (journeyLoad) return journeyLoad;
  journeyLoad = (async () => {
    await ensureJourneyFile();
    const A = SOAP_ASSETS;
    journeyLab = createJourneyLab({ gl: r.gl, canvas: cv, images: { bg: A.bg, light: A.tank.light, dark: A.tank.dark } });
    await journeyLab.ready;
    journeyLab.set({ seed: 1, dist: 0, vary: true });
    return journeyLab;
  })();
  return journeyLoad;
}
const failed = (scene, note) => ({ scene, route: 'film', ok: false, verdict: 'failed', fps: 0, p95: 0, missed: 0, missedPct: 0, gpu: null, js: 0, frames: 0, note });
async function runJourney(idx) {
  const name = SCENES.journey.label + ', Live film';
  const upd = () => setProgress(`Step ${idx + 1} of ${RUN_PLAN.length}: ${name}`, (performance.now() - runStart) / EST_TOTAL_MS);
  const tick = setInterval(upd, 250); upd();
  try {
    mode = 'idle';
    let lab;
    try { lab = await ensureJourney(); } catch (e) { reportError('journey', e); return failed('journey', String(e.message || e).slice(0, 160)); }
    lab.load(1); mode = 'journeyWarm'; await wait(QUICK ? 200 : 900);   // warm-up: shaders and textures settle on the GPU
    lab.load(1); measureStart(); mode = 'journey';
    const t0 = performance.now();
    while (mode === 'journey' && !stopRequested && performance.now() - t0 < 90000) await nextFrames(1);   // slow screens need many seconds: each frame advances at most 0.1 s of the journey
    M.on = false;
    if (stopRequested) return null;
    if (mode === 'journey') return failed('journey', 'did not finish in 90 s');
    return summarize('journey', 'film');
  } finally { clearInterval(tick); mode = 'idle'; if (r) r.invalidate(); }
}

/* The load ramp: the busy fight's stress tanks (10 bubbles each, live film), more each level, until the phone
   drops under 55 fps. 60 Hz screens cap fps at 60, so this shows the headroom the other steps cannot. */
const RAMP_START = 40, RAMP_GROW = 1.3, RAMP_WARM_MS = QUICK ? 200 : 700, RAMP_MEAS_MS = QUICK ? 500 : 1500;
async function runRamp(idx) {
  const levels = []; let n = RAMP_START, good = null, bad = null;
  S.route = 'film';
  while (!stopRequested) {
    buildScene('ramp', n); acc = 0; mode = 'test';
    setProgress(`Step ${idx + 1} of ${RUN_PLAN.length}: ${SCENES.ramp.label}, ${n * 10} bubbles`, (performance.now() - runStart) / EST_TOTAL_MS);
    await wait(RAMP_WARM_MS); if (stopRequested) break;
    measureStart(); await wait(RAMP_MEAS_MS); M.on = false;
    const o = summarize('ramp', 'film'); levels.push({ tanks: n, bubbles: o.bubbles, fps: o.fps, p95: o.p95 });
    if (o.fps >= 55) good = levels[levels.length - 1]; else { bad = levels[levels.length - 1]; break; }
    if (n >= NTANK) break;
    n = Math.min(NTANK, Math.round(n * RAMP_GROW));
  }
  mode = 'idle';
  if (stopRequested && !levels.length) return null;
  return { scene: 'ramp', route: 'film', ok: true, verdict: good ? 'good' : 'slow', levels, good, bad, fps: (good || bad || {}).fps || 0, p95: 0, missed: 0, missedPct: 0, gpu: null, js: 0, frames: 0 };
}

async function startTest(journeyOnly) {
  journeyOnly = journeyOnly === true;
  RUN_PLAN = journeyOnly ? [['journey', 'film']] : FULL_PLAN;
  EST_TOTAL_MS = journeyOnly ? 1000 + 900 + 8000 : FULL_EST_MS;
  results = []; stopRequested = false; $('abortNote').textContent = '';
  show('run');
  if (!r) { show('home'); $('homeNote').textContent = 'This browser has no WebGL2, so the test cannot run.'; return; }
  await nextFrames(2); fitStage();
  const awake = await keepAwake();
  $('awakeNote').textContent = awake ? 'Screen stays on.' : 'Could not keep the screen on: do not let it sleep.';
  runStart = performance.now();
  try {
    setProgress('Getting ready', 0);
    await ensureAssets();
    mode = 'idle'; await detectHz();
    runInfo = Object.assign({ hz, res: layout.res, canvasW: r.BW, canvasH: r.BH, cssW: layout.cssW, cssH: layout.cssH, viewW: layout.viewW, viewH: layout.viewH, dpr: window.devicePixelRatio || 1,
      screenW: screen.width, screenH: screen.height, timer: !!timerExt }, await deviceInfo());
    for (let i = 0; i < RUN_PLAN.length; i++) {
      if (stopRequested) break;
      const [scene, route] = RUN_PLAN[i];
      const o = scene === 'journey' ? await runJourney(i) : scene === 'ramp' ? await runRamp(i) : await runScene(scene, route, i);
      if (o) results.push(o);
    }
  } catch (e) { reportError('test run', e); $('abortNote').textContent = 'Something went wrong: ' + (e && e.message ? e.message : e); stopRequested = true; }
  mode = 'idle'; releaseAwake();
  if (stopRequested && results.length < RUN_PLAN.length) { showResult(true); } else showResult(false);
}

/* ---------------------------------------------------------------- result */
function fmt(n, d) { return Number(n).toFixed(d); }
function showResult(partial) {
  show('result'); renderTable(partial);
}
function find(scene, route) { return results.find(x => x.scene === scene && x.route === route); }
function cell(o) {
  if (!o) return '<td class="na" colspan="4">not run</td>';
  if (!o.ok) return '<td class="v failed" colspan="4">Failed' + (o.note ? ' (' + o.note + ')' : '') + '</td>';
  return `<td>${fmt(o.fps, 0)}</td><td>${fmt(o.p95, 0)} ms</td><td>${fmt(o.missedPct, 0)}%</td><td class="v ${o.verdict}">${VERDICT_TEXT[o.verdict]}</td>`;
}
function renderTable(partial) {
  const t = $('table'); let h = '<thead><tr><th></th><th>Avg fps</th><th>Worst 5%</th><th>Missed</th><th>Verdict</th></tr></thead><tbody>';
  const jOnly = RUN_PLAN.length === 1;
  for (const sc of jOnly ? [] : ['duel', 'fight', 'stress']) {
    h += `<tr class="grp"><th colspan="5">${SCENES[sc].label} <small>(${SCENES[sc].bubbles})</small></th></tr>`;
    h += `<tr><th>Sprites</th>${cell(find(sc, 'sprite'))}</tr><tr><th>Live film</th>${cell(find(sc, 'film'))}</tr>`;
  }
  h += `<tr class="grp"><th colspan="5">${SCENES.journey.label} <small>(once, live film only)</small></th></tr><tr><th>Live film</th>${cell(find('journey', 'film'))}</tr>`;
  if (!jOnly) h += `<tr class="grp"><th colspan="5">${SCENES.ramp.label} <small>(live film)</small></th></tr><tr><th>Most bubbles at 55+ fps</th><td colspan="4" class="v">${rampText(find('ramp', 'film'))}</td></tr>`;
  t.innerHTML = h + '</tbody>';
  const cnt = (route) => { const a = results.filter(x => x.route === route && x.scene !== 'journey' && x.scene !== 'ramp'); const c = { good: 0, border: 0, slow: 0, failed: 0 }; a.forEach(x => c[x.verdict]++); return c; };
  const cs = cnt('sprite'), cf = cnt('film');
  if (jOnly) $('summary').innerHTML = '<b>Journey only:</b> just the pinch-off journey ran.' + (partial ? '<br><em>Test was stopped early.</em>' : '');
  else $('summary').innerHTML = `<b>Sprites:</b> ${cs.good} good, ${cs.border} borderline, ${cs.slow} too slow<br><b>Live film:</b> ${cf.good} good, ${cf.border} borderline, ${cf.slow} too slow` + (partial ? '<br><em>Test was stopped early: only the finished parts are shown.</em>' : '');
  const ri = runInfo || {};
  $('device').textContent = `${ri.phone || 'unknown phone'} | GPU: ${ri.gpu || 'unknown'} | ${ri.hz || '?'} Hz`;
  $('detail').textContent = `Screen ${ri.screenW}x${ri.screenH}, pixel ratio ${fmt(ri.dpr || 1, 2)}, canvas ${ri.canvasW}x${ri.canvasH} (x${fmt(ri.res || 1, 2)})`;
  const txt = resultText(); $('resultText').value = txt;
  const hzNote = ri.hz && ri.hz < 50 ? 'This phone ran at ' + ri.hz + ' Hz (battery saver?). Results are capped by that.' : '';
  $('hzNote').textContent = hzNote;
}
function resultText() {
  const ri = runInfo || {}; const L = [];
  L.push('Soap Tank speed test');
  L.push(`Phone: ${ri.phone || 'unknown'} | GPU: ${ri.gpu || 'unknown'} | ${ri.hz || '?'} Hz`);
  L.push(`Canvas ${ri.canvasW}x${ri.canvasH} (x${fmt(ri.res || 1, 2)}, pixel ratio ${fmt(ri.dpr || 1, 2)}), screen ${ri.screenW}x${ri.screenH}, GPU timer ${ri.timer ? 'yes' : 'no'}`);
  const one = (o) => !o ? 'not run' : !o.ok ? 'failed' : `${fmt(o.fps, 0)} fps, worst5% ${fmt(o.p95, 0)} ms, missed ${fmt(o.missedPct, 0)}%, ${VERDICT_TEXT[o.verdict].toLowerCase()}` + (o.gpu != null ? `, gpu ${fmt(o.gpu, 1)} ms` : '');
  const jOnly = RUN_PLAN.length === 1;
  if (jOnly) L[0] = 'Soap Tank speed test (journey only)';
  for (const sc of jOnly ? [] : ['duel', 'fight', 'stress']) {
    L.push(`${SCENES[sc].label} (${SCENES[sc].bubbles})`);
    L.push(`  Sprites: ${one(find(sc, 'sprite'))}`); L.push(`  Live film: ${one(find(sc, 'film'))}`);
  }
  const j = find('journey', 'film');
  L.push(`Pinch-off journey, live film: ${one(j)}` + (j && !j.ok && j.note ? ` (${j.note})` : ''));
  const rp = find('ramp', 'film');
  if (!jOnly) L.push(`Load ramp, live film: ${rampText(rp)}`);
  if (rp && rp.levels) L.push('  ' + rp.levels.map(l => `${l.bubbles}: ${fmt(l.fps, 0)} fps`).join(', '));
  L.push(`View: ${fmt(ri.viewW || 0, 0)}x${fmt(ri.viewH || 0, 0)} game px at the game's scale`);
  L.push('Errors: ' + (ERRORS.length ? ERRORS.join(' | ') : 'none'));
  return L.join('\n');
}
function rampText(o) {
  if (!o) return 'not run';
  if (o.good && o.bad) return `${o.good.bubbles} bubbles (${o.bad.bubbles} dropped to ${fmt(o.bad.fps, 0)} fps)`;
  if (o.good) return `${o.good.bubbles}+ bubbles (the most it tries)`;
  return `under 55 fps already at ${o.bad ? o.bad.bubbles : '?'} bubbles`;
}
async function copyResult() {
  const txt = $('resultText').value; let ok = false;
  try { await navigator.clipboard.writeText(txt); ok = true; } catch (e) { /* fall back */ }
  if (!ok) { try { const ta = $('resultText'); ta.removeAttribute('hidden'); ta.focus(); ta.select(); ok = document.execCommand('copy'); } catch (e) { ok = false; } }
  $('copyNote').textContent = ok ? 'Copied. Paste it into the chat.' : 'Could not copy. Press and hold the text below, select all, copy.';
  $('resultText').hidden = ok;
}

/* ---------------------------------------------------------------- free mode */
let pointerDown = false;
function stagePoint(e) { const b = cv.getBoundingClientRect();
  return [CX + ((e.clientX - b.left) / b.width - 0.5) * layout.viewW, CY + ((e.clientY - b.top) / b.height - 0.5) * layout.viewH]; }
function tapAt(x, y) {
  let best = null, bd = 1e9;
  for (let ti = 0; ti < S.tanks.length; ti++) { const t = S.tanks[ti]; if (t.dead) continue;
    for (let bi = 0; bi < t.nb; bi++) { const b = t.bubbles[bi]; if (b.state !== 0 || b.popAt >= 0) continue;
      const d = Math.hypot(x - b.x, y - b.y) - b.R; if (d < 10 && d < bd) { bd = d; best = [t, bi, b]; } } }
  if (best) { const [t, bi, b] = best, ang = Math.atan2(y - b.y, x - b.x); t.lastHx = x; t.lastHy = y; registerHit(t, bi, ang, 0, 0, x, y); schedulePop(t, bi, S.frame + 2, ang); }
  else { const p = S.tanks[0]; if (p && !p.dead) p.fireReq = true; }
}
function startFree() {
  show('free'); stopRequested = false;
  requestAnimationFrame(async () => { fitStage(); try { await ensureAssets(); } catch (e) { reportError('setup', e); $('freeNote').textContent = String(e.message || e); return; }
    S.route = $('rtFilm').classList.contains('on') ? 'film' : 'sprite'; buildScene('free'); acc = 0; mode = 'free'; keepAwake(); });
}
function setRoute(route) { S.route = route; $('rtFilm').classList.toggle('on', route === 'film'); $('rtSprite').classList.toggle('on', route === 'sprite'); if (route === 'film') resetRender(); }
cv.addEventListener('pointerdown', e => { if (mode !== 'free') return; pointerDown = true; cv.setPointerCapture(e.pointerId); const [x, y] = stagePoint(e); S.px = x; S.py = y; tapAt(x, y); e.preventDefault(); });
cv.addEventListener('pointermove', e => { if (mode !== 'free') return; if (pointerDown || e.pointerType === 'mouse') { const [x, y] = stagePoint(e); S.px = x; S.py = y; } });
cv.addEventListener('pointerup', () => { pointerDown = false; });
cv.addEventListener('pointercancel', () => { pointerDown = false; });

/* ---------------------------------------------------------------- buttons, resize */
$('start').addEventListener('click', () => startTest(false));
$('journeyOnly').addEventListener('click', () => startTest(true));
$('free').addEventListener('click', startFree);
$('stop').addEventListener('click', () => { stopRequested = true; });
$('again').addEventListener('click', () => startTest(RUN_PLAN.length === 1));
$('freeFromResult').addEventListener('click', startFree);
$('copy').addEventListener('click', copyResult);
$('freeBack').addEventListener('click', () => { mode = 'idle'; releaseAwake(); show(results.length ? 'result' : 'home'); });
$('rtSprite').addEventListener('click', () => setRoute('sprite'));
$('rtFilm').addEventListener('click', () => setRoute('film'));
let resizeT = 0;
addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => { if (mode === 'free' || mode === 'test') fitStage(); }, 150); });

/* ---------------------------------------------------------------- boot */
try { document.documentElement.style.setProperty('--reef', 'url(' + SOAP_ASSETS.bg[0] + ')'); } catch (e) { /* ignore */ }
if (!r) { $('homeNote').textContent = 'This browser has no WebGL2 (' + glError + '). The test cannot run here.'; $('start').disabled = true; $('free').disabled = true; }
$('timerNote').textContent = timerExt ? 'GPU timer: available' : 'GPU timer: not available on this phone';
show('home');
// Is the journey ready? Say so at once, so nobody finds out at step 7. The buttons wait for the answer.
if (r) {
  const btns = ['start', 'journeyOnly'].map($);
  btns.forEach(b => { b.disabled = true; });
  $('homeNote').style.color = 'var(--dim)'; $('homeNote').textContent = 'Checking the journey file...';
  ensureJourneyFile().then(
    () => { $('homeNote').textContent = ''; },
    (e) => { ERRORS.push(String(e.message || e)); $('homeNote').style.color = ''; $('homeNote').textContent = 'The pinch-off journey cannot run here (' + String(e.message || e).slice(0, 220) + '). The rest of the test still works.'; }
  ).then(() => btns.forEach(b => { b.disabled = false; }));
}
// test hooks for the headless check (nothing is sent anywhere)
window.soapTest = { S, startTest, results: () => results, runInfo: () => runInfo, resultText, layout: () => layout };
})();
