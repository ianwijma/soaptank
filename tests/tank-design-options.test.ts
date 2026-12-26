import { expect, test } from 'bun:test';
import type { PaintResult, PictureRequest } from '../src/game/render/photoreal/picture-request';
import { parseRenderOptions } from '../tools/tank-design/lib/render-options';
import { paintWhenReady } from '../tools/tank-design/photoreal/paint-when-ready';

const parse = (line: string) => parseRenderOptions(line.split(' '));

test('the defaults are photoreal, the player side and the dark background', () => {
  const o = parse('Maelstrom --out x.png');
  expect(o.positional).toEqual(['Maelstrom']);
  expect(o).toMatchObject({
    flat: false,
    side: 'player',
    background: '#101a2b',
    size: 512,
    frames: 0,
    step: 5,
    notes: [],
  });
  expect(o.flag('out')).toBe('x.png');
});

test('options are read', () => {
  const o = parse(
    'a --side enemy --background game --size 64 --cell 100 --columns 2 --frames 3 --step 15 --strip --no-label',
  );
  expect(o).toMatchObject({
    side: 'enemy',
    background: 'game',
    size: 64,
    cell: 100,
    columns: 2,
    frames: 3,
    step: 15,
  });
  expect(o.flag('strip')).toBe('true');
  expect(o.flag('no-label')).toBe('true');
  expect(parse('a --flat --background #FFF').flat).toBe(true);
  expect(parse('a --background none').background).toBe('none');
});

test('an .svg is the flat drawing, with a note', () => {
  const o = parse('a --out x.svg');
  expect(o.flat).toBe(true);
  expect(o.notes).toEqual(['note: an .svg is always the flat drawing']);
  expect(parse('a --flat --out x.svg').notes).toEqual([]);
});

test('every wrong flag is an error that names it', () => {
  const bad: [string, string][] = [
    ['a --bogus', 'Unknown option --bogus'],
    ['a --out', '--out needs a value'],
    ['a --out --ring', '--out needs a value'],
    ['a --side left', '--side is player or enemy'],
    ['a --flat --side player', '--side is for the photoreal picture'],
    ['a --out x.svg --side enemy', '--side is for the photoreal picture'],
    ['a --background red', '--background is none, game'],
    ['a --background #12', '--background is none, game'],
    ['a --flat --background game', '--background game is for the photoreal picture'],
    ['a --out x.svg --background game', '--background game is for the photoreal picture'],
    ['a --palette dark', '--palette belongs to tank:fit'],
    ['a --outline dark', '--outline belongs to tank:fit'],
    ['a --no-outline', '--no-outline belongs to tank:fit'],
    ['a --size 15', '--size must be a whole number from 16 to 4096'],
    ['a --size 4097', '--size must be'],
    ['a --size 20.5', '--size must be'],
    ['a --size big', '--size must be'],
    ['a --cell 63', '--cell must be a whole number from 64 to 2048'],
    ['a --columns 0', '--columns must be a whole number of at least 1'],
    ['a --frames 0', '--frames must be'],
    ['a --step 1.5', '--step must be'],
  ];
  for (const [line, message] of bad) expect(() => parse(line), line).toThrow(message);
});

/** A maker that answers from a list, then keeps giving its last answer. */
function fakeMaker(answers: PaintResult[]) {
  const state = { paints: 0, waits: 0, time: 0 };
  const run = () =>
    paintWhenReady(
      { paint: () => answers[Math.min(state.paints++, answers.length - 1)]! },
      {} as HTMLCanvasElement,
      { circles: { weapons: [2001, 3005] } } as PictureRequest,
      'Tank X',
      async () => {
        state.waits++;
        state.time += 1000;
      },
      () => state.time,
    );
  return { state, run };
}

test('paintWhenReady paints again until the guns are in', async () => {
  const { state, run } = fakeMaker(['waiting', 'waiting', 'failed', 'waiting', 'ready']);
  await run();
  expect(state).toMatchObject({ paints: 5, waits: 4 });
});

test('paintWhenReady gives up after 30 s and paints no more', async () => {
  const { state, run } = fakeMaker(['waiting']);
  await expect(run()).rejects.toThrow(
    'Tank X: the guns did not load in 30 s (weapon types 2001, 3005)',
  );
  expect(state.paints).toBe(31);
});

test('paintWhenReady gives up after three failures, also with waits between them', async () => {
  const { state, run } = fakeMaker(['failed', 'waiting', 'failed', 'waiting', 'failed', 'ready']);
  await expect(run()).rejects.toThrow(
    'Tank X: a gun failed to load 3 times in a row (weapon types 2001, 3005)',
  );
  expect(state.paints).toBe(5);
});
