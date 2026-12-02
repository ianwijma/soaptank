import { expect, test } from 'bun:test';
import type { WorldCommand } from '../src/game/core/commands';
import type { InputFrame } from '../src/game/core/types';
import { STARTER } from '../src/game/data/catalog';
import { emptyInput } from '../src/game/simulation/world';
import { botDriver } from '../tools/recorded-runs/bot';
import { decodeRecording, encodeRecording } from '../tools/recorded-runs/codec';
import { fingerprint } from '../tools/recorded-runs/fingerprint';
import {
  createWorld,
  type RecordedFrame,
  type Recording,
  type RunConfig,
} from '../tools/recorded-runs/recording';
import {
  describeReplayFailure,
  recordRun,
  replayRun,
  type Driver,
} from '../tools/recorded-runs/run';

const config: RunConfig = { seed: 7, localTanks: [], history: [], secondaryHelpSeen: false };

const step = (input: Partial<InputFrame> = {}, commands: WorldCommand[] = []): RecordedFrame => ({
  kind: 'step',
  input: { ...emptyInput(), ...input },
  commands,
});

/** A run with moves, commands and artwork frames, written as a table of what happens when. */
const scripted: Driver = (world, frame) => {
  const at: Record<number, WorldCommand[]> = {
    20: [{ type: 'cycle-map' }],
    40: [{ type: 'pause' }],
    60: [{ type: 'resume' }],
    90: [{ type: 'cycle-map' }, { type: 'cycle-lock' }],
  };
  for (const command of at[frame] ?? []) world.command(command);
  if (frame >= 30 && frame < 34) return 'artwork';
  return {
    ...emptyInput(),
    right: frame % 40 < 25,
    down: frame % 60 < 30,
    fire: frame % 50 < 35,
    aim: { x: 500 + (frame % 7) + 0.25, y: 300.5 },
  };
};

const scriptedRun = () => recordRun(config, scripted, { maxFrames: 160 });

const botConfig: RunConfig = { seed: 17, localTanks: [], history: [], secondaryHelpSeen: false };
const botRun = () =>
  recordRun(botConfig, botDriver(), {
    maxFrames: 1500,
    reached: (world) => world.stats.frames > 0,
  });

test('a recording survives the text format, fractional aims and commands with designs included', () => {
  const design = { ...STARTER, id: 'armed', name: 'Armed' };
  const recording: Recording = {
    config: { seed: 3, localTanks: [design], history: [STARTER, design], secondaryHelpSeen: true },
    frames: [
      step({ aim: { x: 0.1 + 0.2, y: -1e-7 } }),
      step({ aim: { x: 0.1 + 0.2, y: -1e-7 } }),
      step({ fire: true, aim: { x: -0, y: 123456789.123 } }, [
        { type: 'place-upgrade', design },
        { type: 'finish-upgrade' },
      ]),
      { kind: 'artwork', commands: [] },
      { kind: 'artwork', commands: [] },
      { kind: 'artwork', commands: [{ type: 'pause' }] },
      { kind: 'artwork', commands: [] },
      step(),
    ],
    fingerprints: [
      { frame: 5, value: '0123456789abcdef' },
      { frame: 8, value: 'fedcba9876543210' },
    ],
  };
  const text = encodeRecording(recording);
  expect(decodeRecording(text)).toEqual(recording);
  const signed = decodeRecording(text).frames[2];
  expect(signed.kind === 'step' && Object.is(signed.input.aim.x, -0)).toBe(true);
  // Equal frames collapse into one line, but a frame with commands stays its own line.
  expect(text.split('\n').filter((line) => /^[SA] /.test(line))).toEqual([
    'S 2 000000 0.30000000000000004 -1e-7',
    'S 1 000010 -0 123456789.123',
    'A 2',
    'A 1',
    'A 1',
    `S 1 000000 ${emptyInput().aim.x} ${emptyInput().aim.y}`,
  ]);
});

test('the run boundaries of the text format hold', () => {
  const frames = [step(), step(), step({ fire: true }), step(), step()];
  const run = { config, frames, fingerprints: [] };
  const back = decodeRecording(encodeRecording(run));
  expect(back.frames).toEqual(frames);
  expect(decodeRecording(encodeRecording({ config, frames: [], fingerprints: [] })).frames).toEqual(
    [],
  );
  // Commands must not be merged into a run: the same frame twice with one command stays two.
  const two = [step({}, [{ type: 'pause' }]), step({}, [{ type: 'pause' }]), step()];
  expect(
    decodeRecording(encodeRecording({ config, frames: two, fingerprints: [] })).frames,
  ).toEqual(two);
});

test('the same recording is the same bytes', () => {
  const recording = scriptedRun();
  expect(encodeRecording(recording)).toBe(encodeRecording(structuredClone(recording)));
  expect(encodeRecording(scriptedRun())).toBe(encodeRecording(recording));
  expect(encodeRecording(botRun())).toBe(encodeRecording(botRun()));
});

