// Shared engine for the "Iridescent Film" round-2 variants (11-14). Not a style itself (render.ts only picks up
// files that start with two digits). makeFilm(config) returns a full style object; each variant file supplies its
// own palette, background, iridescence, beam and fx settings. Style 01 is untouched and does not use this.
import { hsl, mix, lighten, darken, hueOf, rgba, clamp, lerp, TAU } from '../lib/util.js';

export const hash = (a, b) => {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
};
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const LIGHT = -2.3; // world angle of the key light (up and to the left)

export function makeFilm(C) {
  const light = !!C.light;
  const ADD = light ? 'source-over' : 'lighter';
  const lOff = C.lOff ?? 0, SAT = C.sat ?? 100, SR = C.shiftRange ?? 60, FX = C.fx ?? 1, U = C.ui, PLAYER = C.player, TIER = C.tier;
  const hc = (h, l, a) => hsl(h, SAT, clamp(l + lOff, 6, 92), clamp(a, 0, 1));
  // wL: how much of a bubble's look is the normal-blend one for light water (1) rather than the additive glow one for
  // dark water (0). Styles that set lightMix cross-fade the two continuously; the rest keep their one fixed look.
  const wL = C.lightMix === undefined ? (light ? 1 : 0) : C.lightMix;
  const looks = (g, fn) => {
    if (C.lightMix === undefined) return fn(light, ADD);
    for (const [isL, a] of [[false, 1 - wL], [true, wL]]) {
      if (a < 0.002) continue;
      g.save();
      g.globalAlpha *= a;
      fn(isL, isL ? 'source-over' : 'lighter');
      g.restore();
    }
  };
  const full = C.stops.concat(C.stops.slice(0, -1).reverse().map(([p, h, l, k]) => [1 - p, h, l, k]));

  /** Conic rainbow starting at `start` (world-down for bubbles): strongest at the bottom, fading toward the top. */
  function conic(g, cx, cy, start, a, shift = 0) {
    const c = g.createConicGradient(start, cx, cy);
    for (const [p, h, l, k] of full) c.addColorStop(p, hc(h + shift, l, a * k));
    return c;
  }

  function shellColor(b, pal) {
    const hex = b.base, n = parseInt(hex.slice(1), 16);
    const lum = (0.3 * ((n >> 16) & 255) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255)) / 255;
    const h = hueOf(hex);
    const tint = b.team === 'player' ? pal.team.player : b.team === 'enemy' ? pal.team.enemy[clamp(b.tier - 1, 0, 7)] : null;
    if (!tint) return lighten(hex, 0.25);
    if (h > 150 && h < 260) return mix(tint, C.shellDeep ?? '#0b2c3a', clamp(0.62 - lum, 0, 0.6) * (C.shellDark ?? 1.1));
    return mix(lighten(hex, 0.15), tint, C.tintK ?? 0.12);
  }

  // Round 6 bubble study: four renderings with no hard inner edge (C.shell = 'A' | 'B' | 'C' | 'D').
  //   A clean shell: soft fresnel rim, nearly empty centre, one small soft window highlight
  //   B soft sphere: A + faint bounce light bottom-right and a very soft inner shade away from the light
  //   C wet film: B + drifting soft film swirls and a curved crescent highlight
  //   D dewdrop: more body, lenses the background a little, darker underside, crescent, thin crisp edge
  const SHELL = {
    A: { f: 0.15, body: 0.03, shade: 0, bounce: 0, swirl: 0, lens: 0, cres: 0 },
    B: { f: 0.16, body: 0.04, shade: 0.1, bounce: 0.22, swirl: 0, lens: 0, cres: 0 },
    C: { f: 0.17, body: 0.04, shade: 0.09, bounce: 0.18, swirl: 1, lens: 0, cres: 1 },
    D: { f: 0.2, body: 0.09, shade: 0.16, bounce: 0.14, swirl: 0, lens: 1, cres: 1, edgeW: 0.018 },
  };
  // Round 7: a rounded film/glass capsule for non-round controls and plates: edge falloff (light collects at the rim,
  // fades inward in three steps), a faint body, a soft highlight along the top. `tint` is an optional body colour.
  function glassCapsule(g, x, y, w, h, r, o = {}) {
    const a = o.alpha ?? 1, e = o.edge ?? '255,255,255';
    g.save();
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.clip();
    if (o.body) {
      g.fillStyle = o.body;
      g.fillRect(x, y, w, h);
    }
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    for (const [lw, al] of [[Math.min(16, h * 0.4), 0.07], [Math.min(8, h * 0.2), 0.1], [3, 0.16]]) {
      g.lineWidth = lw;
      g.strokeStyle = `rgba(${e},${al * a})`;
      g.stroke();
    }
    const hh = Math.min(16, h * 0.26), hi = Math.min(18, h * 0.4);
    const hg = g.createLinearGradient(0, y + 3, 0, y + 3 + hh);
    hg.addColorStop(0, `rgba(255,255,255,${0.16 * a})`);
    hg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = hg;
    g.beginPath();
    g.roundRect(x + hi, y + 3, w - 2 * hi, hh, 3);
    g.fill();
    g.restore();
    g.beginPath();
    g.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, r);
    g.lineWidth = 1.1;
    g.strokeStyle = o.stroke ?? `rgba(${e},${0.5 * a})`;
    g.stroke();
  }

  function shellFilm(g, x, y, r, o, ctx) {
    const P = SHELL[C.shell], px = ctx.px, rp = r * px, col = o.color, st = (o.strength ?? 1) * (C.shellIri ?? 1);
    const Lg = LIGHT - ctx.rot, down = Math.PI / 2 - ctx.rot, shift = (o.seed ?? 0) * SR - SR / 2;
    const ux = Math.cos(Lg), uy = Math.sin(Lg);
    const edge = mix(lighten(col, C.shell === 'D' ? 0.3 : 0.5), darken(col, 0.38), C.shell === 'D' ? smoothstep(0.45, 0.95, wL) : wL);
    const ink = wL > 0.5 ? '8,50,90' : '2,10,30';
    g.save();
    g.globalAlpha *= o.alpha ?? 1;
    if (rp < 6) {
      g.lineWidth = Math.max(1 / px, r * 0.16);
      g.strokeStyle = rgba(edge, 0.8);
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.stroke();
      g.restore();
      return;
    }
    const blob = (cx, cy, rx, ry, ang, rgb3, a) => {
      g.save();
      g.translate(cx, cy);
      g.rotate(ang);
      g.scale(1, ry / rx);
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx);
      const cs = typeof rgb3 === 'function' ? rgb3 : (al) => `rgba(${rgb3},${al})`;
      gr.addColorStop(0, cs(a));
      gr.addColorStop(0.45, cs(a * 0.42));
      gr.addColorStop(1, cs(0));
      g.fillStyle = gr;
      g.beginPath();
      g.arc(0, 0, rx, 0, TAU);
      g.fill();
      g.restore();
    };
    // a faint contact shadow ring just outside the shell, only in light water
    if (wL > 0.02) {
      const sg = g.createRadialGradient(x + r * 0.05, y + r * 0.09, 0, x + r * 0.05, y + r * 0.09, r * 1.3);
      sg.addColorStop(0, 'rgba(4,30,55,0)');
      sg.addColorStop(0.66, 'rgba(4,30,55,0)');
      sg.addColorStop(0.8, `rgba(4,30,55,${0.1 * wL})`);
      sg.addColorStop(1, 'rgba(4,30,55,0)');
      g.fillStyle = sg;
      g.beginPath();
      g.arc(x + r * 0.05, y + r * 0.09, r * 1.3, 0, TAU);
      g.fill();
    }
    g.save();
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.clip();
    // dewdrop: the background seen through the drop, slightly magnified, shifted and brightened
    // round 7: small drops stay light (body, shade and lens fade with size) so dense tanks do not turn muddy
    const bk = 0.4 + 0.6 * smoothstep(10, 70, rp) * (o.bodyK ?? 1);
    if (P.lens && rp > 16) {
      const M = g.getTransform(), cx = M.a * x + M.c * y + M.e, cy = M.b * x + M.d * y + M.f, rd = r * Math.hypot(M.a, M.b);
      const dvx = M.a * ux + M.c * uy, dvy = M.b * ux + M.d * uy, dl = Math.hypot(dvx, dvy) || 1;
      const z = 1.16, sx = cx - (dvx / dl) * rd * 0.1, sy = cy - (dvy / dl) * rd * 0.1;
      g.save();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.filter = 'brightness(1.12) saturate(1.1)';
      g.globalAlpha *= lerp(0.45, 0.32, wL) * bk;
      try {
        g.drawImage(g.canvas, sx - rd / z, sy - rd / z, (2 * rd) / z, (2 * rd) / z, cx - rd, cy - rd, 2 * rd, 2 * rd);
      } catch (e) { /* source rect outside the canvas */ }
      g.restore();
    }
    // a whisper of body colour
    const bc = wL > 0.5 ? darken(col, 0.05) : lighten(col, 0.45);
    const body = g.createRadialGradient(x - ux * r * 0.15, y - uy * r * 0.15, 0, x, y, r);
    body.addColorStop(0, rgba(bc, P.body * 0.5 * bk));
    body.addColorStop(1, rgba(bc, P.body * (1 + wL) * bk));
    g.fillStyle = body;
    g.fillRect(x - r, y - r, r * 2, r * 2);
    if (P.shade) {
      // soft shade on the side away from the light; dewdrops are also a little darker underneath
      const sh = g.createRadialGradient(x + ux * r * 0.5, y + uy * r * 0.5, 0, x + ux * r * 0.5, y + uy * r * 0.5, r * 1.7);
      sh.addColorStop(0, `rgba(${ink},0)`);
      sh.addColorStop(0.5, `rgba(${ink},0)`);
      sh.addColorStop(1, `rgba(${ink},${P.shade * (1 + 0.5 * wL + 0.5 * 4 * wL * (1 - wL)) * bk})`);
      g.fillStyle = sh;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    if (P.swirl && rp > 12) {
      // film drifting over the surface: soft elongated colour clouds, no lines
      looks(g, (isL, mode) => {
        g.globalCompositeOperation = mode;
        const hues = [190, 320, 45, 265, 160, 300], s0 = (o.seed ?? 0) * TAU;
        for (let k = 0; k < 6; k++) {
          const a = s0 + k * 1.07, d = r * (0.28 + 0.4 * hash(k, s0)), rx = r * (0.5 + 0.25 * hash(s0, k));
          blob(x + Math.cos(a) * d, y + Math.sin(a) * d, rx, rx * 0.34, a + Math.PI / 2 + 0.5 * Math.sin(k), (al) => hc(hues[k] + shift, 62, al), 0.1 * st);
        }
      });
    }
    g.restore();
    // fresnel rim: dense at the very edge, fading inward within a sliver of the radius
    const f = P.f, fr = g.createRadialGradient(x, y, r * (1 - f), x, y, r);
    const mid = 4 * wL * (1 - wL); // round 8: a little more definition halfway, where water and shell are close in tone
    const eK = (o.edgeK ?? 1) * (1 + 0.45 * mid), eA =Math.min(1, lerp(0.6, 0.62, wL) * eK);
    fr.addColorStop(0, rgba(edge, 0));
    fr.addColorStop(0.45, rgba(edge, 0.1 * eA));
    fr.addColorStop(0.7, rgba(edge, 0.3 * eA));
    fr.addColorStop(0.88, rgba(edge, 0.62 * eA));
    fr.addColorStop(1, rgba(edge, eA));
    g.fillStyle = fr;
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fill();
    // subtle thin-film colour, living only inside the rim falloff
    looks(g, (isL, mode) => {
      g.globalCompositeOperation = mode;
      g.save();
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.clip();
      if (rp > 20) g.filter = `blur(${Math.max(0.4, rp * 0.02) / px}px)`;
      for (let i = 0; i < 4; i++) {
        g.lineWidth = r * 0.045;
        g.strokeStyle = conic(g, x, y, down, 0.3 * st * Math.pow(1 - i / 4, 2.4), shift);
        g.beginPath();
        g.arc(x, y, r * (0.985 - i * 0.022), 0, TAU);
        g.stroke();
      }
      g.restore();
    });
    // thin crisp outer edge
    g.lineWidth = Math.max(0.9 / px, r * (P.edgeW ?? 0.011) * (eK > 1 ? 1.5 : 1));
    g.strokeStyle = rgba(edge, Math.min(1, (wL > 0.5 ? 0.55 : 0.5) * eK));
    g.beginPath();
    g.arc(x, y, r * 0.996, 0, TAU);
    g.stroke();
    // reflections
    if (P.bounce) blob(x - ux * r * 0.6, y - uy * r * 0.6, r * 0.26, r * 0.07, Lg + Math.PI / 2, wL > 0.5 ? '255,255,255' : '190,235,255', P.bounce);
    if (!P.cres) {
      blob(x + ux * r * 0.56, y + uy * r * 0.56, r * 0.2, r * 0.09, Lg + Math.PI / 2, '255,255,255', 0.9);
      blob(x + ux * r * 0.56, y + uy * r * 0.56, r * 0.07, r * 0.035, Lg + Math.PI / 2, '255,255,255', 1);
    } else {
      const R1 = r * 0.8, a = 0.62, th = r * (C.shell === 'D' ? 0.09 : 0.07), cu = 2 * (R1 - th) - R1 * Math.cos(a);
      const cg = g.createConicGradient(Lg - a, x, y), sp = a / Math.PI;
      cg.addColorStop(0, 'rgba(255,255,255,0)');
      cg.addColorStop(sp * 0.5, 'rgba(255,255,255,0.85)');
      cg.addColorStop(sp, 'rgba(255,255,255,0)');
      cg.addColorStop(1, 'rgba(255,255,255,0)');
      g.save();
      g.shadowColor = 'rgba(255,255,255,.8)';
      g.shadowBlur = Math.max(1, r * px * 0.04);
      g.fillStyle = cg;
      g.beginPath();
      g.arc(x, y, R1, Lg - a, Lg + a);
      g.quadraticCurveTo(x + ux * cu, y + uy * cu, x + Math.cos(Lg - a) * R1, y + Math.sin(Lg - a) * R1);
      g.closePath();
      g.fill();
      g.restore();
      blob(x + ux * r * 0.47, y + uy * r * 0.47, r * 0.06, r * 0.04, Lg + Math.PI / 2, '255,255,255', 0.9);
    }
    g.restore();
  }

  /** One soap-film bubble. o: color, alpha, strength, fill, seed, glints, solid. */
  function film(g, x, y, r, o, ctx) {
    if (C.shell && !o.legacy) return shellFilm(g, x, y, r, o, ctx);
    const px = ctx.px, rp = r * px, st = o.strength ?? 1, shift = (o.seed ?? 0) * SR - SR / 2;
    const solid = o.solid === undefined ? C.solid : o.solid;
    let col = o.color;
    const down = Math.PI / 2 - ctx.rot, Lg = LIGHT - ctx.rot;
    g.save();
    g.globalAlpha *= o.alpha ?? 1;
    const dr = o.dark === undefined ? C.darkRim : o.dark;
    if (dr && rp >= 3.2) {
      // soft contact shadow behind the shell so it separates from a light background
      const sx = x + r * 0.06, sy = y + r * 0.1;
      const sh = g.createRadialGradient(sx, sy, r * 0.55, sx, sy, r * 1.32);
      sh.addColorStop(0, `rgba(${dr.ink},${dr.shadow * 0.55})`);
      sh.addColorStop(0.7, `rgba(${dr.ink},${dr.shadow})`);
      sh.addColorStop(1, `rgba(${dr.ink},0)`);
      g.fillStyle = sh;
      g.beginPath();
      g.arc(sx, sy, r * 1.32, 0, TAU);
      g.fill();
    }
    if (solid && rp >= 3.2) {
      const a = solid.a;
      if (solid.deepen) col = mix(col, solid.deepen, solid.deepK ?? 0.3);
      const gr = g.createRadialGradient(x + Math.cos(Lg) * r * 0.4, y + Math.sin(Lg) * r * 0.4, 0, x, y, r);
      gr.addColorStop(0, rgba(lighten(col, solid.pearl ?? 0.6), a[0]));
      gr.addColorStop(0.55, rgba(col, a[1]));
      gr.addColorStop(1, rgba(darken(col, 0.42), a[2]));
      g.fillStyle = gr;
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
      g.lineWidth = Math.max(1.3 / px, r * 0.05);
      g.strokeStyle = rgba(darken(col, 0.62), 0.6);
      g.beginPath();
      g.arc(x, y, r * 0.985, 0, TAU);
      g.stroke();
    } else {
      const fa = o.fill ?? C.fill ?? [0.15, 0.25, 0.5];
      const fc = C.fillLift ? lighten(col, C.fillLift) : col;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, rgba(fc, fa[0]));
      gr.addColorStop(0.68, rgba(fc, fa[1]));
      gr.addColorStop(0.93, rgba(fc, fa[2]));
      gr.addColorStop(1, rgba(fc, fa[2] * 1.15));
      g.fillStyle = gr;
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
    }
    if (rp < 3.2) {
      g.lineWidth = Math.max(1 / px, r * 0.2);
      g.strokeStyle = wL > 0.5 ? rgba(darken(col, 0.45), 0.8) : rgba(lighten(col, 0.55), 0.7);
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.stroke();
      g.restore();
      return;
    }
    // thin-film bands, concentric near the rim
    looks(g, (isL, mode) => {
    g.globalCompositeOperation = mode;
    const bands = Math.min(C.bandsMax ?? 3, rp > 16 ? 3 : rp > 7 ? 2 : 1);
    const bk = C.bandK ?? 1;
    for (let i = 0; i < bands; i++) {
      g.lineWidth = Math.max(0.9 / px, r * (0.08 - i * 0.015) * (C.bandW ?? 1));
      g.strokeStyle = conic(g, x, y, down + i * 0.7, ((0.42 * bk) / (1 + i * 0.9)) * st, shift + i * 28);
      g.beginPath();
      g.arc(x, y, r * (0.92 - i * 0.13), 0, TAU);
      g.stroke();
    }
    g.lineWidth = r * 0.22;
    g.strokeStyle = conic(g, x, y, down, 0.13 * st * (C.bloomK ?? 1), shift);
    g.beginPath();
    g.arc(x, y, r * 0.9, 0, TAU);
    g.stroke();
    g.save();
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.clip();
    // pooled film at the bottom
    const pool = g.createRadialGradient(x - Math.cos(Lg) * r * 0.1, y + r * 0.62, 0, x, y + r * 0.45, r * 0.8);
    pool.addColorStop(0, hc(300 + shift, 70, (C.pool ?? 0.12) * st));
    pool.addColorStop(1, hc(190 + shift, 70, 0));
    g.fillStyle = pool;
    g.fillRect(x - r, y - r, r * 2, r * 2);
    // oil-slick sweep: a saturated colour gradient slid across the whole shell
    if (C.sweep && rp > 6) {
      const a = Math.PI * 0.3 - ctx.rot, c = Math.cos(a) * r, s = Math.sin(a) * r;
      const sw = g.createLinearGradient(x - c, y - s, x + c, y + s);
      const A = C.sweep * st;
      sw.addColorStop(0, hc(shift + 320, 54, A));
      sw.addColorStop(0.28, hc(shift + 40, 54, A * 0.9));
      sw.addColorStop(0.52, hc(shift + 150, 52, A * 0.35));
      sw.addColorStop(0.75, hc(shift + 195, 54, A));
      sw.addColorStop(1, hc(shift + 270, 56, A));
      g.fillStyle = sw;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    g.restore();
    });
    // crisp rim
    g.globalCompositeOperation = 'source-over';
    if (dr) {
      // fine darker rim just outside the bright one
      g.lineWidth = Math.max(1.3 / px, r * 0.05);
      g.strokeStyle = `rgba(${dr.ink},${dr.rim})`;
      g.beginPath();
      g.arc(x, y, r * 1.015, 0, TAU);
      g.stroke();
    }
    looks(g, (isL) => {
      g.globalCompositeOperation = 'source-over';
      g.lineWidth = Math.max((isL ? 1.2 : 1) / px, r * (isL ? C.rimInkW ?? 0.04 : 0.03));
      g.strokeStyle = isL ? rgba(darken(col, C.rimDarken ?? 0.5), C.rimInkA ?? 0.8) : rgba(lighten(col, 0.4), C.rimA ?? 0.62);
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.stroke();
    });
    g.lineWidth = r * 0.12;
    g.strokeStyle = rgba(col, 0.2);
    g.beginPath();
    g.arc(x, y, r * 0.9, 0, TAU);
    g.stroke();
    looks(g, (isL, mode) => {
      g.globalCompositeOperation = mode;
      g.lineWidth = Math.max((isL ? 1.3 : 1.1) / px, r * 0.024);
      g.strokeStyle = conic(g, x, y, down, 0.95 * st, shift);
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.stroke();
    });
    if (rp > 12 && o.glints) {
      g.fillStyle = wL > 0.5 ? 'rgba(255,255,255,.2)' : 'rgba(220,250,255,.12)';
      for (const q of o.glints) {
        g.beginPath();
        g.ellipse(x + q.x, y + q.y, q.rx, q.ry, q.rot, 0, TAU);
        g.fill();
      }
    }
    // inner reflection on the far side
    g.lineCap = 'round';
    g.lineWidth = Math.max(1 / px, r * 0.05);
    g.strokeStyle = `rgba(${lerp(170, 255, wL)},${lerp(235, 255, wL)},255,${lerp(0.28, 0.55, wL)})`;
    g.beginPath();
    g.arc(x, y, r * 0.78, Lg + Math.PI - 0.5, Lg + Math.PI + 0.5);
    g.stroke();
    // key light: soft crescent, crisp crescent and a tiny window
    g.globalCompositeOperation = 'source-over';
    const cw = Math.max(1.3 / px, r * 0.07);
    g.lineWidth = cw * 2.8;
    g.strokeStyle = 'rgba(255,255,255,.16)';
    g.beginPath();
    g.arc(x, y, r * 0.8, Lg - 0.5, Lg + 0.5);
    g.stroke();
    g.lineWidth = cw;
    g.strokeStyle = 'rgba(255,255,255,.95)';
    g.beginPath();
    g.arc(x, y, r * 0.8, Lg - 0.4, Lg + 0.4);
    g.stroke();
    if (rp > 9) {
      g.fillStyle = '#fff';
      g.beginPath();
      g.ellipse(x + Math.cos(Lg) * r * 0.5, y + Math.sin(Lg) * r * 0.5, r * 0.1, r * 0.05, Lg + Math.PI / 2, 0, TAU);
      g.fill();
    }
    g.restore();
  }

  function ribbonPath(g, pts) {
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
  }

  /** A torn film edge: a ragged ring with gaps and little shards at the tears. */
  function tearRing(g, cx, cy, R, seed, a, lw = 2) {
    const n = 84, pts = [];
    for (let j = 0; j <= n; j++) {
      const an = (j / n) * TAU;
      const rr = R * (1 + 0.07 * Math.sin(an * 5 + seed) + 0.05 * Math.sin(an * 11 + seed * 2) + (hash(j, seed) - 0.5) * 0.06);
      pts.push([cx + Math.cos(an) * rr, cy + Math.sin(an) * rr, an]);
    }
    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.lineWidth = lw;
    g.strokeStyle = conic(g, cx, cy, seed, a, 0);
    const ends = [];
    let pen = false;
    for (let j = 0; j <= n; j++) {
      const gap = hash(Math.floor(j / 4), seed) < 0.28;
      if (gap) {
        if (pen) {
          g.stroke();
          pen = false;
          ends.push(pts[j - 1]);
        }
        continue;
      }
      if (!pen) {
        g.beginPath();
        g.moveTo(pts[j][0], pts[j][1]);
        pen = true;
        ends.push(pts[j]);
      } else g.lineTo(pts[j][0], pts[j][1]);
    }
    if (pen) g.stroke();
    g.lineWidth = Math.max(1, lw * 0.55);
    g.strokeStyle = light ? hc(320, 60, a) : `rgba(255,255,255,${0.85 * a})`;
    for (const e of ends) {
      const an = e[2] + 0.35;
      g.beginPath();
      g.moveTo(e[0], e[1]);
      g.lineTo(e[0] + Math.cos(an) * R * 0.09, e[1] + Math.sin(an) * R * 0.09);
      g.stroke();
    }
    g.restore();
  }

  function caustics(g, w, h, r, o) {
    g.save();
    g.globalCompositeOperation = o.mode ?? ADD;
    g.lineCap = 'round';
    for (let i = 0; i < o.n; i++) {
      const y0 = r() * h * 1.1 - h * 0.05, amp = 10 + r() * 34, f = 0.004 + r() * 0.011, ph = r() * TAU;
      const hue = o.hues[i % o.hues.length], a = o.alpha * (0.4 + r() * 0.6), lw = 1 + r() * 2.2;
      g.save();
      if (i % 2) {
        g.translate(w / 2, h / 2);
        g.rotate(0.9);
        g.translate(-w / 2, -h / 2);
      }
      g.beginPath();
      for (let x = -w * 0.4; x <= w * 1.4; x += 8) {
        const y = y0 + Math.sin(x * f + ph) * amp + Math.sin(x * f * 2.7 + ph * 1.7) * amp * 0.4;
        x === -w * 0.4 ? g.moveTo(x, y) : g.lineTo(x, y);
      }
      g.lineWidth = lw * 5;
      g.strokeStyle = hsl(hue, o.sat ?? 100, o.l ?? 62, a * 0.22);
      g.stroke();
      g.lineWidth = lw;
      g.strokeStyle = hsl(hue, o.sat ?? 100, (o.l ?? 62) + 10, a);
      g.stroke();
      g.restore();
    }
    g.restore();
  }

  const sparkle = (g, x, y, s, a, col = '255,255,255') => {
    g.fillStyle = `rgba(${col},${a})`;
    g.beginPath();
    g.moveTo(x, y - s);
    g.quadraticCurveTo(x, y, x + s * 0.18, y);
    g.quadraticCurveTo(x, y, x, y + s);
    g.quadraticCurveTo(x, y, x - s * 0.18, y);
    g.quadraticCurveTo(x, y, x, y - s);
    g.moveTo(x - s * 1.6, y);
    g.quadraticCurveTo(x, y, x, y - s * 0.16);
    g.quadraticCurveTo(x, y, x + s * 1.6, y);
    g.quadraticCurveTo(x, y, x, y + s * 0.16);
    g.quadraticCurveTo(x, y, x - s * 1.6, y);
    g.fill();
  };

  return {
    shellFilm,
    id: C.id,
    name: C.name,
    blurb: C.blurb,
    hitFx: true,
    fonts: { display: 'Lato, sans-serif', ui: 'Lato, sans-serif', displayWeight: C.titleWeight ?? 300 },
    palette: { bg: C.ink, text: U.text, accent: U.accent, team: { player: PLAYER, enemy: TIER }, swatches: C.swatches },

    background(g, d, ctx) {
      const { w, h } = ctx, B = C.bg;
      if (B.radial) {
        // light centre falling off to dark edges; in the gameplay panel the centre is the arena centre
        const R = B.radial, game = ctx.panel === 'game';
        const cx = game ? R.gameCx ?? w / 2 : w / 2, cy = game ? R.gameCy ?? h / 2 : h / 2;
        const rx = w * (R.rx ?? 0.48), ry = h * (R.ry ?? 0.85);
        g.fillStyle = R.stops[R.stops.length - 1][1];
        g.fillRect(0, 0, w, h);
        g.save();
        g.translate(cx, cy);
        g.scale(rx, ry);
        const rg = g.createRadialGradient(0, 0, 0, 0, 0, 1);
        for (const [p, c] of R.stops) rg.addColorStop(p, c);
        g.fillStyle = rg;
        g.fillRect(-cx / rx, -cy / ry, w / rx, h / ry);
        g.restore();
      } else {
        const gr = g.createLinearGradient(0, 0, 0, h);
        for (const [p, c] of B.stops) gr.addColorStop(p, c);
        g.fillStyle = gr;
        g.fillRect(0, 0, w, h);
      }
      const overlay = (mode, aScale) => {
      g.save();
      g.globalAlpha = aScale;
      g.globalCompositeOperation = mode;
      const bloom =g.createRadialGradient(w * 0.2, -h * 0.1, 0, w * 0.2, -h * 0.1, Math.max(w, h) * 0.95);
      bloom.addColorStop(0, B.bloom);
      bloom.addColorStop(1, B.bloom.replace(/[\d.]+\)$/, '0)'));
      g.fillStyle = bloom;
      g.fillRect(0, 0, w, h);
      g.save();
      g.rotate(0.38);
      for (let i = 0; i < 4; i++) {
        const sx = (i - 0.5) * w * 0.34, sw = w * (0.12 + 0.05 * (i % 2));
        const sh = g.createLinearGradient(sx, 0, sx + sw, 0);
        sh.addColorStop(0, `rgba(${B.ray},0)`);
        sh.addColorStop(0.5, `rgba(${B.ray},${B.rayA})`);
        sh.addColorStop(1, `rgba(${B.ray},0)`);
        g.fillStyle = sh;
        g.fillRect(sx, -h * 0.2, sw, h * 1.4);
      }
      g.restore();
      const r = ctx.rng(d.kind.length * 13 + Math.round(w));
      if (B.caustic) caustics(g, w, h, r, { ...B.caustic, n: Math.round(B.caustic.n * clamp((w * h) / 400000, 0.45, 1.6)) });
      // out-of-focus bubbles: bigger ones softer, each a faint ring of film colour
      const n = Math.round(clamp((w * h) / 52000, 4, 22));
      for (let i = 0; i < n; i++) {
        const rad = 14 + Math.pow(r(), 2.2) * Math.min(120, w * 0.2), x = r() * w, y = r() * h;
        const blur = 1.5 + (rad / 120) * 9;
        const hue = B.bokeh[i % B.bokeh.length];
        g.filter = `blur(${blur.toFixed(1)}px)`;
        const bk = g.createRadialGradient(x, y, 0, x, y, rad);
        const bl = B.bokehL ?? 65, ba = B.bokehA ?? 1;
        bk.addColorStop(0, hsl(hue, 80, bl, 0.015 * ba));
        bk.addColorStop(0.75, hsl(hue, 80, bl, 0.035 * ba));
        bk.addColorStop(0.96, hsl(hue, 90, bl + 7, 0.13 * ba));
        bk.addColorStop(1, hsl(hue, 90, bl + 7, 0));
        g.fillStyle = bk;
        g.beginPath();
        g.arc(x, y, rad, 0, TAU);
        g.fill();
        g.filter = 'none';
        g.fillStyle = `rgba(255,255,255,${B.bokehGlint ?? 0.05})`;
        g.beginPath();
        g.ellipse(x - rad * 0.38, y - rad * 0.4, rad * 0.14, rad * 0.07, -0.7, 0, TAU);
        g.fill();
      }
      for (let i = 0; i < (w * h) / 14000; i++) {
        g.fillStyle = `rgba(${B.speck},${(0.05 + r() * 0.12) * (B.speckA ?? 1)})`;
        g.beginPath();
        g.arc(r() * w, r() * h, 0.6 + r() * 1.4, 0, TAU);
        g.fill();
      }
      if (B.glints) {
        // sun glints on the water
        const gn = Math.round(clamp((w * h) / 42000, 3, 22));
        for (let i = 0; i < gn; i++) {
          const x = r() * w, y = r() * h * 0.8, s = 4 + r() * 11;
          const gk = B.glints === true ? 1 : B.glints;
          sparkle(g, x, y, s, (0.55 + r() * 0.4) * gk);
          g.fillStyle = `rgba(255,255,255,${0.14 * gk})`;
          g.beginPath();
          g.arc(x, y, s * 1.5, 0, TAU);
          g.fill();
        }
      }
      g.restore();
      };
      if (C.bgBlend === undefined) overlay(light ? 'source-over' : 'lighter', 1);
      else {
        // cross-fade between the additive (dark water) and the normal (light water) look of the light layers
        if (C.bgBlend < 1) overlay('lighter', 1 - C.bgBlend);
        if (C.bgBlend > 0) overlay('source-over', C.bgBlend);
      }
      const vg =g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) * 0.62);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, B.vignette);
      g.fillStyle = vg;
      g.fillRect(0, 0, w, h);
    },

    arena(g, a, ctx) {
      g.save();
      const inner = g.createRadialGradient(a.cx, a.cy, a.r * 0.8, a.cx, a.cy, a.r);
      inner.addColorStop(0, C.arena.glow0);
      inner.addColorStop(1, C.arena.glow1);
      g.fillStyle = inner;
      g.beginPath();
      g.arc(a.cx, a.cy, a.r, 0, TAU);
      g.fill();
      g.globalCompositeOperation = ADD;
      g.lineWidth = 2.4;
      g.strokeStyle = conic(g, a.cx, a.cy, 0.9, C.arena.a, 0);
      g.beginPath();
      g.arc(a.cx, a.cy, a.r, 0, TAU);
      g.stroke();
      g.lineWidth = 12;
      g.strokeStyle = conic(g, a.cx, a.cy, 0.9, 0.07, 0);
      g.beginPath();
      g.arc(a.cx, a.cy, a.r - 6, 0, TAU);
      g.stroke();
      g.globalCompositeOperation = 'source-over';
      g.lineWidth = 1;
      g.strokeStyle = C.arena.inner;
      g.beginPath();
      g.arc(a.cx, a.cy, a.r - 22, 0, TAU);
      g.stroke();
      g.restore();
    },

    tankUnder(g, t, ctx) {
      const tint = t.team === 'player' ? PLAYER : TIER[clamp(t.tier - 1, 0, 7)];
      const R = t.extent * 1.2;
      g.save();
      if (C.darkRim) {
        // soft dark halo behind the whole tank
        const dg = g.createRadialGradient(0, 0, 0, 0, 0, R * 1.15);
        dg.addColorStop(0, `rgba(${C.darkRim.ink},${C.darkRim.halo})`);
        dg.addColorStop(0.65, `rgba(${C.darkRim.ink},${C.darkRim.halo * 0.6})`);
        dg.addColorStop(1, `rgba(${C.darkRim.ink},0)`);
        g.fillStyle = dg;
        g.beginPath();
        g.arc(0, 0, R * 1.15, 0, TAU);
        g.fill();
      }
      g.globalCompositeOperation = light ? 'source-over' : 'lighter';
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, R);
      gr.addColorStop(0, rgba(tint, C.halo ?? 0.09));
      gr.addColorStop(0.6, rgba(tint, (C.halo ?? 0.09) * 0.5));
      gr.addColorStop(1, rgba(tint, 0));
      g.fillStyle = gr;
      g.beginPath();
      g.arc(0, 0, R, 0, TAU);
      g.fill();
      g.restore();
    },

    bubble(g, b, ctx) {
      if (b.kind === 'free') {
        const a = 0.25 + 0.5 * (b.depth ?? 0.5);
        film(g, b.x, b.y, b.r, { color: C.freeColor, alpha: a, strength: C.stFree ?? 0.7, fill: C.freeFill ?? [0.02, 0.05, 0.2], seed: hash(b.x, b.y), solid: false }, ctx);
        return;
      }
      const color = shellColor(b, ctx.palette);
      const strength = b.kind === 'debris' ? C.stDebris ?? 1.3 : C.st ?? 1.35;
      const m = b.motion;
      if (m) {
        // motion streak behind a bubble that was blown off, then stretch it along its flight
        const ang = Math.atan2(m.y, m.x), r = b.r;
        g.save();
        g.globalCompositeOperation = ADD;
        const L = Math.min(m.len, r * 5.5), tx = b.x - m.x * L, ty = b.y - m.y * L;
        const sg = g.createLinearGradient(tx, ty, b.x, b.y);
        sg.addColorStop(0, rgba(color, 0));
        sg.addColorStop(1, rgba(light ? darken(color, 0.2) : lighten(color, 0.3), 0.26 * (b.alpha ?? 1)));
        g.fillStyle = sg;
        g.beginPath();
        g.moveTo(tx, ty);
        g.quadraticCurveTo(b.x - m.x * L * 0.4 - m.y * r * 1.0, b.y - m.y * L * 0.4 + m.x * r * 1.0, b.x - m.y * r * 0.95, b.y + m.x * r * 0.95);
        g.lineTo(b.x + m.y * r * 0.95, b.y - m.x * r * 0.95);
        g.quadraticCurveTo(b.x - m.x * L * 0.4 + m.y * r * 1.0, b.y - m.y * L * 0.4 - m.x * r * 1.0, tx, ty);
        g.closePath();
        g.fill();
        g.lineWidth = Math.max(0.9, r * 0.06);
        g.lineCap = 'round';
        for (const o of [-0.6, 0.6]) {
          g.strokeStyle = hc(o > 0 ? 190 : 320, 72, 0.45 * (b.alpha ?? 1));
          g.beginPath();
          g.moveTo(b.x - m.x * L * 0.7 - m.y * r * o * 0.6, b.y - m.y * L * 0.7 + m.x * r * o * 0.6);
          g.lineTo(b.x - m.x * r * 1.3 - m.y * r * o, b.y - m.y * r * 1.3 + m.x * r * o);
          g.stroke();
        }
        g.restore();
        g.save();
        g.translate(b.x, b.y);
        g.rotate(ang);
        g.scale(1.16, 0.9);
        film(g, 0, 0, r, { color, alpha: b.alpha ?? 1, strength, seed: hash(b.x, b.y), glints: b.glints, edgeK: 1.7, bodyK: 1.8 }, { ...ctx, rot: ctx.rot + ang });
        g.restore();
        return;
      }
      film(g, b.x, b.y, b.r, { color, alpha: (b.alpha ?? 1) * (b.kind === 'debris' ? 0.95 : 1), strength, seed: hash(b.x, b.y), glints: b.glints, edgeK: b.kind === 'debris' ? 1.7 : 1, bodyK: b.kind === 'debris' ? 1.8 : 1 }, ctx);
    },

    pickup(g, p, ctx) {
      g.save();
      g.globalCompositeOperation = light ? 'source-over' : 'lighter';
      const gl = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 3.2);
      gl.addColorStop(0, rgba(p.color, light ? 0.35 : 0.25));
      gl.addColorStop(1, rgba(p.color, 0));
      g.fillStyle = gl;
      g.beginPath();
      g.arc(p.x, p.y, p.r * 3.2, 0, TAU);
      g.fill();
      g.restore();
      const pc = light ? darken(p.color, 0.25) : p.color;
      const ps = C.pickupSolid ?? 0;
      if (ps) {
        // a coloured body and a dark edge so pickups stay clear on light water
        g.fillStyle = rgba(darken(p.color, 0.12), 0.62 * ps);
        g.beginPath();
        g.arc(p.x, p.y, p.r * 1.25, 0, TAU);
        g.fill();
      }
      film(g, p.x, p.y, p.r * 1.25, { color: pc, fill: [0.16, 0.22, 0.5], strength: 1.1, seed: hash(p.x, p.y), legacy: true }, ctx);
      if (ps) {
        g.lineWidth = Math.max(1.4, p.r * 0.13);
        g.strokeStyle = `rgba(4,34,56,${0.8 * ps})`;
        g.beginPath();
        g.arc(p.x, p.y, p.r * 1.27, 0, TAU);
        g.stroke();
      }
      g.save();
      g.fillStyle = rgba(light ? '#ffffff' : lighten(p.color, 0.6), 0.9);
      g.beginPath();
      g.arc(p.x, p.y, p.r * 0.28, 0, TAU);
      g.fill();
      g.restore();
    },

    projectile(g, p, ctx) {
      const big = p.kind === 'big';
      const tr = p.trail ?? [];
      const col = light ? darken(p.color, 0.15) : p.color;
      g.save();
      g.globalCompositeOperation = ADD;
      if (tr.length > 1) {
        const pts = tr.concat([{ x: p.x, y: p.y, r: p.r * 0.9, a: 1 }]);
        const k = big ? 1.05 : 0.8;
        const top = pts.map((t) => [t.x - Math.sin(p.angle) * t.r * k, t.y + Math.cos(p.angle) * t.r * k]);
        const bot = pts.map((t) => [t.x + Math.sin(p.angle) * t.r * k, t.y - Math.cos(p.angle) * t.r * k]).reverse();
        const t0 = tr[0], gr = g.createLinearGradient(t0.x, t0.y, p.x, p.y);
        gr.addColorStop(0, rgba(col, 0));
        gr.addColorStop(1, rgba(col, (big ? 0.5 : 0.3) * (C.trailK ?? 1)));
        g.fillStyle = gr;
        ribbonPath(g, top.concat(bot));
        g.closePath();
        g.fill();
        const rb = g.createLinearGradient(t0.x, t0.y, p.x, p.y);
        rb.addColorStop(0, 'rgba(255,255,255,0)');
        rb.addColorStop(0.3, hc(188, 70, 0.5));
        rb.addColorStop(0.6, hc(48, 70, 0.55));
        rb.addColorStop(1, hc(322, 75, 0.85));
        g.strokeStyle = rb;
        g.lineWidth = Math.max(1 / ctx.px, p.r * 0.07);
        ribbonPath(g, top);
        g.stroke();
        ribbonPath(g, bot.slice().reverse());
        g.stroke();
        if (big) {
          for (let i = 2; i < tr.length; i += 3) {
            const t = tr[i];
            film(g, t.x, t.y + (i % 2 ? 6 : -6), t.r * 0.28, { color: col, alpha: t.a, strength: 1.2, fill: [0.05, 0.1, 0.35], seed: i / 10, solid: false, legacy: true }, ctx);
          }
        }
      }
      const gl = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * (big ? 3.2 : 2.6));
      gl.addColorStop(0, rgba(col, 0.5 * (C.trailK ?? 1)));
      gl.addColorStop(1, rgba(col, 0));
      g.fillStyle = gl;
      g.beginPath();
      g.arc(p.x, p.y, p.r * (big ? 3.2 : 2.6), 0, TAU);
      g.fill();
      g.restore();
      const po = C.projOutline ?? 0;
      if (po) {
        g.fillStyle = rgba(darken(col, 0.1), 0.75 * po);
        g.beginPath();
        g.arc(p.x, p.y, p.r * 1.02, 0, TAU);
        g.fill();
      }
      if (C.shell && big) {
        // a heavy shot: a big dewdrop that wobbles as it flies
        const wb = Math.sin((ctx.t ?? 0) * 9) * 0.07;
        g.save();
        g.translate(p.x, p.y);
        g.rotate(p.angle);
        g.scale(1 + wb, 1 - wb);
        g.rotate(-p.angle);
        shellFilm(g, 0, 0, p.r, { color: col, strength: 1.7, seed: 0.3, bodyK: 1.4 }, ctx);
        g.restore();
      } else film(g, p.x, p.y, p.r, { color: col, fill: [0.34, 0.4, 0.62], strength: big ? 1.7 : 1.3, seed: 0.3, solid: false }, ctx);
      if (po) {
        g.lineWidth = Math.max(1.4, p.r * 0.14);
        g.strokeStyle = `rgba(4,30,52,${0.8 * po})`;
        g.beginPath();
        g.arc(p.x, p.y, p.r * 1.05, 0, TAU);
        g.stroke();
      }
      g.save();
      g.globalCompositeOperation = 'lighter';
      const core = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 0.6);
      core.addColorStop(0, 'rgba(255,240,248,.9)');
      core.addColorStop(1, rgba(col, 0));
      g.fillStyle = core;
      g.beginPath();
      g.arc(p.x, p.y, p.r * 0.6, 0, TAU);
      g.fill();
      g.restore();
    },

    beam(g, b, ctx) {
      // round 7 (dewdrop): subtle colour, a bright core and a soft pale film sheath that wobbles
      const cfg = C.shell ? { ...C.beam, sa: C.beam.sa * 0.5, membrane: C.beam.membrane * 0.5, halo: C.beam.halo * 1.15, wob: C.beam.wob * 1.25, core: 1 } : C.beam;
      const dx = b.x1 - b.x0, dy = b.y1 - b.y0, len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
      const W = b.width, t = b.t, N = 110;
      const centre = [], half = [];
      for (let i = 0; i <= N; i++) {
        const u = i / N, env = Math.pow(Math.sin(Math.PI * clamp(u)), 0.35);
        const wob = (Math.sin(u * 13 + t * 3.1) * 0.12 + Math.sin(u * 5.2 - t * 2.1) * 0.1) * W * (0.25 + 0.75 * env) * cfg.wob;
        const h = (W / 2) * (0.78 + 0.16 * Math.sin(u * 9 + t * 2.4) + 0.07 * Math.sin(u * 23 - t)) * (0.7 + 0.3 * Math.min(1, u * 5));
        centre.push([b.x0 + dx * u + nx * wob, b.y0 + dy * u + ny * wob]);
        half.push(h);
      }
      const at = (i, o) => [centre[i][0] + nx * o, centre[i][1] + ny * o];
      const top = half.map((h, i) => at(i, h)), bot = half.map((h, i) => at(i, -h));
      const rainbow = (a, ph = 0) => {
        const gr = g.createLinearGradient(b.x0, b.y0, b.x1, b.y1);
        [322, 268, 190, 150, 48, 322].forEach((h, i) => gr.addColorStop(clamp((i / 5 + ph) % 1.0001, 0, 1), hc(h, 70, a)));
        return gr;
      };
      const col = light ? darken(b.color, 0.2) : b.color;
      g.save();
      g.lineJoin = 'round';
      g.lineCap = 'round';
      if (light) {
        // dark hairline so the beam reads on a bright background
        g.lineWidth = W * 0.9;
        g.strokeStyle = 'rgba(8,52,76,.1)';
        ribbonPath(g, centre);
        g.stroke();
      }
      g.globalCompositeOperation = ADD;
      for (const [k, a] of [[2.4, 0.05], [1.8, 0.08], [1.35, 0.1]]) {
        const pts = top.map((p, i) => [centre[i][0] + (p[0] - centre[i][0]) * k, centre[i][1] + (p[1] - centre[i][1]) * k]);
        const pb = bot.map((p, i) => [centre[i][0] + (p[0] - centre[i][0]) * k, centre[i][1] + (p[1] - centre[i][1]) * k]).reverse();
        ribbonPath(g, pts.concat(pb));
        g.closePath();
        g.fillStyle = rgba(col, a * cfg.halo);
        g.fill();
      }
      // the film membrane itself
      ribbonPath(g, top.concat(bot.slice().reverse()));
      g.closePath();
      g.fillStyle = rainbow(cfg.membrane);
      g.fill();
      g.globalCompositeOperation = cfg.opaque ? 'source-over' : ADD;
      g.fillStyle = rgba(col, cfg.tint);
      g.fill();
      g.globalCompositeOperation = ADD;
      // twisting strands (a helix that can pinch through a lens and fan out into spectral strands)
      const S = cfg.strands, n = S.length;
      const off = (k, i) => {
        const u = i / N, ph = (k / n) * TAU, ang = u * cfg.twist + t * cfg.speed + ph;
        let o = Math.sin(ang) * half[i] * cfg.amp, d = Math.cos(ang);
        if (cfg.split) {
          const pinch = 1 - 0.9 * smoothstep(cfg.lens - 0.24, cfg.lens, u);
          const s = smoothstep(cfg.lens, cfg.lens + 0.2, u);
          const dir = (k - (n - 1) / 2) / ((n - 1) / 2 || 1);
          const fan = dir * half[i] * cfg.split * clamp((u - cfg.lens) / (1 - cfg.lens), 0, 1) + Math.sin(u * 18 + k + t * 2) * W * 0.03 * s;
          o = o * pinch * (1 - s) + fan * s;
          d = lerp(d, 0.85, s);
        }
        return [o, d];
      };
      for (let pass = 0; pass < 2; pass++) {
        g.globalCompositeOperation = cfg.over ? 'source-over' : ADD;
        for (let k = 0; k < n; k++) {
          const st = S[k];
          let prev = off(k, 0);
          for (let i = 1; i <= N; i++) {
            const cur = off(k, i), di = (cur[1] + 1) / 2;
            if ((pass === 0) === di < 0.5) {
              const p0 = at(i - 1, prev[0]), p1 = at(i, cur[0]);
              const wgt = cfg.sw * (0.55 + 0.9 * di);
              if (pass === 1) {
                g.lineWidth = wgt * 3.4;
                g.strokeStyle = hc(st.hue, st.l, 0.1 * cfg.sa * Math.min(1, 3 / n));
                g.beginPath();
                g.moveTo(p0[0], p0[1]);
                g.lineTo(p1[0], p1[1]);
                g.stroke();
              }
              g.lineWidth = wgt;
              g.strokeStyle = hc(st.hue, st.l, (0.4 + 0.6 * di) * cfg.sa);
              g.beginPath();
              g.moveTo(p0[0], p0[1]);
              g.lineTo(p1[0], p1[1]);
              g.stroke();
            }
            prev = cur;
          }
        }
        g.globalCompositeOperation = ADD;
        if (pass === 0) {
          // membrane edges and interference fringes sit between back and front strands
          for (const edge of [top, bot]) {
            if (C.shell) {
              // sheath: soft pale falloff inward from each edge, then a thin bright rim
              g.save();
              g.globalCompositeOperation = 'source-over';
              g.lineJoin = 'round';
              for (const [lw, al] of [[W * 0.2, 0.06], [W * 0.1, 0.1], [3, 0.2]]) {
                g.lineWidth = lw;
                g.strokeStyle = `rgba(255,255,255,${al})`;
                ribbonPath(g, edge);
                g.stroke();
              }
              g.lineWidth = 1.4;
              g.strokeStyle = light ? 'rgba(8,60,90,.45)' : 'rgba(210,240,255,.7)';
              ribbonPath(g, edge);
              g.stroke();
              g.restore();
              continue;
            }
            g.lineWidth = 5;
            g.strokeStyle = rainbow(0.14 * cfg.membrane * 3, 0.1);
            ribbonPath(g, edge);
            g.stroke();
            g.lineWidth = 1.5;
            g.strokeStyle = rainbow(light ? 0.9 : 0.95, 0.05);
            ribbonPath(g, edge);
            g.stroke();
          }
        }
      }
      // refraction lens where the strands split
      if (cfg.split) {
        const li = Math.round(cfg.lens * N), c = centre[li], ang = Math.atan2(uy, ux);
        const lg = g.createRadialGradient(c[0], c[1], 0, c[0], c[1], W * 0.9);
        lg.addColorStop(0, 'rgba(255,255,255,.55)');
        lg.addColorStop(0.35, rgba(col, 0.25));
        lg.addColorStop(1, rgba(col, 0));
        g.fillStyle = lg;
        g.beginPath();
        g.arc(c[0], c[1], W * 0.9, 0, TAU);
        g.fill();
        g.lineWidth = 2;
        g.strokeStyle = conic(g, c[0], c[1], 0.5 + t, 0.95, 0);
        g.beginPath();
        g.ellipse(c[0], c[1], W * 0.13, W * 0.8, ang, 0, TAU);
        g.stroke();
        g.lineWidth = 1;
        g.strokeStyle = conic(g, c[0], c[1], 2.6 - t, 0.6, 90);
        g.beginPath();
        g.ellipse(c[0], c[1], W * 0.22, W * 0.98, ang, 0, TAU);
        g.stroke();
      }
      // hot core
      if (light) {
        g.lineWidth = W * 0.16;
        g.strokeStyle = 'rgba(10,60,90,.35)';
        ribbonPath(g, centre);
        g.stroke();
      }
      g.lineWidth = W * 0.26;
      g.strokeStyle = rgba(col, 0.12 * cfg.halo);
      ribbonPath(g, centre);
      g.stroke();
      g.globalCompositeOperation = 'source-over';
      g.lineWidth = W * 0.07;
      g.strokeStyle = `rgba(255,248,252,${cfg.core})`;
      ribbonPath(g, centre);
      g.stroke();
      // window glints along the upper edge
      g.lineWidth = 1.6;
      g.strokeStyle = 'rgba(255,255,255,.85)';
      for (const [a0, a1] of [[0.1, 0.24], [0.42, 0.52], [0.72, 0.78]]) {
        const seg = [];
        for (let i = Math.round(a0 * N); i < Math.round(a1 * N); i++) seg.push(at(i, half[i] * 0.65));
        ribbonPath(g, seg);
        g.stroke();
      }
      // muzzle bloom
      g.globalCompositeOperation = 'lighter';
      const mb = g.createRadialGradient(b.x0, b.y0, 0, b.x0, b.y0, W * 1.5);
      mb.addColorStop(0, 'rgba(255,235,248,.8)');
      mb.addColorStop(1, rgba(col, 0));
      g.fillStyle = mb;
      g.beginPath();
      g.arc(b.x0, b.y0, W * 1.5, 0, TAU);
      g.fill();
      g.restore();
      // bubbles trapped in the beam
      const r = ctx.rng(5);
      for (let i = 0; i < cfg.beads; i++) {
        const u = r(), o = (r() - 0.5) * W * 1.3, s = 2 + r() * 3.4, j = Math.round(u * N), p = at(j, o);
        film(g, p[0], p[1], s, { color: col, alpha: 0.9, strength: 1.4, fill: [0.1, 0.18, 0.4], seed: r(), solid: false, legacy: true }, { ...ctx, px: 3 });
      }
    },

    impact(g, i, ctx) {
      const k = i.age, fade = Math.pow(1 - k, 1.1), col0 = light ? darken(i.color, 0.1) : i.color;
      const col = C.shell && wL > 0 ? mix(col0, '#cdeef7', 0.62 * wL) : col0;
      g.save();
      g.globalCompositeOperation = ADD;
      // round 8: in the light world the colour of the flash is only a hint over pale aqua/white light
      const iK = C.shell ? 1 - 0.78 * wL : 1;
      const ring = (rad, lw, a, start, shift = 0) => {
        g.lineWidth = lw;
        if (iK < 1) {
          g.strokeStyle = `rgba(238,251,255,${Math.min(1, a * 0.85 * wL)})`;
          g.beginPath();
          g.arc(i.x, i.y, rad, 0, TAU);
          g.stroke();
        }
        g.strokeStyle = conic(g, i.x, i.y, start, a * iK, shift);
        g.beginPath();
        g.arc(i.x, i.y, rad, 0, TAU);
        g.stroke();
      };
      if (i.kind === 'beam') {
        const ang = i.angle;
        for (let n = 0; n < 4; n++) {
          const rad = i.r * (0.25 + 0.22 * n + k * 0.3);
          g.save();
          g.translate(i.x, i.y);
          g.rotate(ang);
          g.scale(0.55, 1);
          g.lineWidth = (2.6 - n * 0.4) * FX;
          g.strokeStyle = conic(g, 0, 0, n * 0.8, (0.85 - n * 0.16) * fade + 0.1, n * 30);
          g.beginPath();
          g.arc(0, 0, rad, 0, TAU);
          g.stroke();
          g.restore();
        }
        const core = g.createRadialGradient(i.x, i.y, 0, i.x, i.y, i.r * 0.75);
        core.addColorStop(0, 'rgba(255,245,252,1)');
        core.addColorStop(0.3, rgba(col, 0.6));
        core.addColorStop(1, rgba(col, 0));
        g.fillStyle = core;
        g.beginPath();
        g.arc(i.x, i.y, i.r * 0.75, 0, TAU);
        g.fill();
        if (FX > 1.2) {
          // prism spokes: the beam splits into its colours on the way out
          for (let n = 0; n < 9; n++) {
            const a = ang + Math.PI + (n - 4) * 0.3, l1 = i.r * (0.8 + 0.2 * ((n * 7) % 3));
            g.strokeStyle = hc(n * 42 + 300, 66, 0.85);
            g.lineWidth = 2.2;
            g.beginPath();
            g.moveTo(i.x + Math.cos(a) * i.r * 0.2, i.y + Math.sin(a) * i.r * 0.2);
            g.lineTo(i.x + Math.cos(a) * l1, i.y + Math.sin(a) * l1);
            g.stroke();
          }
        }
        g.strokeStyle = 'rgba(255,255,255,.75)';
        g.lineWidth = 1.3;
        for (let n = 0; n < 9; n++) {
          const a = ang + Math.PI + (n - 4) * 0.34, l0 = i.r * 0.3, l1 = i.r * (0.62 + 0.18 * ((n * 7) % 3));
          g.beginPath();
          g.moveTo(i.x + Math.cos(a) * l0, i.y + Math.sin(a) * l0);
          g.lineTo(i.x + Math.cos(a) * l1, i.y + Math.sin(a) * l1);
          g.stroke();
        }
        tearRing(g, i.x, i.y, i.r * 0.7, 3, (0.8 * fade + 0.1) * (C.shell ? 1 - 0.7 * wL : 1), 1.8);
        g.restore();
        return;
      }
      const big = i.kind === 'burst', R = i.r;
      // outer bloom, then a white-hot flash
      const bl = g.createRadialGradient(i.x, i.y, 0, i.x, i.y, R * 1.5);
      bl.addColorStop(0, rgba(col, 0.4 * fade * FX * (C.shell ? 1 + 0.7 * wL : 1)));
      bl.addColorStop(1, rgba(col, 0));
      g.fillStyle = bl;
      g.beginPath();
      g.arc(i.x, i.y, R * 1.5, 0, TAU);
      g.fill();
      const fr = R * (0.55 + k * 0.6);
      const flash = g.createRadialGradient(i.x, i.y, 0, i.x, i.y, fr);
      flash.addColorStop(0, `rgba(255,255,255,${fade})`);
      flash.addColorStop(0.2, `rgba(255,248,252,${0.9 * fade})`);
      flash.addColorStop(0.5, rgba(col, 0.6 * fade));
      flash.addColorStop(1, rgba(col, 0));
      g.fillStyle = flash;
      g.beginPath();
      g.arc(i.x, i.y, fr, 0, TAU);
      g.fill();
      // starburst spikes
      const spikes = big ? 12 : 9;
      g.fillStyle = `rgba(255,255,255,${0.9 * fade})`;
      for (let n = 0; n < spikes; n++) {
        const a = (n / spikes) * TAU + 0.2 + k * 0.4, L = R * (0.7 + 0.45 * ((n * 7) % 3) / 2) * (1 - k * 0.45) * (0.85 + 0.15 * FX);
        g.beginPath();
        g.moveTo(i.x + Math.cos(a) * R * 0.08, i.y + Math.sin(a) * R * 0.08);
        g.lineTo(i.x + Math.cos(a + 0.07) * L * 0.2, i.y + Math.sin(a + 0.07) * L * 0.2);
        g.lineTo(i.x + Math.cos(a) * L, i.y + Math.sin(a) * L);
        g.lineTo(i.x + Math.cos(a - 0.07) * L * 0.2, i.y + Math.sin(a - 0.07) * L * 0.2);
        g.closePath();
        g.fill();
      }
      ring(R * (0.3 + k * 0.85), (big ? 3.6 : 3) * FX, Math.min(1, 0.95 * fade * FX), 0.4);
      ring(R * (0.18 + k * 0.5), 2 * FX, 0.7 * fade, 1.7, 40);
      if (big) ring(R * (0.5 + k * 0.95), 1.6 * FX, 0.55 * fade, 2.9, 80);
      if (k > 0.25 || big) tearRing(g, i.x, i.y, R * (0.42 + k * 0.5), 4 + Math.round(k * 5), Math.min(1, (0.55 + 0.45 * FX) * fade + 0.2) * (iK < 1 ? 0.15 + 0.35 * iK : 1), 2.2 * FX);
      if (FX > 1.2) {
        g.globalAlpha *= iK < 1 ? 0.3 + 0.7 * iK : 1;
        // prismatic shards flung out of the flash
        for (let n = 0; n < (big ? 18 : 12); n++) {
          const a = (n / (big ? 18 : 12)) * TAU + 0.5, d0 = R * (0.35 + k * 0.7), d1 = d0 + R * (0.12 + 0.1 * ((n * 5) % 3));
          g.strokeStyle = hc(n * 38, 66, 0.9 * fade + 0.1);
          g.lineWidth = 2.2;
          g.beginPath();
          g.moveTo(i.x + Math.cos(a) * d0, i.y + Math.sin(a) * d0);
          g.lineTo(i.x + Math.cos(a) * d1, i.y + Math.sin(a) * d1);
          g.stroke();
        }
      }
      g.restore();
    },

    particle(g, p, ctx) {
      const h = hash(p.x, p.y), hue = C.pHues[Math.floor(h * C.pHues.length)];
      const tw = 0.6 + 0.4 * Math.sin(h * 40 + p.age * 9);
      g.save();
      g.globalAlpha *= p.alpha;
      const R = p.r * 2.1;
      g.globalCompositeOperation = ADD;
      const gl = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, R * 2.6);
      gl.addColorStop(0, hc(hue, 72, (light ? 0.35 : 0.5) * tw * FX));
      gl.addColorStop(1, hc(hue, 72, 0));
      g.fillStyle = gl;
      g.beginPath();
      g.arc(p.x, p.y, R * 2.6, 0, TAU);
      g.fill();
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = light ? 'rgba(255,255,255,.35)' : hc(hue, 70, 0.12);
      g.beginPath();
      g.arc(p.x, p.y, R, 0, TAU);
      g.fill();
      g.lineWidth = 1.1;
      g.strokeStyle = hc(hue, 74, 0.95);
      g.stroke();
      g.strokeStyle = hc(hue + 120, 70, 0.7);
      g.beginPath();
      g.arc(p.x, p.y, R * 0.8, 0.6, 1.9);
      g.stroke();
      g.fillStyle = `rgba(255,255,255,${0.75 + 0.25 * tw})`;
      g.beginPath();
      g.arc(p.x - R * 0.32, p.y - R * 0.32, Math.max(0.7, R * 0.3), 0, TAU);
      g.fill();
      if (p.r > 1.9) sparkle(g, p.x + R * 0.9, p.y - R * 0.9, R * 1.1, 0.7 * tw);
      g.restore();
    },

    pop(g, p, ctx) {
      const k = p.age, fade = 1 - k, base = Math.max(p.r, 11);
      g.save();
      g.globalCompositeOperation = ADD;
      const R = base * (1.1 + k * 1.8);
      if (p.tear) {
        const fl = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, R * 1.3);
        fl.addColorStop(0, `rgba(255,255,255,${0.75 * fade})`);
        fl.addColorStop(0.5, hc(190, 70, 0.25 * fade));
        fl.addColorStop(1, hc(190, 70, 0));
        g.fillStyle = fl;
        g.beginPath();
        g.arc(p.x, p.y, R * 1.3, 0, TAU);
        g.fill();
        tearRing(g, p.x, p.y, R * 0.95, 7, Math.min(1, 1.1 * fade + 0.25) * (C.shell ? 1 - 0.78 * wL : 1) * (C.shell && wL > 0.5 ? 0.6 : 1) + (C.shell ? 0.1 * wL : 0), 2.8 * FX);
      }
      const iK = C.shell ? 1 - 0.78 * wL : 1;
      g.lineWidth = 2;
      g.setLineDash([R * 0.5, R * 0.22]);
      if (iK < 1) {
        g.lineWidth = 2.6;
        g.strokeStyle = `rgba(238,251,255,${Math.min(1, 0.95 * fade * FX * 0.85 * wL)})`;
        g.beginPath();
        g.arc(p.x, p.y, R, 0, TAU);
        g.stroke();
        g.lineWidth = 2;
      }
      g.strokeStyle = conic(g, p.x, p.y, 0.5, Math.min(1, 0.95 * fade * FX) * iK, 0);
      g.beginPath();
      g.arc(p.x, p.y, R, 0, TAU);
      g.stroke();
      g.setLineDash([]);
      for (let n = 0; n < 14; n++) {
        const a = (n / 14) * TAU + 0.3, d = R * (1.15 + k * 0.9 + 0.12 * (n % 3));
        const hue = C.pHues[n % C.pHues.length];
        g.fillStyle = iK < 1 && n % 2 ? `rgba(238,251,255,${0.9 * fade})` : hc(hue, 74, 0.95 * fade * (iK < 1 ? 0.55 : 1));
        g.beginPath();
        g.arc(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, 1.4 + (n % 3) * 0.7, 0, TAU);
        g.fill();
      }
      g.restore();
    },

    hud(g, h, ctx) {
      const { w, h: H } = ctx, F = ctx.fonts.ui, T = U.hudFg ?? U.fg;
      const hair = (x, y, ww, hh, r, fill, stroke, lw = 1) => {
        g.beginPath();
        g.roundRect(x, y, ww, hh, r);
        g.fillStyle = fill;
        g.fill();
        g.strokeStyle = stroke;
        g.lineWidth = lw;
        g.stroke();
        if (C.shell) glassCapsule(g, x, y, ww, hh, r, { alpha: 0.8, stroke: 'rgba(0,0,0,0)', edge: '200,230,255' });
      };
      const rainbowBar = (x, y, ww, hh, frac, track) => {
        const gr = g.createLinearGradient(x, 0, x + ww, 0);
        gr.addColorStop(0, hsl(322, 100, 72, 0.98));
        gr.addColorStop(0.4, hsl(268, 100, 78, 0.98));
        gr.addColorStop(0.7, hsl(190, 100, 70, 0.98));
        gr.addColorStop(1, hsl(48, 100, 72, 0.98));
        g.fillStyle = track;
        g.fillRect(x, y, ww, hh);
        g.fillStyle = gr;
        g.fillRect(x, y, ww * frac, hh);
        g.save();
        g.globalCompositeOperation = 'lighter';
        const hd = g.createRadialGradient(x + ww * frac, y + hh / 2, 0, x + ww * frac, y + hh / 2, 12);
        hd.addColorStop(0, 'rgba(255,255,255,.85)');
        hd.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = hd;
        g.fillRect(x + ww * frac - 12, y - 9, 24, hh + 18);
        g.restore();
      };
      if (U.lvPlate) hair(w - 344, 22, 326, 66, 16, U.lvPlate, U.plateStroke, U.hairW); // dark glass behind level + xp on light water
      // minimap: frame with corner ticks
      const m = h.minimap;
      hair(24, 24, m.w, m.h, 14, U.mapFill, U.mapStroke, U.hairW);
      g.strokeStyle = U.tick;
      g.lineWidth = 2;
      for (const [cx, cy, sx, sy] of [[24, 24, 1, 1], [24 + m.w, 24, -1, 1], [24, 24 + m.h, 1, -1], [24 + m.w, 24 + m.h, -1, -1]]) {
        g.beginPath();
        g.moveTo(cx + sx * 7, cy + sy * 22);
        g.lineTo(cx + sx * 7, cy + sy * 7);
        g.lineTo(cx + sx * 22, cy + sy * 7);
        g.stroke();
      }
      for (const d of m.dots) {
        const x = 40 + d.x * (m.w - 32), y = 40 + d.y * (m.h - 32);
        const c = d.team === 'player' ? PLAYER : TIER[5];
        g.fillStyle = rgba(c, 0.3);
        g.beginPath();
        g.arc(x, y, 9, 0, TAU);
        g.fill();
        g.strokeStyle = rgba(light ? darken(c, 0.2) : c, 1);
        g.lineWidth = 2;
        g.beginPath();
        g.arc(x, y, 4.2, 0, TAU);
        g.stroke();
      }
      // level and experience
      ctx.util.text(g, h.level, w - 300, 58, { font: F, size: 34, weight: 500, color: `${T}1)`, spacing: 4 });
      rainbowBar(w - 196, 48, 172, 6, h.xp, U.track);
      ctx.util.text(g, 'XP', w - 24, 40, { font: F, size: 15, weight: 700, color: `${T}.85)`, spacing: 2, align: 'right' });
      // bottom plate, opaque enough that the dome arc never crosses the text
      hair(24, H - 96, w - 48, 72, 16, U.plate, U.plateStroke, U.hairW);
      ctx.util.text(g, h.name.toUpperCase(), 52, H - 58, { font: F, size: 26, weight: 700, color: U.plateText, spacing: 3.2 });
      ctx.util.text(g, h.left.toUpperCase(), w - 52, H - 58, { font: F, size: 24, weight: 700, color: U.plateText, align: 'right', spacing: 2.6 });
      rainbowBar(52, H - 42, w - 104, 6, h.hp, 'rgba(255,255,255,.16)');
    },

    menuTitle(g, m, ctx) {
      g.save();
      g.font = `${C.titleWeight ?? 300} ${m.size + 8}px ${ctx.fonts.display}`;
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      g.letterSpacing = '5px';
      const y = m.cy + 22;
      g.globalCompositeOperation = ADD;
      g.fillStyle = hc(322, 62, light ? 0.55 : 0.5);
      g.fillText(m.title, m.cx - 1.6, y + 0.3);
      g.fillStyle = hc(188, 62, light ? 0.6 : 0.55);
      g.fillText(m.title, m.cx + 1.6, y - 0.3);
      g.globalCompositeOperation = 'source-over';
      g.shadowColor = U.titleGlow;
      g.shadowBlur = 18;
      g.fillStyle = U.title;
      g.fillText(m.title, m.cx, y);
      g.restore();
      g.save();
      const gr = g.createLinearGradient(m.cx - 70, 0, m.cx + 70, 0);
      gr.addColorStop(0, hc(322, 68, 0));
      gr.addColorStop(0.3, hc(322, 68, 0.8));
      gr.addColorStop(0.5, hc(188, 66, 0.9));
      gr.addColorStop(0.7, hc(44, 66, 0.8));
      gr.addColorStop(1, hc(44, 66, 0));
      g.fillStyle = gr;
      g.fillRect(m.cx - 70, y + 30, 140, 1.4);
      g.restore();
    },

    menuButton(g, it, ctx) {
      const { cx, cy, w, h } = it, hov = !!it.hovered;
      if (C.shell) {
        // Round 6: the button IS a shell (round: circle; pill: the same shell stretched sideways), no flat disc under it.
        const rr = h / 2, k = w / h;
        g.save();
        if (k > 1.7) {
          // pills are a capsule, not a stretched circle
          glassCapsule(g, cx - w / 2, cy - h / 2, w, h, h / 2, { body: wL > 0.5 ? 'rgba(255,255,255,.1)' : 'rgba(150,200,240,.07)', edge: wL > 0.5 ? '255,255,255' : '190,225,250', stroke: wL > 0.5 ? 'rgba(8,60,90,.45)' : undefined });
        } else {
          g.translate(cx, cy);
          g.scale(k, 1);
          shellFilm(g, 0, 0, rr, { color: U.btnColor ?? C.player, seed: 0.42, strength: hov ? 1.3 : 1, alpha: 1, bodyK: it.primary ? 0.7 : 1 }, { px: (ctx.px ?? 1) * 1.0, rot: 0 });
        }
        g.restore();
        const tc = U.icon;
        if (it.primary) {
          g.save();
          g.lineJoin = 'round';
          g.lineWidth = 2.4;
          g.strokeStyle = tc;
          g.fillStyle = tc.replace(/[\d.]+\)$/, '.14)');
          const s = it.iconSize / 2;
          g.beginPath();
          g.moveTo(cx - s * 0.35, cy - s * 0.62);
          g.lineTo(cx + s * 0.68, cy);
          g.lineTo(cx - s * 0.35, cy + s * 0.62);
          g.closePath();
          g.fill();
          g.stroke();
          g.restore();
        } else if (it.text) ctx.util.text(g, it.text, cx, cy, { font: ctx.fonts.ui, size: it.textSize ?? h * 0.34, weight: 700, color: tc, align: 'center', spacing: 2 });
        else ctx.util.icon(g, it.icon, cx, cy, it.iconSize, tc, 1.5);
        if (hov) ctx.util.text(g, it.label.toUpperCase(), cx, cy + h / 2 + 22, { font: ctx.fonts.ui, size: 10, weight: 700, color: `${U.fg}.9)`, align: 'center', spacing: 2.6 });
        return;
      }
      g.save();
      if (hov) {
        g.shadowColor = U.titleGlow;
        g.shadowBlur = 16;
      }
      g.beginPath();
      g.ellipse(cx, cy, w / 2, h / 2, 0, 0, TAU);
      const gr = g.createRadialGradient(cx - w * 0.12, cy - h * 0.2, 0, cx, cy, w * 0.6);
      gr.addColorStop(0, `rgba(${U.btn},${hov ? 0.3 : it.primary ? 0.2 : 0.14})`);
      gr.addColorStop(1, `rgba(${U.btn},${hov ? 0.1 : 0.04})`);
      g.fillStyle = gr;
      g.fill();
      g.restore();
      g.save();
      g.globalCompositeOperation = ADD;
      g.lineWidth = it.primary ? 1.6 : 1.3;
      g.strokeStyle = conic(g, cx, cy, 1.2, hov ? 1 : 0.7, 0);
      g.beginPath();
      g.ellipse(cx, cy, w / 2, h / 2, 0, 0, TAU);
      g.stroke();
      g.restore();
      g.save();
      g.lineCap = 'round';
      g.lineWidth = it.primary ? 3 : 1.8;
      g.strokeStyle = 'rgba(255,255,255,.8)';
      g.beginPath();
      g.ellipse(cx, cy, w / 2 - 6, h / 2 - 5, 0, Math.PI * 1.06, Math.PI * 1.34);
      g.stroke();
      g.restore();
      const col = U.icon;
      if (it.primary) {
        g.save();
        g.lineJoin = 'round';
        g.lineWidth = 2.4;
        g.strokeStyle = col;
        g.fillStyle = col.replace(/[\d.]+\)$/, '.14)');
        g.shadowColor = U.titleGlow;
        g.shadowBlur = 8;
        const s = it.iconSize / 2;
        g.beginPath();
        g.moveTo(cx - s * 0.35, cy - s * 0.62);
        g.lineTo(cx + s * 0.68, cy);
        g.lineTo(cx - s * 0.35, cy + s * 0.62);
        g.closePath();
        g.fill();
        g.stroke();
        g.restore();
      } else ctx.util.icon(g, it.icon, cx, cy, it.iconSize, col, 1.5);
      if (hov) ctx.util.text(g, it.label.toUpperCase(), cx, cy + h / 2 + 22, { font: ctx.fonts.ui, size: 10, weight: 700, color: `${U.fg}.9)`, align: 'center', spacing: 2.6 });
    },
  };
}
