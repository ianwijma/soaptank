// Scene content shared by every style: panel grid, positions, effect frames. Style authors do not edit this.
import { rng, TAU } from './util.js';

export const BOARD = { w: 2400, h: 1600 };

export const PANELS = {
  menu: { x: 40, y: 40, w: 760, h: 700, label: '1  Main menu' },
  game: { x: 832, y: 40, w: 1528, h: 700, label: '2  Gameplay frame' },
  hit: { x: 40, y: 772, w: 1100, h: 360, label: '3  Hit effect: contact, squash, blow-off, pop' },
  heavy: { x: 1172, y: 772, w: 1188, h: 360, label: '4  Heavy weapons: big-bubble shot, beam' },
  close: [
    { x: 40, y: 1164, w: 590, h: 396, slot: 'small' },
    { x: 650, y: 1164, w: 590, h: 396, slot: 'mid' },
    { x: 1260, y: 1164, w: 590, h: 396, slot: 'high' },
  ],
  info: { x: 1870, y: 1164, w: 490, h: 396 },
  closeLabel: '5  Tank close-ups, palette, style',
};

/** The menu stage is 550x450 like the game. Positions come from src/app/globals.css (.menu-*). */
export const MENU = {
  stage: { w: 550, h: 450 },
  title: { text: 'soap tank', cx: 275, cy: 92, size: 57 },
  items: [
    { id: 'play', label: 'Play', icon: 'play', cx: 275, cy: 226, w: 136, h: 104, primary: true, iconSize: 78 },
    { id: 'parts', label: 'My tanks', icon: 'parts', cx: 171.5, cy: 239, w: 49, h: 41, iconSize: 28 },
    { id: 'creator', label: 'Enemy tank creator', icon: 'creator', cx: 386, cy: 245, w: 40, h: 31, iconSize: 22 },
    { id: 'sources', label: 'Enemy sources', icon: 'sources', cx: 386, cy: 200, w: 40, h: 31, iconSize: 22 },
    { id: 'settings', label: 'Settings', icon: 'settings', cx: 204, cy: 299.5, w: 40, h: 31, iconSize: 22 },
    { id: 'arena', label: 'Test arena', icon: 'arena', cx: 276, cy: 299.5, w: 40, h: 31, iconSize: 22 },
    { id: 'workshop', label: 'Workshop', icon: 'workshop', cx: 348, cy: 299.5, w: 40, h: 31, iconSize: 22, hovered: true },
  ],
  caption: 'Workshop',
};

export const COLORS = { playerShot: '#ff5c93', enemyShot: '#ffb347', beam: '#ff8fb8' };

/** Small drifting bubbles for atmosphere; style.bubble draws them with kind 'free'. */
export function freeBubbles(seed, n, w, h, rmin, rmax, avoid = []) {
  const r = rng(seed);
  const out = [];
  for (let i = 0; i < n; i++) {
    const rad = rmin + (rmax - rmin) * Math.pow(r(), 2.2);
    const b = { x: r() * w, y: r() * h, r: rad, depth: r() };
    if (avoid.some((a) => Math.hypot(a.x - b.x, a.y - b.y) < a.r + rad + 10)) continue;
    out.push(b);
  }
  return out;
}

