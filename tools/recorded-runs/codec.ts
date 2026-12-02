import type { WorldCommand } from '../../src/game/core/commands';
import type { InputFrame } from '../../src/game/core/types';
import {
  MAX_RUN_FRAMES,
  type Fingerprint,
  type RecordedFrame,
  type Recording,
  type RunConfig,
} from './recording';

/*
 * The text of a recording, one line per item:
 *
 *   soaptank-run 1
 *   config {"seed":17,...}
 *   S <count> <up><down><left><right><fire><secondary> <aim x> <aim y>
 *   A <count>
 *   C {"type":"pause"}
 *   F <frame count> <hex>
 *   end <frame count>
 *
 * The `end` line is last and holds the number of frames, so a cut-off file is told from a whole
 * one. Every JSON line must read back as exactly the value that was written.
 *
 * `S` is a run of `count` step frames with the same input, `A` a run of artwork frames. A `C`
 * line is a command of the frame line above it; a frame with commands is a run of one. Numbers
 * are written with `String`, which reads back as the same number.
 */
export const RUN_FORMAT = 'soaptank-run';
export const RUN_VERSION = 1;
export const RUN_EXTENSION = '.run.txt';

const FLAGS = ['up', 'down', 'left', 'right', 'fire', 'secondary'] as const;

