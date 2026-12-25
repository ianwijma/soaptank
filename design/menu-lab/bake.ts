// Bundled by build.ts and run in a page of the dev server: draws built-in tanks and single bubbles
// with the game's own photoreal picture maker, for the menu prototype.
import { AVATARS, BOSSES, ENEMIES } from '../../src/game/data/catalog';
import type { TankDesign } from '../../src/game/core/types';
import { stillRequest } from '../../src/game/render/photoreal/picture-request';
import { createPictureMaker } from '../../src/game/render/photoreal/thumbnail';

const all = [...AVATARS, ...ENEMIES, ...BOSSES];

async function bake(names: string[], size: number) {
  const maker = await createPictureMaker();
  const out: Record<string, string> = {};
  const draw = async (design: TankDesign) => {
    const canvas = document.createElement('canvas');
    // The guns come in while it waits.
    for (let tries = 0; tries < 200; tries++) {
      const result = maker.paint(canvas, stillRequest(design, size, 2, 4));
      if (result === 'ready') return canvas.toDataURL('image/png');
      if (result === 'failed') break;
      await new Promise((done) => setTimeout(done, 50));
    }
    throw new Error(`${design.name} was not painted`);
  };
  for (const name of names) {
    const design = all.find((tank) => tank.name === name);
    if (!design) throw new Error(`No built-in tank is called ${name}`);
    out[name] = await draw(design);
  }
  // One empty bubble, by leaving a design only its first plain body part.
  const base = all.find((tank) => tank.parts.some((part) => part.type < 1100))!;
  const part = base.parts.find((one) => one.type < 1100)!;
  const bubble = { ...base, parts: [{ ...part, x: 0, y: 0 }] } as TankDesign;
  out.bubble = await draw(bubble);
  maker.release();
  return out;
}

Object.assign(window, {
  bake,
  tankNames: () => all.map((tank) => tank.name),
});
