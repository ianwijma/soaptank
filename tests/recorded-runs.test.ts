import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import type { WorldCommand } from '../src/game/core/commands';
import { movementFrom } from '../src/game/core/movement';
import type { InputFrame } from '../src/game/core/types';
import { PARTS, PART_BY_ID, STARTER } from '../src/game/data/catalog';
import { WEAPONS } from '../src/game/data/weapons';
import { emptyInput, type World } from '../src/game/simulation/world';
import { botDriver } from '../tools/recorded-runs/bot';
import { decodeRecording, encodeRecording } from '../tools/recorded-runs/codec';
import { botSteer, leaveToward, scenario } from '../tools/recorded-runs/drivers';
import { fingerprint } from '../tools/recorded-runs/fingerprint';
import {
  checkpointFrames,
  createWorld,
  type RecordedFrame,
  type Recording,
  type RunConfig,
} from '../tools/recorded-runs/recording';
import {
  describeReplayFailure,
  recordRun,
  replayRun,
  replayRunAsync,
  type Driver,
} from '../tools/recorded-runs/run';
import { RUN_SOURCES, type RunSource } from '../tools/recorded-runs/sources';
import { Damage } from '../tools/recorded-runs/facts';
import { NO_RULE_PARTS, WEAPON_FAMILIES } from '../tools/recorded-runs/weapon-families';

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
    ...movementFrom({ right: frame % 40 < 25, down: frame % 60 < 30 }),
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
    'S 2 0 0 0000 0.30000000000000004 -1e-7',
    'S 1 0 0 0010 -0 123456789.123',
    'A 2',
    'A 1',
    'A 1',
    `S 1 0 0 0000 ${emptyInput().aim.x} ${emptyInput().aim.y}`,
  ]);
});