/** Gameplay layout in panel pixels (1528x700). */
export const GAME = {
  arena: { cx: 790, cy: 390, r: 700 },
  tanks: [
    { slot: 'enemy5', team: 'enemy', x: 1260, y: 205, scale: 1.0, angle: Math.PI + 0.25 },
    { slot: 'enemy3', team: 'enemy', x: 1130, y: 520, scale: 1.4, angle: Math.PI - 0.2 },
    { slot: 'enemy2', team: 'enemy', x: 760, y: 215, scale: 2.2, angle: Math.PI + 0.35 },
    { slot: 'mid', team: 'player', x: 280, y: 420, scale: 1.7, angle: -0.12 },
  ],
  shots: [
    { x: 470, y: 392, r: 9, angle: -0.12, kind: 'player' },
    { x: 575, y: 368, r: 9, angle: -0.1, kind: 'player' },
    { x: 650, y: 290, r: 8, angle: -0.5, kind: 'player' },
    { x: 905, y: 505, r: 8, angle: Math.PI - 0.05, kind: 'enemy' },
    { x: 1010, y: 335, r: 8, angle: Math.PI + 0.55, kind: 'enemy' },
  ],
  hit: { x: 690, y: 262, angle: -0.45 },
  pickups: [
    { x: 520, y: 560, r: 11, kind: 'health', color: '#8dff6a' },
    { x: 905, y: 140, r: 9, kind: 'ammo', color: '#ffd34a' },
    { x: 1010, y: 640, r: 12, kind: 'upgrade', color: '#b69cff' },
    { x: 420, y: 150, r: 8, kind: 'health', color: '#8dff6a' },
    { x: 1400, y: 430, r: 9, kind: 'ammo', color: '#ffd34a' },
  ],
  hud: { name: 'Hellbug', left: '36 Bubbles left', hp: 0.72, xp: 0.4, level: 'LV 4', score: '1 280' },
};

/** Four frames of one hit, in each frame's own 262x300 box. */
export const HIT = {
  box: { w: 262, h: 300, gap: 17 },
  target: { x: 150, y: 150, r: 62 },
  labels: ['contact', 'squash', 'blow-off', 'pop'],
  frames() {
    const iy = 150, ix = 88;
    const angs = [-2.35, -2.8, 3.05, 2.6, 2.15];
    const rr = [9, 6, 11, 6, 8];
    const dist2 = [62, 74, 58, 78, 66];
    const dist3 = [96, 118, 84, 122, 104];
    const debris = (dist, rm, alpha, popped = []) =>
      angs.map((a, i) => ({
        x: ix + Math.cos(a) * dist[i],
        y: iy + Math.sin(a) * dist[i],
        r: rr[i] * rm,
        alpha,
        popped: popped.includes(i),
      }));
    const drops = (n, seedv, d0, d1, age) => {
      const r = rng(seedv);
      return Array.from({ length: n }, () => {
        const a = Math.PI + (r() - 0.5) * 3.4;
        const d = d0 + r() * (d1 - d0);
        return { x: ix + Math.cos(a) * d, y: iy + Math.sin(a) * d, r: 1.1 + r() * 1.9, age: age * (0.6 + r() * 0.5), alpha: 0.4 + r() * 0.6 };
      });
    };
    return [
      {
        target: { r: 62, sx: 1, sy: 1, dx: 0 },
        projectile: { x: 78, y: iy, r: 9, angle: 0, alpha: 1 },
        impact: { x: ix, y: iy, r: 46, age: 0.12, angle: 0 },
        debris: [],
        drops: [],
      },
      {
        target: { r: 62, sx: 0.84, sy: 1.1, dx: 7 },
        projectile: { x: 94, y: iy, r: 9, angle: 0, alpha: 0.35 },
        impact: { x: ix, y: iy, r: 58, age: 0.4, angle: 0 },
        debris: [],
        drops: drops(7, 3, 8, 30, 0.2),
      },
      {
        target: { r: 54, sx: 1.05, sy: 0.96, dx: 3 },
        projectile: null,
        impact: { x: ix, y: iy, r: 58, age: 0.78, angle: 0 },
        debris: debris(dist2, 1, 1),
        drops: drops(16, 5, 10, 70, 0.5),
      },
      {
        target: { r: 50, sx: 1, sy: 1, dx: 0 },
        projectile: null,
        impact: null,
        debris: debris(dist3, 0.85, 0.6, [1, 3]),
        pops: [
          { x: ix + Math.cos(angs[1]) * dist3[1], y: iy + Math.sin(angs[1]) * dist3[1], r: 10, age: 0.4 },
          { x: ix + Math.cos(angs[3]) * dist3[3], y: iy + Math.sin(angs[3]) * dist3[3], r: 8, age: 0.7 },
        ],
        drops: drops(14, 9, 20, 120, 0.85),
      },
    ];
  },
};

/**
 * Richer hit strip, used only by styles that set `hitFx: true` (other boards stay as they were): a deeper squash,
 * the target shrinking frame by frame, seven blown-off bubbles of mixed size with a motion vector `m` (unit
 * direction + trail length, passed on as bubble.motion), more droplets, and a film-tear ring in the last frame.
 */
