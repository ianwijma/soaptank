// Writes every built-in tank's bubbles and weapon symbols (in tank units) to a JSON file.
//   cd <repo root> && bun design/photoreal-lab/screens/capture/dump.ts <out.json>
import { writeFileSync } from 'node:fs';
import { AVATARS, ENEMIES, partById } from '../../../../src/game/data/catalog';

const out = process.argv[2] ?? 'design/photoreal-lab/out/screens/real/designs.json';
const designs = [...AVATARS, ...ENEMIES].map((d) => ({
  id: d.id,
  name: d.name,
  parts: d.parts.map((p) => ({
    type: p.type,
    name: partById(p.type)?.name ?? '',
    x: p.x,
    y: p.y,
    r: p.radius * p.scale,
    rotation: p.rotation,
    weapon: p.type >= 2000,
  })),
}));
writeFileSync(out, JSON.stringify(designs));
console.log('wrote', out, designs.length);
