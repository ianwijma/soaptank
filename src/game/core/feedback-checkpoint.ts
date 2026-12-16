/**
 * The live run as the diagnostics file shows it (docs/feedback-plan.md, section 5): an ALLOWLISTED
 * copy of a checkpoint. Every field is copied by name from the `Checkpoint` type and every value is
 * checked to be the kind it should be (a finite number, a boolean, a known enum word, a string id
 * or name). A key the checkpoint gains later is not in the output until it is added here on
 * purpose, so a new field never leaks by default (a test proves it).
 *
 * What is left out or replaced, because it names a person:
 * - `author` of every design, and `keptFrom.maker`: dropped; a kept tank is `kept: true` only.
 * - A roster identity (`tankRosterIdentity`: a JSON design holds its author): replaced by the id
 *   of the design with that identity, else by a short hash marked `identityHash`, never the text.
 * - `sourceCode` is kept only when it is a version 2 build code. That code holds the build and
 *   nothing else (`tank-code-v2.ts`: "no name, author or id"); any other text is dropped.
 *
 * Pure: it reads the checkpoint it is given and draws no random number.
 */
import type {
  Checkpoint,
  CheckpointField,
  CheckpointGun,
  CheckpointNpc,
} from '../simulation/checkpoint';
import { SOURCE_MIXES, type SourceMix } from './enemy-sources';
import { isBuildCode } from './tank-code-v2';
import { tankRosterIdentity } from './tank-identity';
import type { Stats, TankDesign } from './types';

const num = (value: unknown): number => (typeof value === 'number' ? value : 0);
const bool = (value: unknown): boolean => value === true;
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const cell = (value: { col: number; row: number }) => ({
  col: num(value?.col),
  row: num(value?.row),
});

export interface SafeDesign {
  sourceCode?: string;
  /** The tank was kept from a removed workshop tank. The maker is never named. */
  kept?: true;
  remixOf?:
    | { kind: 'builtin'; id: string }
    | { kind: 'workshop'; id: string; version: number; name: string };
  id: string;
  name: string;
  avatar: boolean;
  classId: number;
  life: number;
  reward: number;
  speed: number;
  difficulty: number;
  parts: Array<{
    key: string;
    type: number;
    twin: string;
    x: number;
    y: number;
    rotation: number;
    scale: number;
    radius: number;
    hit?: number;
  }>;
}

/** The tank a roster identity stands for: its design id, or when none is known, a short hash. */
export type SafeIdentity = { id: string } | { identityHash: string };

export interface SafeGun {
  key: string;
  counter: number;
  burst: number;
  burstTimer: number;
  rotatingCycle?: { remaining: number; active: boolean };
  suppressionCycle?: { delay: number; spacing: number };
  phasing?: { counter: number };
  spikeCooldown?: number;
  spawnDesign?: SafeDesign;
}

export interface SafeNpc {
  x: number;
  y: number;
  rotation: number;
  design: SafeDesign;
  boss: boolean;
  pinata?: true;
  escortRings?: number;
  life: number;
  maxLife: number;
  reward: number;
  hiddenParts: string[];
  removedParts: string[];
  degradation: Record<string, number>;
  status: Record<string, number | boolean>;
  infectCounter: number;
  forcefield: { strength: number; ready: boolean; counter: number };
  alpha: number;
  guns: SafeGun[];
}

export interface SafeLiveState {
  version: number;
  statFormulaVersion: number;
  rng: number;
  pinataRng?: number;
  suggestRng?: number;
  arenaSites?: string[];
  level: number;
  history: SafeDesign[];
  tank: { x: number; y: number; rotation: number; design: SafeDesign; life: number };
  allies: SafeNpc[];
  growth: number;
  unlockedParts: number[];
  avatarLibrary: SafeDesign[];
  stats: Stats;
  map: {
    position: { col: number; row: number };
    cameFrom: { col: number; row: number } | null;
    fields: Array<{
      col: number;
      row: number;
      scale: number;
      cleared: boolean;
      boss: boolean;
      tutorial: number;
      destroyed: boolean;
      kept: { scale: number; destroyed: boolean; enemies: SafeNpc[] } | null;
    }>;
    connections: Array<{ from: { col: number; row: number }; to: { col: number; row: number } }>;
    visit: { starting: boolean; completed: boolean };
    uncounted: SafeIdentity[];
  };
  boss: { triggered: boolean; defeated: boolean; beaten: string[]; fallen?: string };
  enemySources: {
    localTanks: SafeDesign[];
    mix?: SourceMix;
    sources?: string[];
    roster: {
      units: Array<{ key: string; tanks: SafeDesign[] }>;
      stage: number;
      traversed: number;
      tenLoaded: boolean;
    };
  };
}

