import { SOURCE_COUNT_MAX, SOURCE_ID_MAX, SOURCE_MIXES } from '../core/enemy-sources';
import { TIER_COUNT, LEVEL_COUNT, MAX_LEVEL } from '../core/tiers';
import type { KeptMark, Stats, TankDesign, TankPart } from '../core/types';
import { isRemixMark } from '../core/remix-mark';
import { TUTORIAL } from '../core/tutorial';
import { ENEMIES, PARTS, partById } from '../data/catalog';
import rules from '../data/rules.json';
import type { Checkpoint, CheckpointField, CheckpointGun, CheckpointNpc } from './checkpoint';
import { MAX_PARTS } from './tank-stats';

/*
 * Whether data read from outside has the shape of a `Checkpoint`: the types of every value, the
 * few ranges outside which the rules could not run, and list sizes that stop a damaged save from
 * freezing play. It judges no balance.
 */

// From the rules and data. The two ally parts (swarm and mine) each keep no more allies than the
// tank has mounts of that part.
const MAX_ALLIES = 2 * MAX_PARTS;
// Safety bounds, not game rules: the game sets no limit on these. Each is far above what play
// makes and only refuses a save that could not be played.
const SAFETY_MAX_FIELD_ENEMIES = 5000;
const SAFETY_MAX_FIELDS = 10_000;
const SAFETY_MAX_CONNECTIONS = 4 * SAFETY_MAX_FIELDS;
/** Ten times what a loaded profile keeps; a session can save more before it is loaded again. */
const SAFETY_MAX_SAVED_TANKS = 2000;
/** More than the built-in bosses there will ever be; each is beaten once per run. */
const BOSS_ID_LIMIT = 100;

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
  hit: optional(number),
});
const design = shape<TankDesign>({
  sourceCode: optional(string),
  keptFrom: optional(shape<KeptMark>({ maker: string, build: string })),
  remixOf: optional(isRemixMark),
  id: string,
  name: string,
  author: string,
  avatar: boolean,
  classId: integer(1, TIER_COUNT),
  life: number,
  reward: number,
  speed: number,
  difficulty: number,
  parts: list(part, 1, MAX_PARTS),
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
  pinata: optional(boolean),
  bayId: optional(integer(0)),
  bayOwner: optional(integer(0)),
  escortRings: optional(integer(0, 2)),
  life: number,
  maxLife: number,
  reward: number,
  hiddenParts: list(string, 0, MAX_PARTS),
  removedParts: list(string, 0, MAX_PARTS),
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
  guns: list(gun, 0, MAX_PARTS),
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
      enemies: list(npc, 0, SAFETY_MAX_FIELD_ENEMIES),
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
  // One unit for a wave rule at most, holding each tank that fits it once.
  units: list(
    shape<Checkpoint['enemySources']['roster']['units'][number]>({
      key: string,
      tanks: list(design, 0, ENEMIES.length + SAFETY_MAX_SAVED_TANKS),
    }),
    0,
    Object.keys(rules).length,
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
  pinataRng: optional(integer(1, 0xffffffff)),
  suggestRng: optional(integer(1, 0xffffffff)),
  arenaSites: optional(list(string, 0, SAFETY_MAX_FIELDS)),
  level: integer(0, MAX_LEVEL),
  history: list(design, 1, LEVEL_COUNT),
  tank: shape<Checkpoint['tank']>({ ...point, rotation: number, design, life: number }),
  allies: list(npc, 0, MAX_ALLIES),
  growth: number,
  unlockedParts: list(integer(), 0, PARTS.length),
  avatarLibrary: list(design, 0, SAFETY_MAX_SAVED_TANKS),
  stats,
  map: shape<Checkpoint['map']>({
    position: cell,
    cameFrom: nullable(cell),
    fields: list(field, 1, SAFETY_MAX_FIELDS),
    connections: list(
      shape<Checkpoint['map']['connections'][number]>({ from: cell, to: cell }),
      0,
      SAFETY_MAX_CONNECTIONS,
    ),
    visit: shape<Checkpoint['map']['visit']>({ starting: boolean, completed: boolean }),
    uncounted: list(string, 0, SAFETY_MAX_FIELD_ENEMIES),
  }),
  boss: shape<Checkpoint['boss']>({
    triggered: boolean,
    defeated: boolean,
    beaten: list(string, 0, BOSS_ID_LIMIT),
    fallen: optional(string),
  }),
  enemySources: shape<Checkpoint['enemySources']>({
    localTanks: list(design, 0, SAFETY_MAX_SAVED_TANKS),
    mix: optional((value) => SOURCE_MIXES.some((mix) => mix === value)),
    sources: optional(
      list(
        (id) => typeof id === 'string' && id.length >= 1 && id.length <= SOURCE_ID_MAX,
        0,
        SOURCE_COUNT_MAX,
      ),
    ),
    roster,
  }),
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
