import type { TankDesign } from '../../src/game/core/types';
import { builtInTanks } from '../../e2e/helpers/built-in-tanks';

// Playwright's Node loader cannot import the catalog (its JSON imports need attributes), so the
// built-in designs come from the catalog through Bun, in one helper shared with the browser specs.
const catalog = builtInTanks as { enemy_tanks: TankDesign[]; avatar_defaults: TankDesign[] };

/** Valid offline enemy build: Cruiser bodies, one launcher and manual creator stats. */
export function shieldTurretCaller(): TankDesign {
  const cruiser = catalog.enemy_tanks.find((tank) => tank.name === 'Cruiser')!;
  return {
    ...cruiser,
    sourceCode: undefined,
    id: 'shield-caller-import',
    name: 'Shield Caller',
    life: 20,
    reward: 5,
    speed: 2,
    parts: [
      ...cruiser.parts.filter((part) => part.type < 2000),
      { ...catalog.avatar_defaults[0].parts[1], key: 'launcher', type: 4032, x: 0, y: 0 },
    ],
  };
}
