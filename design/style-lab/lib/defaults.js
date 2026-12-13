// Plain fallbacks for every optional hook, so a half-finished style still renders a full board.
// A style overrides any of these by defining the same key. Hooks: (g, data, ctx).
import { TAU, rgba, roundRect, text, icon, lighten } from './util.js';

export const defaults = {
  palette: {
    bg: '#0b3c5a',
    text: '#ffffff',
    accent: '#8fe3ff',
    swatches: [{ name: 'bg', color: '#0b3c5a' }],
    team: { player: '#32aae4', enemy: ['#7fd0a0', '#0781b4', '#32aae4', '#9a8cf0', '#e08cc0', '#f0a060', '#f06a5a', '#ffd34a'] },
  },
  fonts: { display: 'Lato, sans-serif', ui: 'Lato, sans-serif' },

  background(g, d, ctx) {
    const gr = g.createLinearGradient(0, 0, 0, ctx.h);
    gr.addColorStop(0, '#126a8c');
    gr.addColorStop(1, '#06233a');
    g.fillStyle = gr;
    g.fillRect(0, 0, ctx.w, ctx.h);
  },
  arena(g, a) {
    g.strokeStyle = 'rgba(255,255,255,.25)';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(a.cx, a.cy, a.r, 0, TAU);
    g.stroke();
  },
  bubble(g, b) {
    g.beginPath();
    g.arc(b.x, b.y, b.r, 0, TAU);
    g.fillStyle = b.base;
    g.fill();
    g.lineWidth = b.lineWidth || 1;
    g.strokeStyle = b.rim;
    g.stroke();
  },
  pickup(g, p) {
    g.beginPath();
    g.arc(p.x, p.y, p.r, 0, TAU);
    g.strokeStyle = '#9f6';
    g.lineWidth = 2;
    g.stroke();
  },
  projectile(g, p) {
    for (const t of p.trail ?? []) {
      g.beginPath();
      g.arc(t.x, t.y, t.r, 0, TAU);
      g.fillStyle = rgba(p.color, t.a * 0.4);
      g.fill();
    }
    g.beginPath();
    g.arc(p.x, p.y, p.r, 0, TAU);
    g.fillStyle = p.color;
    g.fill();
  },
  beam(g, b) {
    g.strokeStyle = b.color;
    g.lineWidth = b.width;
    g.beginPath();
    g.moveTo(b.x0, b.y0);
    g.lineTo(b.x1, b.y1);
    g.stroke();
  },
  impact(g, i) {
    g.beginPath();
    g.arc(i.x, i.y, i.r * (0.3 + i.age), 0, TAU);
    g.strokeStyle = rgba('#ffffff', 1 - i.age);
    g.lineWidth = 3;
    g.stroke();
  },
  particle(g, p) {
    g.beginPath();
    g.arc(p.x, p.y, p.r, 0, TAU);
    g.fillStyle = rgba(p.color, p.alpha);
    g.fill();
  },
  pop(g, p) {
    g.beginPath();
    g.arc(p.x, p.y, p.r * (1 + p.age * 0.6), 0, TAU);
    g.strokeStyle = rgba('#ffffff', 1 - p.age);
    g.lineWidth = 2;
    g.stroke();
  },
  hud(g, h, ctx) {
    g.fillStyle = 'rgba(255,255,255,.2)';
    roundRect(g, 20, 20, h.minimap.w, h.minimap.h, 12);
    g.fill();
    text(g, h.name, 30, ctx.h - 44, { color: '#fff', size: 16 });
    g.fillRect(30, ctx.h - 34, (ctx.w - 60) * h.hp, 14);
  },
  menuTitle(g, m) {
    text(g, m.title, m.cx, m.cy, { size: 57, weight: 700, align: 'center' });
  },
  menuButton(g, it) {
    g.beginPath();
    g.ellipse(it.cx, it.cy, it.w / 2, it.h / 2, 0, 0, TAU);
    g.fillStyle = 'rgba(255,255,255,.2)';
    g.fill();
    icon(g, it.icon, it.cx, it.cy, it.iconSize, '#fff', 2);
  },
};

export const hookNames = Object.keys(defaults).filter((k) => typeof defaults[k] === 'function');
export { lighten };
