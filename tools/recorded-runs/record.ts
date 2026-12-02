import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { RUN_EXTENSION, encodeRecording } from './codec';
import { recordRun } from './run';
import { RUN_SOURCES } from './sources';

// `bun run record` re-records every run. `bun run record <name>...` only the named ones.
const folder = new URL('../../recordings/', import.meta.url);
const names = RUN_SOURCES.map((source) => source.name);
const wanted = process.argv.slice(2);

const unknown = wanted.filter((name) => !names.includes(name));
if (unknown.length) {
  console.error(`Unknown run: ${unknown.join(', ')}. Valid names: ${names.join(', ')}`);
  process.exit(1);
}

const sources = wanted.length
  ? RUN_SOURCES.filter((source) => wanted.includes(source.name))
  : RUN_SOURCES;
mkdirSync(folder, { recursive: true });

for (const source of sources) {
  const file = new URL(`${source.name}${RUN_EXTENSION}`, folder);
  const started = performance.now();
  const recording = recordRun(source.config, source.driver(), {
    maxFrames: source.maxFrames,
    reached: source.reached,
  });
  const text = encodeRecording(recording);
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  const state = !existsSync(file)
    ? 'new file'
    : readFileSync(file, 'utf8') === text
      ? 'byte-identical'
      : 'CHANGED';
  if (state !== 'byte-identical') writeFileSync(file, text);
  console.log(`${source.name}: ${recording.frames.length} frames, ${seconds} s, ${state}`);
}

// Only a full re-record removes files, so the folder and the source list cannot drift.
if (!wanted.length) {
  for (const entry of readdirSync(folder)) {
    if (entry.endsWith(RUN_EXTENSION) && !names.includes(entry.slice(0, -RUN_EXTENSION.length))) {
      unlinkSync(new URL(entry, folder));
      console.log(`${entry}: removed, no source owns it`);
    }
  }
}