test('a bad header, an unknown version and malformed lines are refused', () => {
  const text = encodeRecording(scriptedRun());
  expect(() => decodeRecording('')).toThrow('Not a soaptank-run 1 recording');
  expect(() => decodeRecording(text.replace('soaptank-run 1', 'soaptank-run 2'))).toThrow(
    'Not a soaptank-run 1 recording',
  );
  expect(() => decodeRecording(text.replace('soaptank-run 1', 'other 1'))).toThrow(
    'Not a soaptank-run 1',
  );
  const lines = text.split('\n');
  const frameLine = lines.findIndex((line) => line.startsWith('S '));
  const broken = (replacement: string) =>
    lines.map((line, index) => (index === frameLine ? replacement : line)).join('\n');
  expect(() => decodeRecording(broken('S 3 000000 500'))).toThrow(
    `line ${frameLine + 1}: expected "S count flags aim-x aim-y"`,
  );
  expect(() => decodeRecording(broken('S 3 000000 5x 300'))).toThrow('not a number');
  expect(() => decodeRecording(broken('S 0 000000 500 300'))).toThrow('not a count');
  expect(() => decodeRecording(broken('S 3 000002 500 300'))).toThrow('0/1 flags');
  expect(() => decodeRecording(broken('Q what'))).toThrow('unknown line');
  expect(() => decodeRecording(broken('S 1 000000 500 300\nC {nope'))).toThrow('does not parse');
  expect(() => decodeRecording(broken('S 5 000000 500 300\nC {"type":"pause"}'))).toThrow(
    'single frame line',
  );
  expect(() => decodeRecording(`${text}F 3 xyz\n`)).toThrow('expected "F frame hex16"');
});

test('a scripted run with commands and artwork frames replays from its text', () => {
  const recording = scriptedRun();
  expect(recording.frames).toHaveLength(160);
  expect(recording.frames.filter((frame) => frame.kind === 'artwork')).toHaveLength(4);
  expect(
    recording.frames.flatMap((frame) => frame.commands.map((command) => command.type)),
  ).toEqual(['cycle-map', 'pause', 'resume', 'cycle-map', 'cycle-lock']);
  expect(recording.fingerprints.map((print) => print.frame)).toEqual([50, 100, 150, 160]);
  const result = replayRun(decodeRecording(encodeRecording(recording)));
  expect(result).toEqual({ ok: true, frames: 160 });
});

test('a short bot run replays from its text', () => {
  const recording = botRun();
  expect(recording.frames).toHaveLength(1500);
  expect(recording.fingerprints).toHaveLength(30);
  expect(replayRun(decodeRecording(encodeRecording(recording)))).toEqual({
    ok: true,
    frames: 1500,
  });
});

test('a run that misses its required end state fails when it is recorded', () => {
  expect(() => recordRun(config, scripted, { maxFrames: 20, reached: () => false })).toThrow(
    'did not reach its end state after 20 frames',
  );
});

test('a changed input in the middle is the first difference that replay reports', () => {
  const recording = botRun();
  const tampered = decodeRecording(encodeRecording(recording));
  // Hold the bot's moves the other way for a stretch, so that the player ends up elsewhere.
  for (let index = 620; index < 700; index++) {
    const frame = tampered.frames[index];
    if (frame.kind !== 'step') continue;
    frame.input = { ...frame.input, left: !frame.input.left, right: !frame.input.right };
  }
  expect(JSON.stringify(tampered.frames)).not.toBe(JSON.stringify(recording.frames));
  const result = replayRun(tampered);
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.lastMatchingFrame).toBeLessThan(result.frame);
  expect(result.lastMatchingFrame).toBe(600);
  expect(result.frame).toBe(650);
  expect(result.actual).not.toBe(result.expected);
  const message = describeReplayFailure('bot-17', result);
  expect(message).toContain('Recorded run bot-17 differs at frame 650');
  expect(message).toContain('last matching fingerprint at frame 600');
  expect(message).toContain('bun run record');
});

test('a fingerprint that is not on a frame of the run is refused', () => {
  const recording = scriptedRun();
  recording.fingerprints.push({ frame: 999, value: '0123456789abcdef' });
  expect(() => replayRun(recording)).toThrow('not on a frame of the run');
});

test('the fingerprint sees small changes and changes nothing itself', () => {
  const world = createWorld(config);
  for (let index = 0; index < 20; index++) world.step({ ...emptyInput(), right: true });
  const before = fingerprint(world);
  const rng = world.rng.state;
  const x = world.player.x;
  expect(fingerprint(world)).toBe(before);
  expect(fingerprint(world)).toBe(before);
  expect([world.rng.state, world.player.x]).toEqual([rng, x]);
  expect(before).toMatch(/^[0-9a-f]{16}$/);

  world.player.x += 1e-9;
  expect(world.player.x).not.toBe(x);
  const moved = fingerprint(world);
  expect(moved).not.toBe(before);
  world.player.x = x;
  expect(fingerprint(world)).toBe(before);

  world.rng.next();
  expect(fingerprint(world)).not.toBe(before);

  // Drawing-only state is not part of it.
  const other = createWorld(config);
  for (let index = 0; index < 20; index++) other.step({ ...emptyInput(), right: true });
  expect(fingerprint(other)).toBe(before);
  other.visualRng.next();
  expect(fingerprint(other)).toBe(before);
});
