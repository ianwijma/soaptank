import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * The built-in tanks as designs in their old form (`avatar_defaults`, `enemy_tanks`, `bosses`):
 * parts with a stored radius and no hit size, and the old code, which carries the tank's name,
 * author and id, as `sourceCode`. `tanks.json` now holds a header and the new code of each tank,
 * and the catalog reads the parts from it, so the specs get the designs from the production
 * catalog in Bun (Node ESM requires attributes on the catalog's JSON imports). The old code is
 * what a player pastes to bring a tank with a name in; the new code has none.
 */
const script = `
import { AVATARS, ENEMIES, BOSSES } from './src/game/data/catalog';
import { encryptedTankCode } from './src/game/services/tank-code';
const old = (list) =>
  Promise.all(
    list.map(async (design) => {
      const legacy = { ...design, parts: design.parts.map(({ hit, ...part }) => part) };
      return { ...legacy, sourceCode: await encryptedTankCode.encode(legacy) };
    }),
  );
console.log(
  JSON.stringify({
    avatar_defaults: await old(AVATARS),
    enemy_tanks: await old(ENEMIES),
    bosses: await old(BOSSES),
  }),
);
`;

// Loosely typed, as the `JSON.parse` of the old file was: the specs pick tanks by `find`.
export const builtInTanks: Record<'avatar_defaults' | 'enemy_tanks' | 'bosses', any[]> = JSON.parse(
  execFileSync('bun', ['-e', script], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    // The script's imports are relative to the repository root, not to where Playwright runs.
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
  }),
);
