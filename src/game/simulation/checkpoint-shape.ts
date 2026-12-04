import { TIER_COUNT, LEVEL_COUNT, MAX_LEVEL } from '../core/tiers';
import type { Stats, TankDesign, TankPart } from '../core/types';
import { TUTORIAL } from '../core/tutorial';
import { partById } from '../data/catalog';
import type { Checkpoint, CheckpointField, CheckpointGun, CheckpointNpc } from './checkpoint';

/*
 * Whether data read from outside has the shape of a `Checkpoint`: the types of every value, and
 * the few ranges outside which the rules could not run. It judges no balance and no limit of a
 * profile, so nothing the capture writes is refused.
 */

type Check = (value: unknown) => boolean;
const number: Check = (value) => Number.isFinite(value);
const integer =
  (min = -Number.MAX_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER): Check =>
  (value) =>
    Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
const string: Check = (value) => typeof value === 'string';
const boolean: Check = (value) => typeof value === 'boolean';
const optional =
  (check: Check): Check =>
  (value) =>
    value === undefined || check(value);
const nullable =
  (check: Check): Check =>
  (value) =>
    value === null || check(value);
const list =
  (check: Check, min = 0, max = Infinity): Check =>
  (value) =>
    Array.isArray(value) && value.length >= min && value.length <= max && value.every(check);
/** Every member of `T` needs a check, so a new one cannot be forgotten here. */
const shape = <T>(members: Record<keyof Required<T>, Check>): Check => {
  const checks = Object.entries<Check>(members);
  return (value) =>
    typeof value === 'object' &&
    value !== null &&
    checks.every(([key, check]) => check((value as Record<string, unknown>)[key]));
};

const cell = shape<{ col: number; row: number }>({ col: integer(), row: integer() });
const point = { x: number, y: number };
const part = shape<TankPart>({
  ...point,
  key: string,
  type: (value) => typeof value === 'number' && partById(value) !== undefined,
  twin: string,
  rotation: number,
  scale: number,
  radius: number,
});
const design = shape<TankDesign>({
  sourceCode: optional(string),
  id: string,
  name: string,
  author: string,
  avatar: boolean,
  classId: integer(1, TIER_COUNT),
  life: number,
  reward: number,
  speed: number,
  difficulty: number,
  parts: list(part, 1),
});
const gun = shape<CheckpointGun>({
  key: string,
  counter: number,
  burst: number,
  burstTimer: number,
  rotatingCycle: optional(
    shape<NonNullable<CheckpointGun['rotatingCycle']>>({ remaining: number, active: boolean }),
  ),
  suppressionCycle: optional(
    shape<NonNullable<CheckpointGun['suppressionCycle']>>({ delay: number, spacing: number }),
  ),
  phasing: optional(shape<NonNullable<CheckpointGun['phasing']>>({ counter: number })),
  spikeCooldown: optional(integer(1)),
  spawnDesign: optional(design),
});
const npc = shape<CheckpointNpc>({
  ...point,
  rotation: number,
  design,
  boss: boolean,
  life: number,
  maxLife: number,
  reward: number,
  hiddenParts: list(string),
  removedParts: list(string),
  degradation: shape<CheckpointNpc['degradation']>({
    debt: number,
    total: number,
    minimum: number,
  }),
  status: shape<CheckpointNpc['status']>({
    stun: number,
    jam: number,
    sticky: number,
    ink: number,
    weaken: number,
    infected: boolean,
  }),
  infectCounter: number,
  forcefield: shape<CheckpointNpc['forcefield']>({
    strength: number,
    ready: boolean,
    counter: number,
  }),
  alpha: number,
  guns: list(gun),
});
const field = shape<CheckpointField>({
  col: integer(),
  row: integer(),
  scale: number,
  cleared: boolean,
  boss: boolean,
  tutorial: integer(0, TUTORIAL.stages.length - 1),
  destroyed: boolean,
  kept: nullable(
    shape<NonNullable<CheckpointField['kept']>>({
      scale: number,
      destroyed: boolean,
      enemies: list(npc),
    }),
  ),
});
const stats = shape<Stats>({
  damageDone: number,
  enemyShots: number,
  friendlyMissed: number,
  enemyMissed: number,
  kills: number,
  deadheads: number,
  fighters: number,
  sumo: number,
  collected: number,
  completed: number,
  visited: number,
  shots: number,
  frames: number,
});
const roster = shape<Checkpoint['enemySources']['roster']>({
  units: list(
    shape<Checkpoint['enemySources']['roster']['units'][number]>({
      key: string,
      tanks: list(design),
    }),
  ),
  stage: integer(),
  traversed: integer(0),
  tenLoaded: boolean,
});
const checkpoint = shape<Checkpoint>({
  version: integer(),
  statFormulaVersion: integer(1),
  // A zero state would stop the generator.
  rng: integer(1, 0xffffffff),
  level: integer(0, MAX_LEVEL),
  history: list(design, 1, LEVEL_COUNT),
  tank: shape<Checkpoint['tank']>({ ...point, rotation: number, design, life: number }),
  allies: list(npc),
  growth: number,
  unlockedParts: list(integer()),
  avatarLibrary: list(design),
  stats,
  map: shape<Checkpoint['map']>({
    position: cell,
    cameFrom: nullable(cell),
    fields: list(field, 1),
    connections: list(shape<Checkpoint['map']['connections'][number]>({ from: cell, to: cell })),
    visit: shape<Checkpoint['map']['visit']>({ starting: boolean, completed: boolean }),
    uncounted: list(string),
  }),
  boss: shape<Checkpoint['boss']>({ triggered: boolean, defeated: boolean }),
  enemySources: shape<Checkpoint['enemySources']>({ localTanks: list(design), roster }),
});

export function isCheckpoint(value: unknown): value is Checkpoint {
  if (!checkpoint(value)) return false;
  const { level, history, tank, map } = value as Checkpoint;
  const keys = new Set(map.fields.map(({ col, row }) => `${col},${row}`));
  const here = map.fields.find(
    ({ col, row }) => col === map.position.col && row === map.position.row,
  );
  // The run needs a tank for its level, a living tank, and the field it is in with its enemies.
  return level < history.length && tank.life > 0 && keys.size === map.fields.length && !!here?.kept;
}