test('a teleport point is written only where the input has one, and read back', () => {
  const teleport = { x: 0.1 + 0.2, y: -0 };
  const frames = [step({ teleport }), step({ teleport }), step()];
  const text = encodeRecording({ config, frames, fingerprints: [] });
  const { x, y } = emptyInput().aim;
  expect(text.split('\n').slice(2, 4)).toEqual([
    `S 2 0 0 0000 ${x} ${y} ${0.1 + 0.2} -0`,
    `S 1 0 0 0000 ${x} ${y}`,
  ]);
  expect(decodeRecording(text).frames).toEqual(frames);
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

test('an old recording reads its direction flags as a movement and is written in the new form', () => {
  const configLine = `config ${JSON.stringify(config)}`;
  const old = [
    'soaptank-run 1',
    configLine,
    'S 2 000000 500 300',
    // up + right, down, left + right (held against each other) with fire, up + down with secondary
    'S 1 100100 500 300',
    'S 1 010000 500 300',
    'S 1 001110 500 300',
    'S 1 110001 500 300',
    'end 6',
    '',
  ].join('\n');
  const read = decodeRecording(old);
  const aim = { x: 500, y: 300 };
  const free = { x: false, y: false };
  const diagonal = { x: Math.SQRT1_2, y: -Math.SQRT1_2 };
  const still = { x: 0, y: 0 };
  expect(read.frames.map((frame) => frame.kind === 'step' && frame.input)).toEqual([
    { move: still, held: free, fire: false, secondary: false, aim },
    { move: still, held: free, fire: false, secondary: false, aim },
    { move: diagonal, held: free, fire: false, secondary: false, aim },
    { move: { x: 0, y: 1 }, held: free, fire: false, secondary: false, aim },
    { move: still, held: { x: true, y: false }, fire: true, secondary: false, aim },
    { move: still, held: { x: false, y: true }, fire: false, secondary: true, aim },
  ]);
  const text = encodeRecording(read);
  expect(text.split('\n')).toEqual([
    'soaptank-run 2',
    configLine,
    'S 2 0 0 0000 500 300',
    `S 1 ${Math.SQRT1_2} ${-Math.SQRT1_2} 0000 500 300`,
    'S 1 0 1 0000 500 300',
    'S 1 0 0 1010 500 300',
    'S 1 0 0 0101 500 300',
    'end 6',
    '',
  ]);
  expect(decodeRecording(text)).toEqual(read);
  // An old text must be canonical too.
  expect(() =>
    decodeRecording(old.replace('S 2 000000 500 300', 'S 1 000000 500 300\nS 1 000000 500 300')),
  ).toThrow('not in canonical form');
});

test('a driver that reuses its input objects does not change frames already recorded', () => {
  const input = emptyInput();
  const driver: Driver = (_, frame) => {
    input.move.x = frame < 2 ? 1 : 0;
    input.held.y = frame >= 2;
    input.aim.x = 300 + frame;
    return input;
  };
  const recording = recordRun(config, driver, { maxFrames: 4 });
  expect(
    recording.frames.map((frame) => {
      if (frame.kind !== 'step') throw new Error('expected a step frame');
      return [frame.input.move.x, frame.input.held.y, frame.input.aim.x];
    }),
  ).toEqual([
    [1, false, 300],
    [1, false, 301],
    [0, true, 302],
    [0, true, 303],
  ]);
  expect(replayRun(recording)).toEqual({ ok: true, frames: 4 });
});

test('the same recording is the same bytes', () => {
  const recording = scriptedRun();
  expect(encodeRecording(recording)).toBe(encodeRecording(structuredClone(recording)));
  expect(encodeRecording(scriptedRun())).toBe(encodeRecording(recording));
  expect(encodeRecording(botRun())).toBe(encodeRecording(botRun()));
});

test('a bad header, an unknown version and malformed lines are refused', () => {
  const text = encodeRecording(scriptedRun());
  expect(() => decodeRecording('')).toThrow('Not a soaptank-run 1 or 2 recording');
  expect(() => decodeRecording(text.replace('soaptank-run 2', 'soaptank-run 3'))).toThrow(
    'Not a soaptank-run 1 or 2 recording',
  );
  expect(() => decodeRecording(text.replace('soaptank-run 2', 'other 2'))).toThrow(
    'Not a soaptank-run 1 or 2',
  );
  // A frame line of one version is refused under the header of the other.
  expect(() => decodeRecording(text.replace('soaptank-run 2', 'soaptank-run 1'))).toThrow(
    'expected "S count flags aim-x aim-y"',
  );
  const lines = text.split('\n');
  const frameLine = lines.findIndex((line) => line.startsWith('S '));
  const broken = (replacement: string) =>
    lines.map((line, index) => (index === frameLine ? replacement : line)).join('\n');
  expect(() => decodeRecording(broken('S 3 0 0 0000 500'))).toThrow(
    `line ${frameLine + 1}: expected "S count move-x move-y flags aim-x aim-y"`,
  );
  expect(() => decodeRecording(broken('S 3 0 0 0000 5x 300'))).toThrow('not a number');
  expect(() => decodeRecording(broken('S 3 0 y 0000 500 300'))).toThrow('not a number');
  expect(() => decodeRecording(broken('S 0 0 0 0000 500 300'))).toThrow('not a count');
  expect(() => decodeRecording(broken('S 3 0 0 0002 500 300'))).toThrow('four 0/1 flags');
  expect(() => decodeRecording(broken('S 3 1 1 0000 500 300'))).toThrow('longer than 1');
  expect(() => decodeRecording(broken('S 3 1 0 1000 500 300'))).toThrow('must not move');
  expect(() => decodeRecording(broken('Q what'))).toThrow('unknown line');
  expect(() => decodeRecording(broken('S 1 0 0 0000 500 300\nC {nope'))).toThrow('does not parse');
  expect(() => decodeRecording(broken('S 5 0 0 0000 500 300\nC {"type":"pause"}'))).toThrow(
    'single frame line',
  );
  expect(() => decodeRecording(text.replace('end ', 'F 3 xyz\nend '))).toThrow(
    'expected "F frame hex16"',
  );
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

test('replay calls onFrame after each frame and onEnd once at the end', () => {
  const recording = scriptedRun();
  const seen: number[] = [];
  const ended: World[] = [];
  const result = replayRun(recording, {
    onFrame: (_world, frame) => seen.push(frame),
    onEnd: (world) => ended.push(world),
  });
  expect(result).toEqual({ ok: true, frames: 160 });
  expect(seen).toEqual(Array.from({ length: 160 }, (_, index) => index + 1));
  expect(ended).toHaveLength(1);
  expect(ended[0].stats.frames).toBeGreaterThan(0);
  // A recording without frames has an end too: the fresh world.
  const empty: Recording = { config, frames: [], fingerprints: [] };
  const fresh: World[] = [];
  expect(replayRun(empty, { onEnd: (world) => fresh.push(world) })).toEqual({
    ok: true,
    frames: 0,
  });
  expect(fresh).toHaveLength(1);
  expect(fresh[0].stats.frames).toBe(0);
});

test('replay calls onFrame up to a difference, and never onEnd after one', () => {
  const tampered = decodeRecording(encodeRecording(scriptedRun()));
  const frame = tampered.frames[10];
  if (frame.kind !== 'step') throw new Error('expected a step frame');
  const right = frame.input.move.x <= 0;
  tampered.frames[10] = { ...frame, input: { ...frame.input, ...movementFrom({ right }) } };
  tampered.fingerprints[0].value = '0123456789abcdef';
  let frames = 0,
    ends = 0;
  const result = replayRun(tampered, { onFrame: () => frames++, onEnd: () => ends++ });
  expect(result.ok).toBe(false);
  expect(frames).toBe(50);
  expect(ends).toBe(0);
});

test('the async replay gives the sync result, for a whole and for a tampered recording', async () => {
  const whole = scriptedRun();
  const yields: number[] = [];
  let frames = 0,
    ends = 0;
  const result = await replayRunAsync(whole, {
    yieldEvery: 25,
    yieldNow: async () => void yields.push(frames),
    onFrame: () => frames++,
    onEnd: () => ends++,
  });
  expect(result).toEqual(replayRun(whole));
  expect(result.ok).toBe(true);
  expect(ends).toBe(1);
  expect(yields).toEqual(
    Array.from({ length: Math.floor(whole.frames.length / 25) }, (_, i) => (i + 1) * 25),
  );
  expect(yields.length).toBeGreaterThan(1);

  const tampered = decodeRecording(encodeRecording(whole));
  tampered.fingerprints[1].value = '0123456789abcdef';
  let tamperedFrames = 0,
    tamperedEnds = 0;
  const failed = await replayRunAsync(tampered, {
    yieldEvery: 10,
    onFrame: () => tamperedFrames++,
    onEnd: () => tamperedEnds++,
  });
  expect(failed).toEqual(replayRun(tampered));
  expect(failed).toMatchObject({ ok: false, frame: 100, lastMatchingFrame: 50 });
  expect(tamperedFrames).toBe(100);
  expect(tamperedEnds).toBe(0);
});

test('onCheckpoint reports every comparison with the stored and the computed value', async () => {
  const whole = scriptedRun();
  const calls: [number, string, string][] = [];
  const asyncCalls: [number, string, string][] = [];
  replayRun(whole, { onCheckpoint: (...call) => calls.push(call) });
  await replayRunAsync(whole, { onCheckpoint: (...call) => asyncCalls.push(call) });
  expect(calls.map(([frame]) => frame)).toEqual(checkpointFrames(whole.frames.length));
  expect(calls.map(([, , actual]) => actual)).toEqual(whole.fingerprints.map((f) => f.value));
  for (const [, expected, actual] of calls) expect(actual).toBe(expected);
  expect(asyncCalls).toEqual(calls);

  const tampered = decodeRecording(encodeRecording(whole));
  tampered.fingerprints[1].value = '0123456789abcdef';
  const seen: [number, string, string][] = [];
  const result = replayRun(tampered, { onCheckpoint: (...call) => seen.push(call) });
  expect(seen).toHaveLength(2);
  expect(seen.at(-1)).toEqual([100, '0123456789abcdef', whole.fingerprints[1].value]);
  expect(result).toMatchObject({ ok: false, frame: 100, actual: whole.fingerprints[1].value });
});

test('an async replay stops when its yield hook rejects', async () => {
  let frames = 0;
  await expect(
    replayRunAsync(scriptedRun(), {
      yieldEvery: 10,
      yieldNow: async () => {
        if (frames >= 30) throw new Error('abandoned');
      },
      onFrame: () => frames++,
    }),
  ).rejects.toThrow('abandoned');
  expect(frames).toBe(30);
});

test('the async replay refuses an inconsistent recording like the sync one', async () => {
  const recording = scriptedRun();
  recording.fingerprints.push({ frame: 999, value: '0123456789abcdef' });
  await expect(replayRunAsync(recording)).rejects.toThrow('Unexpected checkpoint at frame 999');
  await expect(replayRunAsync(scriptedRun(), { yieldEvery: 0 })).rejects.toThrow('yieldEvery');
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
  for (let index = 520; index < 600; index++) {
    const frame = tampered.frames[index];
    if (frame.kind !== 'step') continue;
    const { move } = frame.input;
    frame.input = { ...frame.input, move: { x: -move.x || 0, y: -move.y || 0 } };
  }
  expect(JSON.stringify(tampered.frames)).not.toBe(JSON.stringify(recording.frames));
  const result = replayRun(tampered);
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.lastMatchingFrame).toBeLessThan(result.frame);
  expect(result.lastMatchingFrame).toBe(500);
  expect(result.frame).toBe(550);
  expect(result.actual).not.toBe(result.expected);
  const message = describeReplayFailure('bot-17', result);
  expect(message).toContain('Recorded run bot-17 differs at frame 550');
  expect(message).toContain('last matching fingerprint at frame 500');
  expect(message).toContain('bun run record');
});

test('a fingerprint that is not on the checkpoint schedule is refused', () => {
  const recording = scriptedRun();
  recording.fingerprints.push({ frame: 999, value: '0123456789abcdef' });
  expect(() => replayRun(recording)).toThrow('Unexpected checkpoint at frame 999');
});

test('the checkpoint schedule is every 50 frames and the end', () => {
  expect(checkpointFrames(0)).toEqual([]);
  expect(checkpointFrames(49)).toEqual([49]);
  expect(checkpointFrames(50)).toEqual([50]);
  expect(checkpointFrames(160)).toEqual([50, 100, 150, 160]);
});

test('a recording with missing checkpoints or a cut-off text does not replay', () => {
  const text = encodeRecording(scriptedRun());
  const lines = text.split('\n');
  const withoutF = (keep: (line: string, nth: number) => boolean) => {
    let nth = 0;
    return lines.filter((line) => !line.startsWith('F ') || keep(line, nth++)).join('\n');
  };
  // Every checkpoint gone, then one gone (first, middle, last).
  expect(() => replayRun(decodeRecording(withoutF(() => false)))).toThrow(
    'Checkpoint at frame 50 is missing',
  );
  expect(() => replayRun(decodeRecording(withoutF((_, nth) => nth !== 0)))).toThrow(
    'Checkpoint at frame 50 is missing',
  );
  expect(() => replayRun(decodeRecording(withoutF((_, nth) => nth !== 1)))).toThrow(
    'Checkpoint at frame 100 is missing',
  );
  expect(() => replayRun(decodeRecording(withoutF((_, nth) => nth !== 3)))).toThrow(
    'Checkpoint at frame 160 is missing',
  );
  // Cut off after a valid F line: there is no end line.
  const firstF = lines.findIndex((line) => line.startsWith('F '));
  expect(() => decodeRecording(lines.slice(0, firstF + 1).join('\n') + '\n')).toThrow('cut off');
  // A wrong end count, and lines after the end.
  expect(() => decodeRecording(text.replace('end 160', 'end 159'))).toThrow(
    'the end line says 159 frames, the recording has 160',
  );
  expect(() => decodeRecording(text + 'A 1\n')).toThrow('the end line must be the last line');
  expect(() => decodeRecording(text.replace('end 160\n', ''))).toThrow('cut off');
});

test('a recorded run refuses a command issued during a frame', () => {
  let fired = 0;
  const driver: Driver = (world, frame) => {
    world.onCameraMove = () => {
      fired++;
      world.command({ type: 'pause' });
    };
    return {
      ...emptyInput(),
      ...movementFrom({ right: true }),
      aim: { x: 500, y: 300 + (frame % 2) },
    };
  };
  expect(() => recordRun(config, driver, { maxFrames: 30 })).toThrow(
    'takes commands only from the driver',
  );
  expect(fired).toBeGreaterThan(0);
});

test('a recorded run takes commands only from the driver, not from onFrame or reached', () => {
  const quiet: Driver = () => emptyInput();
  let called = 0;
  expect(() =>
    recordRun(config, quiet, {
      maxFrames: 10,
      onFrame: (world) => {
        called++;
        world.command({ type: 'pause' });
      },
    }),
  ).toThrow('takes commands only from the driver');
  expect(called).toBe(1);
  expect(() =>
    recordRun(config, quiet, {
      maxFrames: 10,
      reached: (world) => {
        world.command({ type: 'pause' });
        return true;
      },
    }),
  ).toThrow('takes commands only from the driver');
  expect(() => recordRun(config, quiet, { maxFrames: 10_000_001 })).toThrow('above the limit');
});

test('a creator tank with an undefined sourceCode records, and records the same as without', () => {
  // A creator tank has no encoded source: the member is absent, or present as undefined.
  const { sourceCode: _source, ...rest } = { ...STARTER, id: 'made', name: 'Made' };
  const plain: typeof STARTER = rest;
  const withUndefined = { ...plain, sourceCode: undefined };
  const record = (design: typeof plain) => {
    const driver: Driver = (world, frame) => {
      if (frame === 5) world.command({ type: 'edit-player', design });
      return { ...emptyInput(), ...movementFrom({ right: true }) };
    };
    return recordRun(
      { seed: 9, localTanks: [design], history: [STARTER], secondaryHelpSeen: false },
      driver,
      { maxFrames: 60 },
    );
  };
  const a = record(withUndefined),
    b = record(plain);
  expect(encodeRecording(a)).toBe(encodeRecording(b));
  expect(a.frames[5].commands[0]).toEqual({ type: 'edit-player', design: plain });
  expect(Object.hasOwn(a.config.localTanks[0], 'sourceCode')).toBe(false);
  expect(replayRun(decodeRecording(encodeRecording(a)))).toEqual({ ok: true, frames: 60 });
  // An undefined array element cannot be left out, so the encoder still refuses it.
  expect(() =>
    encodeRecording({
      config: { ...config, localTanks: [undefined as never] },
      frames: [],
      fingerprints: [],
    }),
  ).toThrow('not exactly representable');
});

test('a config names its enemy sources, or reads as the choice a run had before they existed', () => {
  const design = { ...STARTER, id: 'armed', name: 'Armed' };
  const driver: Driver = () => ({ ...emptyInput(), ...movementFrom({ right: true }) });
  const record = (patch: Partial<RunConfig>) =>
    recordRun(
      { seed: 4, localTanks: [design], history: [], secondaryHelpSeen: false, ...patch },
      driver,
      {
        maxFrames: 30,
      },
    );
  // No key in the text for a config without sources: a recording made before them is the same.
  const old = record({});
  expect(encodeRecording(old)).not.toContain('enemySources');
  expect(old.config.enemySources).toBeUndefined();
  // That config reads as mixed with the saved tanks, which is what it did before.
  const mixed = record({ enemySources: { mix: 'mixed', sources: ['library'] } });
  expect(replayRun(decodeRecording(encodeRecording(old)))).toEqual({ ok: true, frames: 30 });
  expect(encodeRecording(mixed)).toContain('"enemySources":{"mix":"mixed","sources":["library"]}');
  const community = decodeRecording(
    encodeRecording(record({ enemySources: { mix: 'community', sources: ['library'] } })),
  );
  expect(community.config.enemySources).toEqual({ mix: 'community', sources: ['library'] });
  expect(replayRun(community)).toEqual({ ok: true, frames: 30 });
  // The recording owns its copy.
  const given: RunConfig = {
    ...config,
    enemySources: { mix: 'builtin', sources: [] },
  };
  const copy = recordRun(given, driver, { maxFrames: 5 });
  given.enemySources!.sources.push('library');
  expect(copy.config.enemySources).toEqual({ mix: 'builtin', sources: [] });
});

test('the decoder refuses enemy sources that are not a mix and a list of names', () => {
  const header = 'soaptank-run 1';
  const configWith = (sources: unknown) =>
    `config ${JSON.stringify({ seed: 1, localTanks: [], history: [], secondaryHelpSeen: false, enemySources: sources })}`;
  const refused = (sources: unknown) =>
    expect(() => decodeRecording([header, configWith(sources), 'end 0', ''].join('\n'))).toThrow(
      'the config.enemySources must be a mix and a list of distinct source names',
    );
  refused('mixed');
  refused({ mix: 'everything', sources: [] });
  refused({ mix: 'mixed', sources: 'library' });
  refused({ mix: 'mixed', sources: [''] });
  refused({ mix: 'mixed', sources: ['library', 'library'] });
  refused({ mix: 'mixed', sources: [], extra: 1 });
});

test('the encoder refuses more frames than the limit', () => {
  const frames = { length: 10_000_001 } as RecordedFrame[];
  expect(() => encodeRecording({ config, frames, fingerprints: [] })).toThrow(
    'more than 10000000 frames',
  );
});

test('the decoder checks the shape of every design and the config, and refuses -0', () => {
  const design = { ...STARTER, id: 'armed', name: 'Armed' };
  const header = 'soaptank-run 1';
  const configWith = (patch: object) =>
    `config ${JSON.stringify({ seed: 1, localTanks: [], history: [], secondaryHelpSeen: false, ...patch })}`;
  const refused = (lines: string[], message: string) =>
    expect(() => decodeRecording([header, ...lines, ''].join('\n'))).toThrow(message);
  const frame = 'S 1 000000 500 300';
  refused([configWith({ seed: 'x' }), 'end 0'], 'seed must be a finite number');
  refused([configWith({ seed: 1e400 }).replace('null', '1e400'), 'end 0'], 'seed');
  refused([configWith({ secondaryHelpSeen: 1 }), 'end 0'], 'secondaryHelpSeen must be a boolean');
  refused([configWith({ localTanks: {} }), 'end 0'], 'localTanks must be an array');
  refused([configWith({ history: [{}] }), 'end 0'], 'the config.history[0].classId must be');
  refused(
    [configWith({ localTanks: [{ ...design, parts: [{}] }] }), 'end 0'],
    'the config.localTanks[0].parts[0].type must be a finite number',
  );
  refused([configWith({ localTanks: [{ ...design, avatar: 1 }] }), 'end 0'], '.avatar must be');
  refused([configWith({ localTanks: [{ ...design, sourceCode: 5 }] }), 'end 0'], '.sourceCode');
  refused([configWith({ localTanks: [{ ...design, id: 5 }] }), 'end 0'], '.id must be a string');
  refused([configWith({ localTanks: [{ ...design, parts: 5 }] }), 'end 0'], '.parts must be');
  // -0 and out-of-range numbers in the config text, as hand-edited text would carry them.
  refused(
    [configWith({}).replace('"seed":1', '"seed":-0'), 'end 0'],
    'the config.seed is not exactly representable',
  );
  const bad = (command: string) => [configWith({}), frame, `C ${command}`, 'end 1'];
  refused(bad('{"type":"edit-player","design":{}}'), 'the command.design.classId must be');
  refused(bad('{"type":"edit-player"}'), 'must be a design object');
  refused(
    bad(JSON.stringify({ type: 'place-upgrade', design }).replace('"life":', '"life":-0,"x":')),
    'not exactly representable',
  );
  refused(
    bad(`{"type":"set-avatar-library","designs":[{"id":"a"}]}`),
    'the command.designs[0].classId must be a finite number',
  );
  refused(
    bad(JSON.stringify({ type: 'pause', extra: 1 }).replace('1}', '1e400}')),
    'not exactly representable',
  );
  refused(
    bad('{"type":"set-favorite-tanks","ids":[1]}'),
    'a set-favorite-tanks command needs an ids array of strings',
  );
  refused(
    bad('{"type":"set-favorite-tanks"}'),
    'a set-favorite-tanks command needs an ids array of strings',
  );
  // A real design is accepted, in a command and in the config.
  const good = [
    configWith({ localTanks: [design], history: [design] }),
    frame,
    `C ${JSON.stringify({ type: 'place-upgrade', design })}`,
    `C ${JSON.stringify({ type: 'set-avatar-library', designs: [design] })}`,
    `C ${JSON.stringify({ type: 'set-favorite-tanks', ids: ['a', 'L1'] })}`,
    'end 1',
  ];
  expect(decodeRecording([header, ...good, ''].join('\n')).frames[0].commands).toHaveLength(3);
});

test('only canonical text is accepted', () => {
  const text = encodeRecording(scriptedRun());
  expect(decodeRecording(text).frames).toHaveLength(160);
  const lines = text.split('\n');
  // Two adjacent runs that the encoder would have merged.
  const adjacent = ['soaptank-run 1', lines[1], 'A 1', 'A 1', 'end 2', ''].join('\n');
  expect(() => decodeRecording(adjacent)).toThrow('not in canonical form (line 3)');
  // Extra whitespace in a JSON line.
  const spaced = text.replace('"seed":7,', '"seed": 7,');
  expect(() => decodeRecording(spaced)).toThrow('not in canonical form (line 2)');
  const command = text.replace('{"type":"pause"}', '{ "type":"pause" }');
  expect(() => decodeRecording(command)).toThrow('not in canonical form');
  // A missing final newline.
  expect(() => decodeRecording(text.slice(0, -1))).toThrow(
    `not in canonical form (line ${lines.length})`,
  );
});

test('a recording with Windows line endings is refused with a clear reason', () => {
  const text = encodeRecording(scriptedRun());
  expect(() => decodeRecording(text.replaceAll('\n', '\r\n'))).toThrow(
    'Bad recording: Windows line endings; check out with LF',
  );
});

test('a recorded run refuses a driver that issues a command and stops', () => {
  const driver: Driver = (world, frame) => {
    if (frame < 5) return emptyInput();
    world.command({ type: 'pause' });
    return 'stop';
  };
  expect(() => recordRun(config, driver, { maxFrames: 30 })).toThrow(
    'issued a command and then stopped',
  );
  // Stopping without a command is fine.
  const quiet: Driver = (_, frame) => (frame < 5 ? emptyInput() : 'stop');
  expect(recordRun(config, quiet, { maxFrames: 30 }).frames).toHaveLength(5);
});

test('the recording keeps its own copy of the config', () => {
  const design = { ...STARTER, id: 'armed', name: 'Armed' };
  const mine: RunConfig = { seed: 5, localTanks: [design], history: [], secondaryHelpSeen: false };
  const recording = recordRun(mine, scripted, { maxFrames: 60 });
  const text = encodeRecording(recording);
  const first = replayRun(recording);
  expect(first).toEqual({ ok: true, frames: 60 });
  mine.seed = 6;
  mine.localTanks[0].life += 100;
  mine.localTanks[0].name = 'Changed';
  expect(encodeRecording(recording)).toBe(text);
  expect(recording.config.seed).toBe(5);
  expect(recording.config.localTanks[0].name).toBe('Armed');
  expect(replayRun(recording)).toEqual(first);
});

test('the codec refuses what the text cannot hold exactly', () => {
  const design = { ...STARTER, id: 'armed', name: 'Armed' };
  const frameWith = (command: unknown) =>
    ({ kind: 'step', input: emptyInput(), commands: [command] }) as RecordedFrame;
  const encode = (frames: RecordedFrame[], run: RunConfig = config) =>
    encodeRecording({ config: run, frames, fingerprints: [] });
  expect(() =>
    encode([step(), frameWith({ type: 'place-upgrade', design: { ...design, speed: -0 } })]),
  ).toThrow('frame 2 command 1');
  expect(() =>
    encode([frameWith({ type: 'place-upgrade', design: { ...design, speed: NaN } })]),
  ).toThrow('not exactly representable');
  expect(() =>
    encode([frameWith({ type: 'place-upgrade', design: { ...design, name: undefined } })]),
  ).toThrow('.design.name');
  expect(() => encode([frameWith({ type: 'place-upgrade', design: new Map() })])).toThrow(
    'not exactly representable',
  );
  expect(() => encode([], { ...config, seed: Infinity })).toThrow('the config');
  expect(() => encode([], { ...config, localTanks: [{ ...design, life: -0 }] })).toThrow(
    'the config.localTanks[0].life',
  );
  expect(() => encode([step({ aim: { x: NaN, y: 0 } })])).toThrow('aim of NaN');
  expect(() => encode([step({ aim: { x: 0, y: -Infinity } })])).toThrow('aim of -Infinity');
  // An ordinary design survives.
  expect(() =>
    encode([frameWith({ type: 'place-upgrade', design }), step({ aim: { x: -0, y: 1 } })]),
  ).not.toThrow();
});

test('the decoder refuses bad commands, counts and sizes', () => {
  const [head, configLine] = encodeRecording({ config, frames: [], fingerprints: [] }).split('\n');
  const text = (...rest: string[]) => [head, configLine, ...rest, ''].join('\n');
  const frame = 'S 1 0 0 0000 500 300';
  const refused = (body: string[], message: string) =>
    expect(() => decodeRecording(text(...body))).toThrow(message);
  refused([frame, 'C {"type":"teleport"}', 'end 1'], '"teleport" is not a command type');
  refused([frame, 'C {"type":"__proto__"}', 'end 1'], 'is not a command type');
  refused([frame, 'C {"type":"pause","x":1', 'end 1'], 'does not parse');
  refused([frame, 'C []', 'end 1'], 'a command needs a type');
  refused([frame, 'C {"type":"place-upgrade"}', 'end 1'], 'must be a design object');
  refused([frame, 'C {"type":"edit-player","design":[]}', 'end 1'], 'must be a design object');
  refused(
    [frame, 'C {"type":"set-avatar-library","designs":{}}', 'end 1'],
    'needs a designs array',
  );
  expect(
    decodeRecording(
      text(frame, 'C {"type":"set-avatar-library","designs":[]}', 'C {"type":"pause"}', 'end 1'),
    ).frames[0].commands,
  ).toHaveLength(2);
  refused(['S 1.5 0 0 0000 500 300', 'end 1'], 'not a count');
  refused(['S -2 0 0 0000 500 300', 'end 1'], 'not a count');
  refused(['S 9007199254740993 0 0 0000 500 300', 'end 1'], 'not a count');
  refused(['A 1e3', 'end 1'], 'not a count');
  refused(['S 1 0 0 0000 Infinity 300', 'end 1'], 'not a number');
  refused(['S 1 0 0 0000 NaN 300', 'end 1'], 'not a number');
  refused(['S 10000001 0 0 0000 500 300', 'end 1'], 'more than 10000000 frames');
  refused(['A 6000000', 'A 5000000', 'end 1'], 'more than 10000000 frames');
  refused([frame, 'end 01'], 'the end line says 01 frames');
  // At the bound it is accepted (the frames are made).
  expect(decodeRecording(text('A 10000', 'end 10000')).frames).toHaveLength(10000);
});

test('the fingerprint sees bullets, gun counters and cached fields', () => {
  const world = createWorld(botConfig);
  for (let index = 0; index < 400 && !world.bullets.length; index++)
    world.step({ ...emptyInput(), fire: true });
  expect(world.bullets.length).toBeGreaterThan(0);
  const before = fingerprint(world);
  const bullet = world.bullets[0];
  for (const key of ['damage', 'speed', 'owner', 'age', 'life'] as const) {
    const was = bullet[key];
    bullet[key] = Number.isFinite(was) ? was + 1 : 5; // a shell lives forever: life is Infinity
    expect(fingerprint(world)).not.toBe(before);
    bullet[key] = was;
    expect(fingerprint(world)).toBe(before);
  }
  bullet.enemy = !bullet.enemy;
  expect(fingerprint(world)).not.toBe(before);
  bullet.enemy = !bullet.enemy;

  const gun = world.player.guns[0];
  gun.counter += 1;
  expect(fingerprint(world)).not.toBe(before);
  gun.counter -= 1;
  world.player.status.stun += 1;
  expect(fingerprint(world)).not.toBe(before);
  world.player.status.stun -= 1;
  expect(fingerprint(world)).toBe(before);
});

test('the fingerprint sees growth and the field the player came from, each on its own', () => {
  const world = createWorld(botConfig);
  const before = fingerprint(world);
  expect(world.growth).toBe(0);
  expect(world.cameFrom).toBeNull();
  // Only growth differs.
  world.growth = 1;
  expect(fingerprint(world)).not.toBe(before);
  world.growth = 0;
  expect(fingerprint(world)).toBe(before);
  // Only cameFrom differs: set, then each of its two numbers.
  world.cameFrom = { col: 1, row: 0 };
  const came = fingerprint(world);
  expect(came).not.toBe(before);
  world.cameFrom = { col: 2, row: 0 };
  expect(fingerprint(world)).not.toBe(came);
  world.cameFrom = { col: 1, row: 1 };
  expect(fingerprint(world)).not.toBe(came);
  world.cameFrom = { col: 1, row: 0 };
  expect(fingerprint(world)).toBe(came);
  world.cameFrom = null;
  expect(fingerprint(world)).toBe(before);
});

test('the fingerprint sees a field the player has left, live and cached', () => {
  const world = createWorld(botConfig);
  for (let index = 0; index < 5; index++) world.step(emptyInput());
  const away = { col: 1, row: 0, scale: 1, enemies: [], cleared: false, boss: false, tutorial: 1 };
  world.fields.set('1,0', away);
  const base = fingerprint(world);
  const enemy = structuredClone(world.player);
  enemy.uid = 999;
  away.enemies.push(enemy as never);
  const live = fingerprint(world);
  expect(live).not.toBe(base);
  // Removing the enemy from the live list changes it again, with the cache untouched.
  world.cache.store(away);
  const cached = fingerprint(world);
  expect(cached).not.toBe(live);
  away.enemies.pop();
  const removed = fingerprint(world);
  expect(removed).not.toBe(cached);
  away.enemies.push(enemy as never);
  expect(fingerprint(world)).toBe(cached);
  // A cached restore coordinate, the scale and the destroyed flag.
  const stored = world.cache.get(1, 0)!;
  for (const change of [
    () => (stored.enemies[0].x += 1),
    () => (stored.enemies[0].rotation += 1),
    () => (stored.scale += 1),
    () => (stored.destroyed = !stored.destroyed),
  ]) {
    change();
    expect(fingerprint(world)).not.toBe(cached);
    change();
    if (typeof stored.destroyed === 'boolean') stored.destroyed = false;
    stored.scale = 1;
    stored.enemies[0].x = enemy.x;
    stored.enemies[0].rotation = enemy.rotation;
    expect(fingerprint(world)).toBe(cached);
  }
});

test('the fingerprint sees a tank`s maximum life, reward and boss flag', () => {
  const world = createWorld(botConfig);
  for (let index = 0; index < 5; index++) world.step(emptyInput());
  const enemy = world.spawnEnemy(STARTER, { x: 100, y: 0 });
  const before = fingerprint(world);
  const maxLife = enemy.maxLife,
    reward = enemy.reward;
  for (const [change, undo] of [
    [() => (enemy.maxLife = maxLife + 1), () => (enemy.maxLife = maxLife)],
    [() => (enemy.reward = reward + 1), () => (enemy.reward = reward)],
    [() => (enemy.boss = true), () => (enemy.boss = false)],
  ]) {
    change();
    expect(fingerprint(world)).not.toBe(before);
    undo();
    expect(fingerprint(world)).toBe(before);
  }
});

test('the fingerprint sees lost parts and makes no pose', () => {
  const world = createWorld(botConfig);
  for (let index = 0; index < 5; index++) world.step(emptyInput());
  const before = fingerprint(world);
  const player = world.player;
  const key = player.design.parts[0].key;
  player.removedParts.add(key);
  const removed = fingerprint(world);
  expect(removed).not.toBe(before);
  player.removedParts.delete(key);
  player.hiddenParts.add(key);
  expect(fingerprint(world)).not.toBe(before);
  player.hiddenParts.delete(key);
  expect(fingerprint(world)).toBe(before);
  // A part key the world holds no pose for must not make a fallback pose when it is read.
  const unowned = (world.poseStore as unknown as { unowned: WeakMap<object, unknown> }).unowned;
  expect(unowned.has(player)).toBe(false);
  player.design = {
    ...player.design,
    parts: player.design.parts.map((part, at) => (at ? part : { ...part, key: 'replaced' })),
  };
  fingerprint(world);
  expect(unowned.has(player)).toBe(false);
});

test('fingerprinting every frame leaves a run identical to one never fingerprinted', () => {
  const run = (extra: boolean) => {
    let world: World | undefined;
    const driver: Driver = (w, frame) => {
      world = w;
      if (extra) fingerprint(w);
      return scripted(w, frame);
    };
    const recording = recordRun(config, driver, { maxFrames: 120 });
    return { last: recording.fingerprints.at(-1), rng: world!.rng.state };
  };
  // A fresh world's first read creates its field runtime, the same one its first step makes.
  const fresh = createWorld(config);
  const runtimes = (fresh as unknown as { runtimes: WeakMap<object, unknown> }).runtimes;
  expect(runtimes.has(fresh.field)).toBe(false);
  fingerprint(fresh);
  expect(runtimes.has(fresh.field)).toBe(true);
  expect(run(true)).toEqual(run(false));
});

test('a bot run records the bot own choices and replays them', () => {
  // The seed-17 bot first places an upgrade at frame 5541 (index 5540), from an empty start, now
  // that waves can bring a piñata (the bot shoots it, and its burst feeds the growth bar). It was
  // frame 5490 before the piñata, 5303 with one bar, and 3069 before enemies dropped the bubbles
  // their builds calculate (step K2).
  const recording = recordRun(botConfig, botDriver(), { maxFrames: 5600 });
  const types = recording.frames.flatMap((frame) => frame.commands.map((command) => command.type));
  expect(types).toEqual(['place-upgrade', 'finish-upgrade']);
  const at = recording.frames.findIndex((frame) => frame.commands.length);
  expect(at).toBeGreaterThan(0);
  expect(recording.frames[at].commands.map((command) => command.type)).toEqual([
    'place-upgrade',
    'finish-upgrade',
  ]);
  // The pilot reaches the World through the command channel only.
  const pilot = readFileSync(new URL('../tools/playthrough/pilot.ts', import.meta.url), 'utf8');
  expect(pilot).not.toMatch(
    /world\.(selectUpgrade|placeUpgrade|finishUpgrade|closeSecondaryHelp)\s*\(/,
  );
  expect(pilot).toContain("world.command({ type: 'place-upgrade'");
  const result = replayRun(decodeRecording(encodeRecording(recording)));
  expect(result).toEqual({ ok: true, frames: 5600 });
});

const targeted = RUN_SOURCES.filter((source) => !source.name.startsWith('bot-seed-'));
const sourceNamed = (name: string) => RUN_SOURCES.find((source) => source.name === name);
const TARGETED_NAME =
  /^(tier-[1-6]|weapon-[a-z-]+|boss|downgrade|escape-level-0|field-crossing|custom-enemies|sources-mixed|sources-community-only)$/;

test('every run source has a unique kebab-case name', () => {
  const names = RUN_SOURCES.map((source) => source.name);
  expect(new Set(names).size).toBe(names.length);
  for (const name of names) expect(name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  for (const source of targeted) expect(source.name).toMatch(TARGETED_NAME);
});

test('the targeted runs cover every tier, the boss, death, crossing and custom enemies', () => {
  for (const tier of [1, 2, 3, 4, 5, 6]) {
    const top = sourceNamed(`tier-${tier}`)?.config.history.at(-1);
    expect(top?.classId).toBe(tier);
    expect(top?.avatar).toBe(true);
  }
  for (const name of ['boss', 'downgrade', 'escape-level-0', 'field-crossing', 'custom-enemies'])
    expect(sourceNamed(name)).toBeDefined();
  // The boss starts at the top level, and the escape at the bottom one.
  expect(sourceNamed('boss')?.config.history).toHaveLength(7);
  expect(sourceNamed('escape-level-0')?.config.history).toEqual([]);
  expect(sourceNamed('downgrade')?.config.history.length).toBeGreaterThan(2);
  // Custom enemy tanks are enemies, and the custom avatar is one.
  const custom = sourceNamed('custom-enemies')?.config.localTanks ?? [];
  expect(custom.filter((tank) => !tank.avatar).length).toBeGreaterThanOrEqual(2);
  expect(custom.some((tank) => tank.avatar)).toBe(true);
});

test('each enemy source mix with saved tanks has a run that states its mix', () => {
  expect(sourceNamed('sources-mixed')?.config.enemySources).toEqual({
    mix: 'mixed',
    sources: ['library'],
  });
  expect(sourceNamed('sources-community-only')?.config.enemySources).toEqual({
    mix: 'community',
    sources: ['library'],
  });
  for (const name of ['sources-mixed', 'sources-community-only'])
    expect(sourceNamed(name)?.config.localTanks.length).toBeGreaterThanOrEqual(2);
});

test('every part of the catalog from 2000 up is in exactly one weapon family', () => {
  const owners = new Map<number, string[]>();
  for (const [family, { parts }] of Object.entries(WEAPON_FAMILIES))
    for (const part of parts) owners.set(part, [...(owners.get(part) ?? []), family]);
  for (const { id } of PARTS.filter((part) => part.id >= 2000 && !(part.id in NO_RULE_PARTS)))
    expect({ id, families: owners.get(id) ?? [] }).toEqual({ id, families: [expect.any(String)] });
  // Nothing in a family is a part that does not exist, and every weapon has a family.
  for (const id of owners.keys()) expect(PART_BY_ID.has(id)).toBe(true);
  for (const id of Object.keys(WEAPONS)) expect(owners.has(Number(id))).toBe(true);
});

test('the only parts without a weapon family have no rule of their own', () => {
  const simulation = new URL('../src/game/simulation/', import.meta.url);
  const code = readdirSync(simulation)
    .filter((entry) => entry.endsWith('.ts'))
    .map((entry) => readFileSync(new URL(entry, simulation), 'utf8'))
    .join('\n');
  for (const [id, reason] of Object.entries(NO_RULE_PARTS)) {
    expect(reason.length).toBeGreaterThan(10);
    expect(WEAPONS[Number(id)]).toBeUndefined();
    expect(PART_BY_ID.has(Number(id))).toBe(true);
    expect(Object.values(WEAPON_FAMILIES).some((family) => family.parts.includes(Number(id)))).toBe(
      false,
    );
    // No rule code names the part.
    expect(code).not.toMatch(new RegExp(`\\b${id}\\b`));
  }
});

test('every weapon family has a recorded run with its carrier', () => {
  const weaponRuns = new Set(
    targeted.filter((source) => source.name.startsWith('weapon-')).map((source) => source.name),
  );
  const expected = Object.keys(WEAPON_FAMILIES).map((family) => `weapon-${family}`);
  // A run for each family, and a family for each run: nothing is left out by a note.
  expect([...weaponRuns].sort()).toEqual(expected.sort());
  for (const [family, { carrier, code, parts, equipped }] of Object.entries(WEAPON_FAMILIES)) {
    expect(code.length).toBeGreaterThan(10);
    const config = sourceNamed(`weapon-${family}`)?.config;
    // The carrier is equipped with a part of the family (or the part that makes it): the avatar
    // at the top of the progression for a player weapon, the first custom tank for an enemy one.
    const carrierDesign = carrier === 'enemy' ? config?.localTanks[0] : config?.history.at(-1);
    const wanted = equipped ?? parts;
    expect({
      family,
      equips: carrierDesign?.parts.some((part) => wanted.includes(part.type)),
    }).toEqual({ family, equips: true });
    if (carrier === 'enemy') expect(carrierDesign?.avatar).toBe(false);
    else expect(config?.history.length).toBeGreaterThan(1);
  }
});

test('only the radar and the health readout are exempt from the weapon families', () => {
  expect(Object.keys(NO_RULE_PARTS).map(Number)).toEqual([5001, 5002]);
});

test('an enemy thrown out by the wall of the field is not damage by a weapon', () => {
  // The area burst and the orbitals credit life lost by an enemy. An enemy that leaves the field
  // loses all its life, and is counted as a kill and as `sumo`, so the tracker must say so. This
  // is the reviewer's case, made from a synthetic world, as the harness cannot make an enemy
  // leave the field at will.
  const enemy = (life: number, x = 0) => ({ uid: 9, life, x, y: 0, radius: 20 });
  const field = { enemies: [] as ReturnType<typeof enemy>[] };
  const world = (life: number | undefined, sumo: number, kills: number) => {
    field.enemies = life === undefined ? [] : [enemy(life)];
    return { field, stats: { sumo, kills } } as unknown as World;
  };
  const damage = new Damage();
  damage.frame(world(5, 0, 0));
  // Thrown out: gone from the field, one more kill, one more sumo.
  const thrown = damage.frame(world(undefined, 1, 1));
  expect(thrown.sumo).toBe(true);
  expect(thrown.hurt.map((e) => e.uid)).toEqual([9]);
  // Killed by a weapon: the same, without sumo.
  const again = new Damage();
  again.frame(world(5, 0, 0));
  const shot = again.frame(world(undefined, 0, 1));
  expect(shot.sumo).toBe(false);
  expect(shot.hurt.map((e) => e.uid)).toEqual([9]);
  // Hurt and alive, and a quiet frame.
  expect(again.frame(world(5, 0, 1)).hurt).toEqual([]);
  expect(again.frame(world(3, 0, 1)).hurt.map((e) => e.uid)).toEqual([9]);
});

// disabled until replays check outcomes, not frames — see #145
test.skip('a weapon run counts when its fact is seen, not the frames after it', () => {
  // The run goes on 100 frames after the fact. The fact is what is proven, so a recording that
  // ends on the frame of the fact reaches its end, and one that ends a frame before does not.
  for (const name of [
    'weapon-shell',
    'weapon-orbital',
    'weapon-infect',
    'weapon-area-burst',
    'weapon-jam',
  ]) {
    const { recording } = recordAndReplay(name);
    const atFact = recording.frames.length - 100;
    expect(cutRun(name, atFact).reached).toBe(true);
    expect(cutRun(name, atFact - 1).reached).toBe(false);
  }
  // Five runs are recorded and cut here; on a slow machine that passes the default 5 seconds.
}, 30_000);

test('the weapons of the reviewed bypasses need their own effect', () => {
  // A recording of the same start that only waits, and holds the secondary key: the bursts, the
  // infector and the orbitals go off or stay on cooldown, but hurt nothing.
  for (const name of ['weapon-orbital', 'weapon-infect', 'weapon-area-burst']) {
    const source = sourceNamed(name)!;
    const idle = recordRun(
      source.config,
      (_world, frame) => (frame < 600 ? { ...emptyInput(), fire: true, secondary: true } : 'stop'),
      { maxFrames: 600 },
    );
    expect(reachesOnReplay(source, idle)).toBe(false);
  }
});

test('a weapon run that never sees its fact fails when it is recorded', () => {
  const source = sourceNamed('weapon-shell')!;
  const run = scenario(() => ({ steer: botSteer(), facts: { never: () => false } }))();
  expect(() =>
    recordRun(source.config, run.driver, {
      maxFrames: 120,
      reached: run.reached,
      onFrame: run.observe,
    }),
  ).toThrow('did not reach its end state');
});

/** Records a source, and replays the recording the way the replay test does. */
function recordAndReplay(name: string) {
  const source = sourceNamed(name)!;
  const run = source.start();
  const recording = recordRun(source.config, run.driver, {
    maxFrames: source.maxFrames,
    reached: run.reached,
    onFrame: run.observe,
  });
  const text = encodeRecording(recording);
  const replayed = source.start();
  let end: World | undefined;
  const result = replayRun(decodeRecording(text), {
    onFrame: replayed.observe,
    onEnd: (world) => (end = world),
  });
  return { source, recording, text, result, reachedOnReplay: !!end && replayed.reached(end) };
}

test('a targeted run records, ends by itself, and reaches its end on replay', () => {
  const { source, recording, text, result, reachedOnReplay } = recordAndReplay('escape-level-0');
  expect(result).toEqual({ ok: true, frames: recording.frames.length });
  expect(recording.frames.length).toBeGreaterThan(100);
  expect(recording.frames.length).toBeLessThan(source.maxFrames);
  expect(reachedOnReplay).toBe(true);
  // Each recording gets a driver and a memory of its own: the same source gives the same bytes.
  expect(recordAndReplay('escape-level-0').text).toBe(text);
});

test('a shorter valid recording of a targeted run does not reach its facts on replay', () => {
  const { source, recording } = recordAndReplay('escape-level-0');
  const cut = Math.floor(recording.frames.length / 3);
  // A run of the same start that simply stands still: valid, replays without a difference.
  const short = recordRun(source.config, (_world, frame) => (frame < cut ? emptyInput() : 'stop'), {
    maxFrames: source.maxFrames,
  });
  const replayed = source.start();
  let end: World | undefined;
  const result = replayRun(decodeRecording(encodeRecording(short)), {
    onFrame: replayed.observe,
    onEnd: (world) => (end = world),
  });
  expect(result).toEqual({ ok: true, frames: cut });
  expect(replayed.reached(end!)).toBe(false);
});

/** Does a valid recording, replayed with the source's own `observe`, reach the source's end? */
function reachesOnReplay(source: RunSource, recording: Recording) {
  const replayed = source.start();
  let end: World | undefined;
  const result = replayRun(decodeRecording(encodeRecording(recording)), {
    onFrame: replayed.observe,
    onEnd: (world) => (end = world),
  });
  expect(result).toEqual({ ok: true, frames: recording.frames.length });
  return replayed.reached(end!);
}

/** The first `frames` frames of a source's own run, recorded through the harness. */
function cutRun(name: string, frames: number) {
  const source = sourceNamed(name)!;
  const run = source.start();
  const recording = recordRun(source.config, run.driver, {
    maxFrames: frames,
    onFrame: run.observe,
  });
  return { source, recording, reached: reachesOnReplay(source, recording) };
}

test('a tier run cut short does not reach its end, the whole one does', () => {
  expect(cutRun('tier-1', 174).reached).toBe(false);
  expect(cutRun('tier-1', 1499).reached).toBe(false);
  expect(cutRun('tier-1', 1500).reached).toBe(true);
});

test('runs that end on an event do not reach their end when cut short', () => {
  for (const [name, frames] of [
    ['downgrade', 800],
    ['custom-enemies', 1500],
    ['boss', 1500],
  ] as const) {
    const { source, recording, reached } = cutRun(name, frames);
    expect(recording.frames).toHaveLength(frames);
    expect(reachesOnReplay(source, recording)).toBe(false);
    expect(reached).toBe(false);
  }
});

test('an escape cut before its arrival does not reach its end', () => {
  const { source, recording } = recordAndReplay('escape-level-0');
  // The run goes on 100 frames after the arrival was seen.
  const arrival = recording.frames.length - 100;
  expect(cutRun('escape-level-0', arrival - 1).reached).toBe(false);
  expect(cutRun('escape-level-0', arrival).reached).toBe(true);
  expect(source.maxFrames).toBeGreaterThan(recording.frames.length);
});

test('an ordinary crossing is not taken for the escape', () => {
  // The bot leaves fields by their edge for 2,000 frames; none of it is a level 0 escape.
  const source = sourceNamed('escape-level-0')!;
  const run = scenario(() => ({ steer: botSteer(), frames: 2000 }))();
  const recording = recordRun({ ...source.config, history: [STARTER] }, run.driver, {
    maxFrames: 2000,
  });
  expect(reachesOnReplay(source, recording)).toBe(false);
});

test('a crossing through two new fields and home without damage does not reach its end', () => {
  const source = sourceNamed('field-crossing')!;
  let phase = 0,
    calm = 0;
  const driver: Driver = (world) => {
    if (world.mode !== 'playing' || world.transit) return emptyInput();
    const { col, row } = world.mapPosition;
    if (phase === 0 && col === 1) phase = 1;
    if (phase === 1 && col === 0) phase = 2;
    if (phase === 2 && row === -1) phase = 3;
    if (phase === 3 && row === 0) phase = 4;
    if (phase === 4 && calm++ > 150) return 'stop';
    if (phase === 4) return { ...emptyInput(), fire: true };
    return leaveToward(world, ['right', 'left', 'up', 'down'][phase] as 'right');
  };
  const recording = recordRun(source.config, driver, { maxFrames: 6000 });
  expect(phase).toBe(4);
  expect(reachesOnReplay(source, recording)).toBe(false);
});

test('the fingerprint sees small changes and changes nothing itself', () => {
  const world = createWorld(config);
  const driving = { ...emptyInput(), ...movementFrom({ right: true }) };
  for (let index = 0; index < 20; index++) world.step(driving);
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
  for (let index = 0; index < 20; index++) other.step(driving);
  expect(fingerprint(other)).toBe(before);
  other.visualRng.next();
  expect(fingerprint(other)).toBe(before);
});