/** Every command type, as a record so that a new `WorldCommand` type fails to compile here. */
const COMMAND_TYPES: Record<WorldCommand['type'], true> = {
  pause: true,
  resume: true,
  'cycle-map': true,
  'cycle-lock': true,
  'release-fire': true,
  'open-edit-offers': true,
  'cancel-edit': true,
  'place-upgrade': true,
  'edit-player': true,
  'finish-upgrade': true,
  'close-secondary-help': true,
  'continue-after-win': true,
  'set-avatar-library': true,
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function numberText(value: number) {
  if (!Number.isFinite(value)) throw new Error(`An aim of ${value} cannot be recorded`);
  return Object.is(value, -0) ? '-0' : String(value);
}

/** The first path where `value` is not what its JSON text reads back as, or undefined. */
function inexact(value: unknown, back: unknown, path: string): string | undefined {
  if (typeof value === 'number' || typeof back === 'number')
    return Object.is(value, back) ? undefined : path;
  if (Array.isArray(value)) {
    if (!Array.isArray(back) || back.length !== value.length) return path;
    for (let i = 0; i < value.length; i++) {
      const found = inexact(value[i], back[i], `${path}[${i}]`);
      if (found) return found;
    }
    return undefined;
  }
  if (typeof value === 'object' && value !== null) {
    const proto = Object.getPrototypeOf(value);
    if (!isObject(back) || (proto !== Object.prototype && proto !== null)) return path;
    const keys = Object.keys(value);
    for (const key of keys) {
      if (!Object.hasOwn(back, key)) return `${path}.${key}`;
      const found = inexact((value as Record<string, unknown>)[key], back[key], `${path}.${key}`);
      if (found) return found;
    }
    return keys.length === Object.keys(back).length ? undefined : path;
  }
  return value === back ? undefined : path;
}

/** The JSON of a value that the text reads back as exactly that value, or an error. */
function exactJson(value: unknown, where: string): string {
  const text = JSON.stringify(value);
  const bad = text === undefined ? where : inexact(value, JSON.parse(text), where);
  if (bad) throw new Error(`Cannot record ${bad}: it is not exactly representable as JSON`);
  return text;
}

const inputText = (input: InputFrame) =>
  `${FLAGS.map((flag) => (input[flag] ? '1' : '0')).join('')} ${numberText(input.aim.x)} ${numberText(input.aim.y)}`;

/** The frame line without its count, which is what makes two frames the same run. */
const frameKey = (frame: RecordedFrame) =>
  frame.kind === 'artwork' ? 'A' : `S ${inputText(frame.input)}`;

export function encodeRecording(recording: Recording): string {
  const { config } = recording;
  if (recording.frames.length > MAX_RUN_FRAMES)
    throw new Error(`Cannot record more than ${MAX_RUN_FRAMES} frames`);
  const lines = [
    `${RUN_FORMAT} ${RUN_VERSION}`,
    `config ${exactJson(
      {
        seed: config.seed,
        localTanks: config.localTanks,
        history: config.history,
        secondaryHelpSeen: config.secondaryHelpSeen,
      },
      'the config',
    )}`,
  ];
  const frames = recording.frames;
  for (let index = 0; index < frames.length;) {
    const frame = frames[index];
    let count = 1;
    if (!frame.commands.length) {
      const key = frameKey(frame);
      while (
        index + count < frames.length &&
        !frames[index + count].commands.length &&
        frameKey(frames[index + count]) === key
      )
        count++;
    }
    const [head, ...rest] = frameKey(frame).split(' ');
    lines.push([head, count, ...rest].join(' '));
    frame.commands.forEach((command, at) =>
      lines.push(`C ${exactJson(command, `frame ${index + 1} command ${at + 1}`)}`),
    );
    index += count;
  }
  for (const { frame, value } of recording.fingerprints) lines.push(`F ${frame} ${value}`);
  lines.push(`end ${frames.length}`);
  return lines.join('\n') + '\n';
}

function fail(line: number, message: string): never {
  throw new Error(`Bad recording, line ${line}: ${message}`);
}

function count(text: string, line: number) {
  if (!/^[1-9]\d*$/.test(text) || !Number.isSafeInteger(Number(text)))
    fail(line, `"${text}" is not a count`);
  return Number(text);
}

/** What the encoder refuses, refused on the way in: `-0`, and numbers JSON reads as `null`. */
function exact(value: unknown, line: number, where: string) {
  const bad = inexact(value, JSON.parse(JSON.stringify(value)), where);
  if (bad) fail(line, `${bad} is not exactly representable (-0, or a number out of range)`);
}

/** The members a design must have, with their types, as `TankDesign` and `TankPart` say. */
const DESIGN_NUMBERS = ['classId', 'life', 'reward', 'speed', 'difficulty'] as const;
const DESIGN_STRINGS = ['id', 'name', 'author'] as const;
const PART_NUMBERS = ['type', 'x', 'y', 'rotation', 'scale', 'radius'] as const;
const PART_STRINGS = ['key', 'twin'] as const;

function checkMembers(
  value: Record<string, unknown>,
  numbers: readonly string[],
  strings: readonly string[],
  line: number,
  path: string,
) {
  for (const key of numbers)
    if (typeof value[key] !== 'number' || !Number.isFinite(value[key]))
      fail(line, `${path}.${key} must be a finite number`);
  for (const key of strings)
    if (typeof value[key] !== 'string') fail(line, `${path}.${key} must be a string`);
}

/** One validator for every design a recording carries: its config's and its commands'. */
function checkDesign(design: unknown, line: number, path: string) {
  if (!isObject(design)) fail(line, `${path} must be a design object`);
  checkMembers(design, DESIGN_NUMBERS, DESIGN_STRINGS, line, path);
  if (typeof design.avatar !== 'boolean') fail(line, `${path}.avatar must be a boolean`);
  if (design.sourceCode !== undefined && typeof design.sourceCode !== 'string')
    fail(line, `${path}.sourceCode must be a string when present`);
  if (!Array.isArray(design.parts)) fail(line, `${path}.parts must be an array`);
  design.parts.forEach((part: unknown, at) => {
    if (!isObject(part)) fail(line, `${path}.parts[${at}] must be a part object`);
    checkMembers(part, PART_NUMBERS, PART_STRINGS, line, `${path}.parts[${at}]`);
  });
}

function checkDesigns(designs: unknown, line: number, path: string) {
  if (!Array.isArray(designs)) fail(line, `${path} must be an array`);
  designs.forEach((design, at) => checkDesign(design, line, `${path}[${at}]`));
}

function checkCommand(command: unknown, line: number): WorldCommand {
  if (!isObject(command) || typeof command.type !== 'string') fail(line, 'a command needs a type');
  if (!Object.hasOwn(COMMAND_TYPES, command.type))
    fail(line, `"${command.type}" is not a command type`);
  exact(command, line, 'the command');
  if (command.type === 'place-upgrade' || command.type === 'edit-player')
    checkDesign(command.design, line, 'the command.design');
  if (command.type === 'set-avatar-library') {
    if (!Array.isArray(command.designs))
      fail(line, 'a set-avatar-library command needs a designs array');
    checkDesigns(command.designs, line, 'the command.designs');
  }
  return command as WorldCommand;
}

function checkConfig(config: unknown, line: number): RunConfig {
  if (!isObject(config)) fail(line, 'the config is not a run config');
  exact(config, line, 'the config');
  if (typeof config.seed !== 'number' || !Number.isFinite(config.seed))
    fail(line, 'the config.seed must be a finite number');
  if (typeof config.secondaryHelpSeen !== 'boolean')
    fail(line, 'the config.secondaryHelpSeen must be a boolean');
  checkDesigns(config.localTanks, line, 'the config.localTanks');
  checkDesigns(config.history, line, 'the config.history');
  return config as unknown as RunConfig;
}

function value(text: string, line: number) {
  const parsed = Number(text);
  if (!Number.isFinite(parsed) || (text !== '-0' && String(parsed) !== text))
    fail(line, `"${text}" is not a number as the format writes it`);
  return parsed;
}

function json<T>(text: string, line: number): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    fail(line, 'the JSON does not parse');
  }
}

