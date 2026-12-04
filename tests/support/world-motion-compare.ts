/** Candidate only: consumes already frozen words. Never produces an oracle. */
import fixture from '../fixtures/world-motion.json';
import { World, emptyInput } from '../../src/game/simulation/world';
import { movementFrom } from '../../src/game/core/movement';
import {
  displayMatrixPoint,
  displayMatrixProduct,
  inverseDisplayMatrix,
  type DisplayMatrix,
} from '../../src/game/core/display-transform';
import type { InputFrame, Vec } from '../../src/game/core/types';

type Row = (typeof fixture.samples)[number];
export function values(row: Row): Record<string, number> {
  return Object.fromEntries(
    row.words.map(([hi, lo], i) => {
      const bytes = new DataView(new ArrayBuffer(8));
      bytes.setUint32(0, hi);
      bytes.setUint32(4, lo);
      return [fixture.fields[i], bytes.getFloat64(0)];
    }),
  );
}
export function measured(phase: string, age: number, role: string) {
  const row = fixture.samples.find((s) => s.phase === phase && s.age === age && s.role === role);
  if (!row) throw new Error(`Missing fixture sample ${phase}/${age}/${role}`);
  return values(row);
}
const own = (v: Record<string, number>): DisplayMatrix => ({
  a: v['own.a'],
  b: v['own.b'],
  c: v['own.c'],
  d: v['own.d'],
  tx: v['own.tx'] * 20,
  ty: v['own.ty'] * 20,
});
const project = (matrix: DisplayMatrix, p: Vec): Vec => {
  const result = displayMatrixPoint(matrix, { x: (p.x * 20) | 0, y: (p.y * 20) | 0 });
  return { x: result.x / 20, y: result.y / 20 };
};
export function pointComparison(row: Row) {
  const v = values(row),
    find = (role: string) => own(measured(row.phase, row.age, role));
  const main = find('main'),
    world = displayMatrixProduct(main, find('world'));
  const root = displayMatrixProduct(world, find(row.role === 'nextMask' ? 'nextRoot' : 'root'));
  let matrix: DisplayMatrix;
  if (row.role === 'main') matrix = main;
  else if (row.role === 'world') matrix = world;
  else if (['avatarUnder', 'under', 'currentMask', 'nextMask'].includes(row.role))
    matrix = displayMatrixProduct(root, own(v));
  else if (row.role === 'bottom')
    matrix = displayMatrixProduct(displayMatrixProduct(root, find('under')), own(v));
  else matrix = displayMatrixProduct(world, own(v));
  const inverse = inverseDisplayMatrix(matrix);
  if (!inverse) throw new Error('Unexpected singular finite control');
  return {
    phase: row.phase,
    age: row.age,
    role: row.role,
    actual: {
      point0: { x: v['point0.x'], y: v['point0.y'] },
      point100x40: { x: v['point100x40.x'], y: v['point100x40.y'] },
      stage: { x: v['stage.x'], y: v['stage.y'] },
      local: { x: v['local.x'], y: v['local.y'] },
    },
    candidate: {
      point0: project(matrix, { x: 0, y: 0 }),
      point100x40: project(matrix, { x: 100, y: 40 }),
      stage: project(world, { x: v['position.x'], y: v['position.y'] }),
      local: project(inverse, { x: v['stage.x'], y: v['stage.y'] }),
    },
  };
}
export const directions = ['right', 'down', 'both', 'negative'] as const;
interface CameraSnapshot {
  phase: string;
  age: number;
  root: Vec;
  avatarUnder: Vec;
  avatar: Vec;
  top: Vec;
  bullet: Vec;
  highlight: Vec;
  bridge: Vec;
  point: Vec;
  velocity: Vec;
  mask: number;
  rootGlobal: Vec;
}
/**
 * The fixture was recorded with each velocity axis moving on its own. A diagonal no longer does
 * (step 8: one top speed), so the diagonal phases move by that earlier rule, and the camera
 * arithmetic is still compared with what was recorded. The straight phases use the game's rule.
 */
function moveEachAxis(world: World) {
  (world as unknown as { movePlayer(input: InputFrame): void }).movePlayer = ({ move }) => {
    const velocity = world.player.velocity;
    for (const axis of ['x', 'y'] as const) {
      let v = velocity[axis];
      if (move[axis]) v = Math.max(-6, Math.min(6, v + Math.sign(move[axis]) * 0.6));
      else {
        v -= Math.sign(v) * 0.09;
        if (Math.abs(v) < 0.5) v = 0;
      }
      velocity[axis] = v;
    }
    world.shiftFieldObjects(velocity);
  };
}
export function publicSequence(phase: (typeof directions)[number]) {
  const world = new World([], [], 4),
    field = world.currentWrapper;
  if (phase === 'both' || phase === 'negative') moveEachAxis(world);
  const snapshots: CameraSnapshot[] = [];
  const snapshot = (label: string, age: number) => {
    const read = world.fieldDisplays.read(field),
      avatar = world.fieldDisplays.readAvatar().pose;
    snapshots.push({
      phase: label,
      age,
      root: { x: read.root.pose.x, y: read.root.pose.y },
      avatarUnder: { x: read.slots.avatarUnder.pose.x, y: read.slots.avatarUnder.pose.y },
      avatar: { x: avatar.x, y: avatar.y },
      top: world.worldDisplays.read(field, 'top').pose,
      bullet: world.worldDisplays.read(field, 'bullet').pose,
      highlight: world.worldDisplays.read(field, 'highlight').pose,
      bridge: { x: world.player.x, y: world.player.y },
      point: world.actorParents.point(world.player, field)!,
      velocity: { ...world.player.velocity },
      mask: read.slots.exteriorMask.pose.rotation,
      rootGlobal: world.actorParents.fieldGlobal({ x: 100, y: 40 }, field)!,
    });
  };
  for (let age = 1; age <= 40; age++) {
    const input = emptyInput();
    if (age <= 10)
      Object.assign(
        input,
        movementFrom({
          right: phase === 'right' || phase === 'both',
          down: phase === 'down' || phase === 'both',
          left: phase === 'negative',
          up: phase === 'negative',
        }),
      );
    world.step(input);
    if ([1, 2, 10, 20, 40].includes(age)) snapshot(phase, age);
  }
  world.shake.position = { x: 0.07, y: -0.07 };
  snapshot(phase + '-fraction', 40);
  if (phase === 'both') {
    const origin = world.actorParents.point(world.player, field)!;
    world.shiftFieldObjects({ x: 250.079 - origin.x, y: -100.149 - origin.y });
    snapshot('teleport', 41);
  }
  return snapshots;
}
