// Style 0: today's in-game look (flat teal gradient, flat blue bubbles with white rims and oval glints,
// translucent white HUD, pink/cyan flat beams). The "before" reference. Compare with out/baseline/.
export default {
  id: '00-current',
  name: 'Current',
  blurb: 'The game as it looks today: flat fills, white rims, oval glints, translucent white panels.',
  fonts: { display: '"Liberation Sans", Arial, sans-serif', ui: '"Liberation Sans", Arial, sans-serif', displayWeight: 700 },
  palette: {
    bg: '#0a8aa3',
    text: '#ffffff',
    accent: '#a6edff',
    swatches: [
      { name: 'sky', color: '#08a5b7' },
      { name: 'deep', color: '#073a5f' },
      { name: 'body', color: '#0781b4' },
      { name: 'dark', color: '#05638b' },
      { name: 'gold', color: '#d2a800' },
      { name: 'rim', color: '#ffffff' },
      { name: 'shot', color: '#ff5c93' },
      { name: 'ui', color: '#a2d8e9' },
    ],
  },

  background(g, d, ctx) {
    const { w, h } = ctx;
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#09a6b8');
    gr.addColorStop(0.45, '#08809a');
    gr.addColorStop(1, '#073a5f');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    const r = ctx.rng(d.kind.length * 7 + 3);
    g.fillStyle = 'rgba(255,255,255,.28)';
    for (let i = 0; i < (w * h) / 9000; i++) {
      g.beginPath();
      g.arc(r() * w, r() * h, 0.8 + r() * 1.6, 0, 6.3);
      g.fill();
    }
  },
  arena(g, a) {
    const gr = g.createRadialGradient(a.cx, a.cy, a.r * 0.82, a.cx, a.cy, a.r);
    gr.addColorStop(0, 'rgba(120,200,220,0)');
    gr.addColorStop(1, 'rgba(150,220,235,.45)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(a.cx, a.cy, a.r, 0, 6.3);
    g.fill();
  },

  bubble(g, b, ctx) {
    if (b.kind === 'free') {
      g.fillStyle = 'rgba(255,255,255,.3)';
      g.beginPath();
      g.arc(b.x, b.y, Math.max(1, b.r * 0.35), 0, 6.3);
      g.fill();
      return;
    }
    g.save();
    if (b.alpha != null) g.globalAlpha *= b.alpha;
    g.beginPath();
    g.arc(b.x, b.y, b.r, 0, 6.3);
    g.fillStyle = b.base;
    g.fill();
    for (const q of b.glints ?? []) {
      g.beginPath();
      g.ellipse(q.x, q.y, q.rx, q.ry, q.rot, 0, 6.3);
      g.fillStyle = q.color;
      g.fill();
    }
    if (b.lineWidth > 0) {
      g.beginPath();
      g.arc(b.x, b.y, b.r, 0, 6.3);
      g.lineWidth = b.lineWidth;
      g.strokeStyle = b.rim;
      g.stroke();
    }
    g.restore();
  },

  pickup(g, p) {
    g.beginPath();
    g.arc(p.x, p.y, p.r, 0, 6.3);
    g.fillStyle = 'rgba(141,255,106,.25)';
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = p.color;
    g.stroke();
    g.beginPath();
    g.arc(p.x - p.r * 0.2, p.y - p.r * 0.2, p.r * 0.2, 0, 6.3);
    g.fillStyle = '#fff';
    g.fill();
  },
  projectile(g, p) {
    g.beginPath();
    g.arc(p.x, p.y, p.r, 0, 6.3);
    g.fillStyle = p.color;
    g.fill();
    g.lineWidth = Math.max(1, p.r * 0.18);
    g.strokeStyle = '#fff';
    g.stroke();
    g.beginPath();
    g.arc(p.x - p.r * 0.3, p.y - p.r * 0.3, p.r * 0.25, 0, 6.3);
    g.fillStyle = 'rgba(255,255,255,.8)';
    g.fill();
  },
  beam(g, b) {
    const ang = Math.atan2(b.y1 - b.y0, b.x1 - b.x0),
      len = Math.hypot(b.x1 - b.x0, b.y1 - b.y0);
    g.save();
    g.translate(b.x0, b.y0);
    g.rotate(ang);
    g.fillStyle = b.color;
    g.fillRect(0, -b.width / 2, len, b.width);
    g.fillStyle = '#ffd6e6';
    g.fillRect(0, -b.width * 0.18, len, b.width * 0.36);
    g.restore();
  },
  impact(g, i) {
    const k = i.age;
    g.beginPath();
    g.arc(i.x, i.y, i.r * (0.25 + k * 0.75), 0, 6.3);
    g.fillStyle = `rgba(255,255,255,${0.7 * (1 - k)})`;
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = `rgba(255,255,255,${1 - k})`;
    g.stroke();
  },
  particle(g, p) {
    g.beginPath();
    g.arc(p.x, p.y, p.r + 1, 0, 6.3);
    g.fillStyle = `rgba(255,255,255,${0.15 + 0.25 * p.alpha})`;
    g.fill();
    g.lineWidth = 1;
    g.strokeStyle = `rgba(255,255,255,${p.alpha})`;
    g.stroke();
  },
  pop(g, p) {
    g.beginPath();
    g.arc(p.x, p.y, p.r * (1 + p.age * 0.8), 0, 6.3);
    g.lineWidth = 1.5;
    g.strokeStyle = `rgba(255,255,255,${1 - p.age})`;
    g.stroke();
  },

  hud(g, h, ctx) {
    const { w, h: H } = ctx;
    const panel = (x, y, ww, hh, r, a = 0.2) => {
      g.fillStyle = `rgba(255,255,255,${a})`;
      g.beginPath();
      g.roundRect(x, y, ww, hh, r);
      g.fill();
    };
    // minimap
    panel(18, 18, h.minimap.w, h.minimap.h, 22, 0.16);
    g.strokeStyle = 'rgba(255,255,255,.18)';
    g.lineWidth = 6;
    g.beginPath();
    g.roundRect(26, 26, h.minimap.w - 16, h.minimap.h - 16, 14);
    g.stroke();
    for (const d of h.minimap.dots) {
      g.beginPath();
      g.arc(34 + d.x * (h.minimap.w - 48), 34 + d.y * (h.minimap.h - 48), 4, 0, 6.3);
      g.fillStyle = '#fff';
      g.fill();
    }
    // level + xp
    panel(w - 252, 22, 232, 44, 14, 0.2);
    ctx.util.text(g, h.level, w - 240, 53, { font: '"Liberation Sans", Arial', size: 24, color: '#fff', spacing: 3 });
    g.strokeStyle = '#fff';
    g.lineWidth = 1.5;
    g.strokeRect(w - 172, 31, 142, 26);
    g.fillStyle = 'rgba(255,255,255,.75)';
    g.fillRect(w - 172, 31, 142 * h.xp, 26);
    // life bar
    panel(18, H - 74, w - 36, 56, 12, 0.22);
    ctx.util.text(g, h.name, 36, H - 50, { font: '"Liberation Sans", Arial', size: 16, color: '#fff', spacing: 1 });
    ctx.util.text(g, h.left, w - 36, H - 50, { font: '"Liberation Sans", Arial', size: 16, color: '#fff', align: 'right', spacing: 1 });
    g.fillStyle = 'rgba(210,235,245,.85)';
    g.fillRect(36, H - 40, (w - 72) * h.hp, 14);
    g.strokeStyle = '#fff';
    g.strokeRect(36, H - 40, w - 72, 14);
  },

  menuTitle(g, m, ctx) {
    g.save();
    g.shadowColor = 'rgba(255,255,255,.75)';
    g.shadowBlur = 10;
    ctx.util.text(g, m.title, m.cx, m.cy + 20, { font: '"Liberation Sans", Arial', size: m.size, weight: 700, align: 'center', spacing: -3.3 });
    g.restore();
  },
  menuButton(g, it, ctx) {
    g.save();
    g.beginPath();
    g.ellipse(it.cx, it.cy, it.w / 2, it.h / 2, 0, 0, 6.3);
    if (it.primary) {
      const gr = g.createRadialGradient(it.cx - it.w * 0.05, it.cy, 0, it.cx, it.cy, it.w * 0.55);
      gr.addColorStop(0, 'rgba(182,230,237,.55)');
      gr.addColorStop(0.6, 'rgba(139,214,230,.33)');
      gr.addColorStop(1, 'rgba(156,236,255,.2)');
      g.fillStyle = gr;
      g.shadowColor = 'rgba(216,255,255,.25)';
      g.shadowBlur = 13;
    } else {
      g.fillStyle = it.hovered ? 'rgba(201,250,255,.31)' : 'rgba(162,216,233,.2)';
      if (it.hovered) {
        g.shadowColor = 'rgba(201,250,255,.2)';
        g.shadowBlur = 14;
      }
    }
    g.fill();
    g.restore();
    g.save();
    g.shadowColor = 'rgba(255,255,255,.6)';
    g.shadowBlur = it.primary ? 4 : 0;
    ctx.util.icon(g, it.icon, it.cx + (it.primary ? 8 : 0), it.cy, it.iconSize, '#fff', it.primary ? 2 : 2);
    g.restore();
  },
};