export function decodeRecording(text: string): Recording {
  if (text.includes('\r'))
    throw new Error('Bad recording: Windows line endings; check out with LF');
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  if (lines[0] !== `${RUN_FORMAT} ${RUN_VERSION}`)
    throw new Error(
      `Not a ${RUN_FORMAT} ${RUN_VERSION} recording (first line: "${(lines[0] ?? '').slice(0, 40)}")`,
    );
  if (!lines[1]?.startsWith('config ')) fail(2, 'expected the config line');
  const config = checkConfig(json<unknown>(lines[1].slice(7), 2), 2);

  const frames: RecordedFrame[] = [];
  const fingerprints: Fingerprint[] = [];
  // The frames of the latest frame line, which a C line adds a command to.
  let open: RecordedFrame | undefined;
  let ended = false;
  // The frames the lines so far will expand to, checked before anything is expanded.
  let total = 0;
  const grow = (run: number, line: number) => {
    total += run;
    if (total > MAX_RUN_FRAMES) fail(line, `the recording has more than ${MAX_RUN_FRAMES} frames`);
  };
  for (let index = 2; index < lines.length; index++) {
    const number = index + 1,
      line = lines[index];
    const parts = line.split(' ');
    switch (parts[0]) {
      case 'S': {
        if (parts.length !== 5) fail(number, 'expected "S count flags aim-x aim-y"');
        if (!/^[01]{6}$/.test(parts[2])) fail(number, `"${parts[2]}" is not six 0/1 flags`);
        const flags = parts[2];
        const input = {
          up: flags[0] === '1',
          down: flags[1] === '1',
          left: flags[2] === '1',
          right: flags[3] === '1',
          fire: flags[4] === '1',
          secondary: flags[5] === '1',
          aim: { x: value(parts[3], number), y: value(parts[4], number) },
        } satisfies InputFrame;
        const run = count(parts[1], number);
        grow(run, number);
        for (let i = 0; i < run; i++)
          frames.push({
            kind: 'step',
            input: { ...input, aim: { ...input.aim } },
            commands: [],
          });
        open = run === 1 ? frames.at(-1) : undefined;
        break;
      }
      case 'A': {
        if (parts.length !== 2) fail(number, 'expected "A count"');
        const run = count(parts[1], number);
        grow(run, number);
        for (let i = 0; i < run; i++) frames.push({ kind: 'artwork', commands: [] });
        open = run === 1 ? frames.at(-1) : undefined;
        break;
      }
      case 'C': {
        if (!open) fail(number, 'a command needs a single frame line above it');
        open.commands.push(checkCommand(json<unknown>(line.slice(2), number), number));
        break;
      }
      case 'F': {
        if (
          parts.length !== 3 ||
          !/^[1-9]\d*$/.test(parts[1]) ||
          !Number.isSafeInteger(Number(parts[1])) ||
          !/^[0-9a-f]{16}$/.test(parts[2])
        )
          fail(number, 'expected "F frame hex16"');
        fingerprints.push({ frame: Number(parts[1]), value: parts[2] });
        open = undefined;
        break;
      }
      case 'end': {
        if (parts.length !== 2) fail(number, 'expected "end frame-count"');
        if (index !== lines.length - 1) fail(number, 'the end line must be the last line');
        // A run with no frames has an end of 0, which no other count may be.
        if (!/^(0|[1-9]\d*)$/.test(parts[1]) || Number(parts[1]) !== frames.length)
          fail(number, `the end line says ${parts[1]} frames, the recording has ${frames.length}`);
        ended = true;
        break;
      }
      default:
        fail(number, `unknown line "${line.slice(0, 40)}"`);
    }
  }
  if (!ended) fail(lines.length + 1, 'there is no end line: the recording is cut off');
  const recording = { config, frames, fingerprints };
  // Only the text the encoder writes is accepted, so that one recording has one text.
  const canonical = encodeRecording(recording).split('\n');
  const given = text.split('\n');
  for (let i = 0; i < Math.max(canonical.length, given.length); i++)
    if (canonical[i] !== given[i])
      throw new Error(`Bad recording: not in canonical form (line ${i + 1})`);
  return recording;
}