HIT.framesV2 = function framesV2() {
  const iy = 150, ix = 88;
  // [angle, distance in frame 3, distance in frame 4, radius]
  const spec = [[-2.55, 56, 84, 14], [-2.05, 66, 105, 8], [-1.62, 54, 100, 11], [2.6, 50, 78, 6], [2.15, 64, 100, 13], [1.7, 56, 96, 8], [-2.95, 40, 55, 5]];
  const debris = (col, rm, alpha, popped = []) =>
    spec.map(([a, d3, d4, r], i) => {
      const d = col === 3 ? d3 : d4;
      return { x: ix + Math.cos(a) * d, y: iy + Math.sin(a) * d, r: r * rm, alpha, popped: popped.includes(i), m: { x: Math.cos(a), y: Math.sin(a), len: d * (col === 3 ? 0.7 : 0.5) } };
    });
  const drops = (n, seedv, d0, d1, age, spread = 3.6) => {
    const r = rng(seedv);
    return Array.from({ length: n }, () => {
      const a = Math.PI + (r() - 0.5) * spread;
      const d = d0 + r() * (d1 - d0);
      return { x: ix + Math.cos(a) * d, y: iy + Math.sin(a) * d, r: 1.3 + r() * 2.2, age: age * (0.6 + r() * 0.5), alpha: 0.55 + r() * 0.45 };
    });
  };
  return [
    {
      target: { r: 62, sx: 0.92, sy: 1.05, dx: -2 },
      projectile: { x: 80, y: iy, r: 9, angle: 0, alpha: 1 },
      impact: { x: ix, y: iy, r: 60, age: 0.12, angle: 0 },
      debris: [],
      drops: drops(6, 2, 6, 24, 0.1, 2.4),
    },
    {
      target: { r: 58, sx: 0.68, sy: 1.16, dx: 11 },
      projectile: { x: 100, y: iy, r: 9, angle: 0, alpha: 0.3 },
      impact: { x: ix + 12, y: iy, r: 66, age: 0.4, angle: 0 },
      debris: [],
      drops: drops(16, 3, 8, 40, 0.25),
    },
    {
      target: { r: 48, sx: 1.1, sy: 0.93, dx: 6 },
      projectile: null,
      impact: { x: ix, y: iy, r: 72, age: 0.74, angle: 0 },
      debris: debris(3, 1, 1),
      drops: drops(30, 5, 12, 80, 0.5),
    },
    {
      target: { r: 40, sx: 1, sy: 1, dx: 0 },
      projectile: null,
      impact: null,
      debris: debris(4, 0.9, 0.7, [1, 3, 6]),
      pops: [
        ...[1, 3, 6].map((i) => ({ x: ix + Math.cos(spec[i][0]) * spec[i][2], y: iy + Math.sin(spec[i][0]) * spec[i][2], r: spec[i][3] + 3, age: 0.35 + i * 0.05 })),
        { x: ix + 14, y: iy, r: 34, age: 0.4, tear: true },
      ],
      drops: drops(26, 9, 20, 130, 0.9, 4.2),
    },
  ];
};

/** Heavy weapon strip: (a) big-bubble shot, (b) beam. Boxes are in strip pixels. */
export const HEAVY = {
  a: { x: 0, w: 570, h: 360 },
  b: { x: 594, w: 594, h: 360 },
  shot: { x: 215, y: 205, r: 30, angle: -0.1 },
  trail(n = 12) {
    const t = [];
    for (let i = n; i >= 1; i--) t.push({ x: 215 - i * 15, y: 205 + Math.sin(i * 0.5) * 3 + i * 0.5, r: 30 * (1 - i / (n + 3)) * 0.85, a: 1 - i / (n + 1) });
    return t;
  },
  target: { x: 440, y: 170, r: 62 },
  burst: { x: 380, y: 175, r: 110, age: 0.33 },
  beamSrc: { x: 175, y: 190 },
  beamDst: { x: 488, y: 218 },
  beamTarget: { x: 520, y: 222, r: 52 },
};

export { TAU };