const STAT_KEYS: ReadonlyArray<keyof Stats> = [
  'damageDone',
  'enemyShots',
  'friendlyMissed',
  'enemyMissed',
  'kills',
  'deadheads',
  'fighters',
  'sumo',
  'collected',
  'completed',
  'visited',
  'shots',
  'frames',
];

/** A short stable hash (FNV-1a, 32 bits) of a text: enough to tell identities apart, not to read one. */
export function identityHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function safeDesign(design: TankDesign): SafeDesign {
  const remix = design.remixOf;
  return {
    // Only a build code: it holds no author. Any other text could (an older code, a pasted one).
    ...(typeof design.sourceCode === 'string' &&
      isBuildCode(design.sourceCode) && { sourceCode: design.sourceCode }),
    ...(design.keptFrom && { kept: true as const }),
    ...(remix?.kind === 'builtin' && { remixOf: { kind: 'builtin' as const, id: text(remix.id) } }),
    ...(remix?.kind === 'workshop' && {
      remixOf: {
        kind: 'workshop' as const,
        id: text(remix.id),
        version: num(remix.version),
        name: text(remix.name),
      },
    }),
    id: text(design.id),
    name: text(design.name),
    avatar: bool(design.avatar),
    classId: num(design.classId),
    life: num(design.life),
    reward: num(design.reward),
    speed: num(design.speed),
    difficulty: num(design.difficulty),
    parts: (design.parts ?? []).map((part) => ({
      key: text(part.key),
      type: num(part.type),
      twin: text(part.twin),
      x: num(part.x),
      y: num(part.y),
      rotation: num(part.rotation),
      scale: num(part.scale),
      radius: num(part.radius),
      ...(typeof part.hit === 'number' && { hit: part.hit }),
    })),
  };
}

function safeGun(gun: CheckpointGun): SafeGun {
  return {
    key: text(gun.key),
    counter: num(gun.counter),
    burst: num(gun.burst),
    burstTimer: num(gun.burstTimer),
    ...(gun.rotatingCycle && {
      rotatingCycle: {
        remaining: num(gun.rotatingCycle.remaining),
        active: bool(gun.rotatingCycle.active),
      },
    }),
    ...(gun.suppressionCycle && {
      suppressionCycle: {
        delay: num(gun.suppressionCycle.delay),
        spacing: num(gun.suppressionCycle.spacing),
      },
    }),
    ...(gun.phasing && { phasing: { counter: num(gun.phasing.counter) } }),
    ...(typeof gun.spikeCooldown === 'number' && { spikeCooldown: gun.spikeCooldown }),
    ...(gun.spawnDesign && { spawnDesign: safeDesign(gun.spawnDesign) }),
  };
}

const NUMBER_RECORD = (value: object | undefined): Record<string, number> =>
  Object.fromEntries(
    Object.entries(value ?? {}).filter(([, held]) => typeof held === 'number'),
  ) as Record<string, number>;

function safeNpc(npc: CheckpointNpc): SafeNpc {
  const status = npc.status;
  return {
    x: num(npc.x),
    y: num(npc.y),
    rotation: num(npc.rotation),
    design: safeDesign(npc.design),
    boss: bool(npc.boss),
    ...(npc.pinata === true && { pinata: true as const }),
    ...(typeof npc.escortRings === 'number' && { escortRings: npc.escortRings }),
    life: num(npc.life),
    maxLife: num(npc.maxLife),
    reward: num(npc.reward),
    hiddenParts: (npc.hiddenParts ?? []).map(text),
    removedParts: (npc.removedParts ?? []).map(text),
    degradation: NUMBER_RECORD(npc.degradation),
    status: {
      stun: num(status?.stun),
      jam: num(status?.jam),
      sticky: num(status?.sticky),
      ink: num(status?.ink),
      weaken: num(status?.weaken),
      infected: bool(status?.infected),
    },
    infectCounter: num(npc.infectCounter),
    forcefield: {
      strength: num(npc.forcefield?.strength),
      ready: bool(npc.forcefield?.ready),
      counter: num(npc.forcefield?.counter),
    },
    alpha: num(npc.alpha),
    guns: (npc.guns ?? []).map(safeGun),
  };
}

function safeField(field: CheckpointField): SafeLiveState['map']['fields'][number] {
  return {
    col: num(field.col),
    row: num(field.row),
    scale: num(field.scale),
    cleared: bool(field.cleared),
    boss: bool(field.boss),
    tutorial: num(field.tutorial),
    destroyed: bool(field.destroyed),
    kept: field.kept && {
      scale: num(field.kept.scale),
      destroyed: bool(field.kept.destroyed),
      enemies: (field.kept.enemies ?? []).map(safeNpc),
    },
  };
}

