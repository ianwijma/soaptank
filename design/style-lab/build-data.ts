/*
 * Turns real built-in tanks into flat bubble lists for the style lab (data/tanks.json).
 * Geometry comes from src/game (tankShapes: body-circles, part-geometry, part-leaves, parts), so shapes
 * are exact. Run by render.ts; run by hand with: bun design/style-lab/build-data.ts
 */
import { tankShapes, type Rgb } from '../../src/game/render/tank-shapes';
import { findBuiltIn, tankTier } from '../../tools/tank-design/lib/tank-load';

/** Order here is the scene's choice; ids are tanks.json ids. */
export const PICKS = {
  small: 'A10000055', // Striker, tier 1
  mid: 'A10000043', // Hellbug, tier 4
  high: 'A10000082', // Maelstrom, tier 8
  enemy2: 'L10000067', // Pillbug, tier 2
  enemy3: 'E10000044', // Widower, tier 3
  enemy5: 'E10000052', // Ajax, tier 5
} as const;

const hex = (c: Rgb) =>
  '#' +
  c
    .map((v) =>
      Math.round(Math.max(0, Math.min(255, v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
const r2 = (n: number) => Math.round(n * 100) / 100;

export function buildTankData() {
  const out: Record<string, unknown> = {};
  for (const [slot, id] of Object.entries(PICKS)) {
    const design = findBuiltIn(id);
    if (!design) throw new Error(`no tank ${id}`);
    const bubbles: unknown[] = [];
    let extent = 10;
    for (const shape of tankShapes(design)) {
      const [a, b, , , e, f] = shape.matrix;
      const s = Math.hypot(a, b),
        rot = Math.atan2(b, a);
      const [[a0, b0, c0, d0]] = [shape.matrix];
      const place = (x: number, y: number) => ({ x: a0 * x + c0 * y + e, y: b0 * x + d0 * y + f });
      // Ellipses come back to front: a bubble (circle with a rim) then its glints.
      let current: any = null;
      for (const el of shape.ellipses) {
        const p = place(el.x, el.y);
        if (el.stroke || !current) {
          current = {
            part: shape.part,
            x: r2(p.x),
            y: r2(p.y),
            r: r2(((el.rx + el.ry) / 2) * s),
            base: hex(el.fill),
            rim: el.stroke ? hex(el.stroke.color) : hex(el.fill),
            lineWidth: r2((el.stroke?.width ?? 0) * s),
            alpha: r2(shape.alpha),
            glints: [],
          };
          bubbles.push(current);
          extent = Math.max(extent, Math.hypot(p.x, p.y) + current.r);
        } else {
          current.glints.push({
            x: r2(p.x),
            y: r2(p.y),
            rx: r2(el.rx * s),
            ry: r2(el.ry * s),
            rot: r2(el.rotation + rot),
            color: hex(el.fill),
          });
        }
      }
    }
    out[slot] = { id, slot, name: design.name, tier: tankTier(design), extent: r2(extent), bubbles };
  }
  return out;
}

if (import.meta.main) {
  const path = new URL('./data/tanks.json', import.meta.url).pathname;
  await Bun.write(path, JSON.stringify(buildTankData()));
  console.log('wrote', path);
}
