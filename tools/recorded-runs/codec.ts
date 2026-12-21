import type { WorldCommand } from '../../src/game/core/commands';
import { SOURCE_MIXES } from '../../src/game/core/enemy-sources';
import { movementFrom } from '../../src/game/core/movement';
import type { InputFrame, Movement } from '../../src/game/core/types';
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
 *   soaptank-run 2
 *   config {"seed":17,...}
 *   S <count> <move x> <move y> <held x><held y><fire><secondary> <aim x> <aim y> [<tx> <ty>]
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
 *
 * The two last numbers of an `S` line are there only when the input has a teleport point of its
 * own (an aim stick's push); a line without them reads and is written as it always was.
 *
 * Version 1 is still read. Its `S` line has four direction flags in place of the movement:
 * `S <count> <up><down><left><right><fire><secondary> <aim x> <aim y>`. The encoder writes only
 * version 2.
 */
export const RUN_FORMAT = 'soaptank-run';
export const RUN_VERSION = 2;
export const RUN_EXTENSION = '.run.txt';

type Version = 1 | typeof RUN_VERSION;
const VERSIONS: readonly Version[] = [1, RUN_VERSION];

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
  'set-favorite-tanks': true,
  'arena-spawn-enemy': true,
  'arena-damage-target': true,
  'arena-invulnerable': true,
  'arena-enemy-fire': true,
  'dev-invisible': true,
  'dev-invulnerable': true,
  'dev-enemy-fire': true,
  'dev-heal': true,
  'dev-growth': true,
  'dev-rank-up': true,
  'dev-unlock-all': true,
  'dev-kill-self': true,
  'dev-teleport': true,
  'dev-pull-bubbles': true,
  'dev-clear-field': true,
  'dev-spawn-enemy': true,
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

const bits = (...flags: boolean[]) => flags.map((flag) => (flag ? '1' : '0')).join('');

/** What is wrong with a movement, or undefined: what the input record promises. */
function movementProblem({ move, held }: Movement) {
  if (!(Math.sqrt(move.x * move.x + move.y * move.y) <= 1))
    return `the movement ${move.x},${move.y} is longer than 1`;
  if ((held.x && move.x !== 0) || (held.y && move.y !== 0))
    return 'an axis with both directions held must not move';
  return undefined;
}

function inputText(input: InputFrame, version: Version) {
  const { move, held, fire, secondary } = input;
  const aim = `${numberText(input.aim.x)} ${numberText(input.aim.y)}`;
  // Only for the canonical check of a version 1 text, whose movements came from its flags.
  if (version === 1)
    return `${bits(move.y < 0 || held.y, move.y > 0 || held.y, move.x < 0 || held.x, move.x > 0 || held.x, fire, secondary)} ${aim}`;
  const problem = movementProblem(input);
  if (problem) throw new Error(`Cannot record the input: ${problem}`);
  const teleport = input.teleport
    ? ` ${numberText(input.teleport.x)} ${numberText(input.teleport.y)}`
    : '';
  return `${numberText(move.x)} ${numberText(move.y)} ${bits(held.x, held.y, fire, secondary)} ${aim}${teleport}`;
}

/** The frame line without its count, which is what makes two frames the same run. */
const frameKey = (frame: RecordedFrame, version: Version) =>
  frame.kind === 'artwork' ? 'A' : `S ${inputText(frame.input, version)}`;

export const encodeRecording = (recording: Recording): string => textOf(recording, RUN_VERSION);

function textOf(recording: Recording, version: Version): string {
  const { config } = recording;
  if (recording.frames.length > MAX_RUN_FRAMES)
    throw new Error(`Cannot record more than ${MAX_RUN_FRAMES} frames`);
  const lines = [
    `${RUN_FORMAT} ${version}`,
    `config ${exactJson(
      {
        seed: config.seed,
        localTanks: config.localTanks,
        history: config.history,
        secondaryHelpSeen: config.secondaryHelpSeen,
        // Only a run that names its enemy sources has the key, so older recordings keep their text.
        ...(config.enemySources ? { enemySources: config.enemySources } : {}),
        // Only an arena run has the key, so every other recording keeps its text.
        ...(config.arena ? { arena: true } : {}),
        // Only a run of the photoreal test's planned transit has the key.
        ...(config.journey ? { journey: true } : {}),
        // Only a run made with the developer tools on has the key.
        ...(config.devTools ? { devTools: true } : {}),
      },
      'the config',
    )}`,
  ];
  const frames = recording.frames;
  for (let index = 0; index < frames.length;) {
    const frame = frames[index];
    let count = 1;
    if (!frame.commands.length) {
      const key = frameKey(frame, version);
      while (
        index + count < frames.length &&
        !frames[index + count].commands.length &&
        frameKey(frames[index + count], version) === key
      )
        count++;
    }
    const [head, ...rest] = frameKey(frame, version).split(' ');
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
  if (
    command.type === 'set-favorite-tanks' &&
    !(Array.isArray(command.ids) && command.ids.every((id) => typeof id === 'string'))
  )
    fail(line, 'a set-favorite-tanks command needs an ids array of strings');
  const point = (at: unknown) => {
    if (!isObject(at)) fail(line, 'the command.at must be a point');
    checkMembers(at, ['x', 'y'], [], line, 'the command.at');
  };
  if (command.type === 'arena-spawn-enemy') {
    checkMembers(command, [], ['id'], line, 'the command');
    point(command.at);
  }
  if (command.type === 'arena-damage-target' && command.at !== null) point(command.at);
  if (
    (command.type === 'arena-invulnerable' || command.type === 'arena-enemy-fire') &&
    typeof command.on !== 'boolean'
  )
    fail(line, 'the command.on must be a boolean');
  return command as WorldCommand;
}

function checkConfig(config: unknown, line: number): RunConfig {
  if (!isObject(config)) fail(line, 'the config is not a run config');
  exact(config, line, 'the config');
  if (typeof config.seed !== 'number' || !Number.isFinite(config.seed))
    fail(line, 'the config.seed must be a finite number');
  if (typeof config.secondaryHelpSeen !== 'boolean')
    fail(line, 'the config.secondaryHelpSeen must be a boolean');
  if (config.arena !== undefined && config.arena !== true)
    fail(line, 'the config.arena must be true when present');
  if (config.journey !== undefined && config.journey !== true)
    fail(line, 'the config.journey must be true when present');
  if (config.devTools !== undefined && config.devTools !== true)
    fail(line, 'the config.devTools must be true when present');
  if (config.enemySources !== undefined) {
    const { enemySources } = config;
    const fine =
      isObject(enemySources) &&
      Object.keys(enemySources).length === 2 &&
      SOURCE_MIXES.some((mix) => mix === enemySources.mix) &&
      Array.isArray(enemySources.sources) &&
      enemySources.sources.every((id) => typeof id === 'string' && id.length > 0) &&
      new Set(enemySources.sources).size === enemySources.sources.length;
    if (!fine)
      fail(line, 'the config.enemySources must be a mix and a list of distinct source names');
  }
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

/** The input of an `S` line, split at its spaces. */
function stepInput(parts: string[], version: Version, line: number): InputFrame {
  const old = version === 1;
  const teleports = !old && parts.length === 9;
  if (parts.length !== (old ? 5 : 7) && !teleports)
    fail(
      line,
      old
        ? 'expected "S count flags aim-x aim-y"'
        : 'expected "S count move-x move-y flags aim-x aim-y", with or without a teleport point',
    );
  const text = parts[old ? 2 : 4];
  if (!(old ? /^[01]{6}$/ : /^[01]{4}$/).test(text))
    fail(line, `"${text}" is not ${old ? 'six' : 'four'} 0/1 flags`);
  const flags = [...text].map((flag) => flag === '1');
  const point = (at: number) => ({ x: value(parts[at], line), y: value(parts[at + 1], line) });
  const aim = point(old ? 3 : 5);
  if (old) {
    const [up, down, left, right, fire, secondary] = flags;
    return { ...movementFrom({ up, down, left, right }), fire, secondary, aim };
  }
  const [heldX, heldY, fire, secondary] = flags;
  const input: InputFrame = {
    move: { x: value(parts[2], line), y: value(parts[3], line) },
    held: { x: heldX, y: heldY },
    fire,
    secondary,
    aim,
    ...(teleports && { teleport: point(7) }),
  };
  const problem = movementProblem(input);
  if (problem) fail(line, problem);
  return input;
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
  const version = VERSIONS.find((known) => lines[0] === `${RUN_FORMAT} ${known}`);
  if (!version)
    throw new Error(
      `Not a ${RUN_FORMAT} ${VERSIONS.join(' or ')} recording (first line: "${(lines[0] ?? '').slice(0, 40)}")`,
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
        const input = stepInput(parts, version, number);
        const run = count(parts[1], number);
        grow(run, number);
        for (let i = 0; i < run; i++)
          frames.push({
            kind: 'step',
            input: {
              ...input,
              move: { ...input.move },
              held: { ...input.held },
              aim: { ...input.aim },
              ...(input.teleport && { teleport: { ...input.teleport } }),
            },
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
  // Only the text the encoder writes for this version is accepted, so that one recording has one
  // text per version.
  const canonical = textOf(recording, version).split('\n');
  const given = text.split('\n');
  for (let i = 0; i < Math.max(canonical.length, given.length); i++)
    if (canonical[i] !== given[i])
      throw new Error(`Bad recording: not in canonical form (line ${i + 1})`);
  return recording;
}