/** Every design the checkpoint holds, for naming the tank a roster identity stands for. */
function* designsOf(checkpoint: Checkpoint): Generator<TankDesign> {
  const npcs = [
    ...(checkpoint.allies ?? []),
    ...(checkpoint.map?.fields ?? []).flatMap((field) => field.kept?.enemies ?? []),
  ];
  yield* checkpoint.history ?? [];
  if (checkpoint.tank?.design) yield checkpoint.tank.design;
  yield* checkpoint.avatarLibrary ?? [];
  yield* checkpoint.enemySources?.localTanks ?? [];
  for (const unit of checkpoint.enemySources?.roster?.units ?? []) yield* unit.tanks ?? [];
  for (const npc of npcs) {
    yield npc.design;
    for (const gun of npc.guns ?? []) if (gun.spawnDesign) yield gun.spawnDesign;
  }
}

function identitiesOf(checkpoint: Checkpoint): SafeIdentity[] {
  const known = new Map<string, string>();
  for (const design of designsOf(checkpoint)) {
    try {
      known.set(tankRosterIdentity(design), text(design.id));
    } catch {
      // A design that cannot be identified stays unnamed.
    }
  }
  return (checkpoint.map?.uncounted ?? []).map((identity) => {
    const id = known.get(identity);
    return id !== undefined ? { id } : { identityHash: identityHash(String(identity)) };
  });
}

/** The live state for the diagnostics file: built field by field, with nothing unknown copied. */
export function safeLiveState(checkpoint: Checkpoint): SafeLiveState {
  const mix = SOURCE_MIXES.find((held) => held === checkpoint.enemySources?.mix);
  const sources = checkpoint.enemySources?.sources;
  const roster = checkpoint.enemySources?.roster;
  const fallen = checkpoint.boss?.fallen;
  return {
    version: num(checkpoint.version),
    statFormulaVersion: num(checkpoint.statFormulaVersion),
    rng: num(checkpoint.rng),
    ...(typeof checkpoint.pinataRng === 'number' && { pinataRng: checkpoint.pinataRng }),
    ...(typeof checkpoint.suggestRng === 'number' && { suggestRng: checkpoint.suggestRng }),
    ...(Array.isArray(checkpoint.arenaSites) && { arenaSites: checkpoint.arenaSites.map(text) }),
    level: num(checkpoint.level),
    history: (checkpoint.history ?? []).map(safeDesign),
    tank: {
      x: num(checkpoint.tank?.x),
      y: num(checkpoint.tank?.y),
      rotation: num(checkpoint.tank?.rotation),
      design: safeDesign(checkpoint.tank.design),
      life: num(checkpoint.tank?.life),
    },
    allies: (checkpoint.allies ?? []).map(safeNpc),
    growth: num(checkpoint.growth),
    unlockedParts: (checkpoint.unlockedParts ?? []).map(num),
    avatarLibrary: (checkpoint.avatarLibrary ?? []).map(safeDesign),
    stats: Object.fromEntries(
      STAT_KEYS.map((key) => [key, num(checkpoint.stats?.[key])]),
    ) as unknown as Stats,
    map: {
      position: cell(checkpoint.map.position),
      cameFrom: checkpoint.map.cameFrom ? cell(checkpoint.map.cameFrom) : null,
      fields: (checkpoint.map.fields ?? []).map(safeField),
      connections: (checkpoint.map.connections ?? []).map(({ from, to }) => ({
        from: cell(from),
        to: cell(to),
      })),
      visit: {
        starting: bool(checkpoint.map.visit?.starting),
        completed: bool(checkpoint.map.visit?.completed),
      },
      uncounted: identitiesOf(checkpoint),
    },
    boss: {
      triggered: bool(checkpoint.boss?.triggered),
      defeated: bool(checkpoint.boss?.defeated),
      beaten: (checkpoint.boss?.beaten ?? []).map(text),
      ...(typeof fallen === 'string' && { fallen }),
    },
    enemySources: {
      localTanks: (checkpoint.enemySources?.localTanks ?? []).map(safeDesign),
      ...(mix && { mix }),
      ...(Array.isArray(sources) && { sources: sources.map(text) }),
      roster: {
        units: (roster?.units ?? []).map(({ key, tanks }) => ({
          key: text(key),
          tanks: (tanks ?? []).map(safeDesign),
        })),
        stage: num(roster?.stage),
        traversed: num(roster?.traversed),
        tenLoaded: bool(roster?.tenLoaded),
      },
    },
  };
}
