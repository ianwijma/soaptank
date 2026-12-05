import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { RUN_EXTENSION, encodeRecording } from './codec';
import { recordRun } from './run';
import { RUN_SOURCES } from './sources';

// `bun run record` re-records every run. `bun run record <name>...` only the named ones.
// The folder comes from this module's place, not from the working directory, and every file is
// a plain path inside it (never a URL, where a name could carry `#` or `?`).
const folder = join(import.meta.dir, '..', '..', 'recordings');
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

// Record everything first, in memory. Nothing on disk changes unless every run succeeded.
interface Result {
  name: string;
  file: string;
  text: string;
  frames: number;
  seconds: string;
  state: 'new file' | 'byte-identical' | 'CHANGED';
}
const results: Result[] = [];
for (const source of sources) {
  const started = performance.now();
  try {
    const { driver, observe, reached } = source.start();
    const recording = recordRun(source.config, driver, {
      maxFrames: source.maxFrames,
      reached,
      onFrame: observe,
    });
    const file = join(folder, `${source.name}${RUN_EXTENSION}`);
    const text = encodeRecording(recording);
    results.push({
      name: source.name,
      file,
      text,
      frames: recording.frames.length,
      seconds: ((performance.now() - started) / 1000).toFixed(1),
      state: !existsSync(file)
        ? 'new file'
        : readFileSync(file, 'utf8') === text
          ? 'byte-identical'
          : 'CHANGED',
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`${source.name}: recording failed, no file was changed. ${reason}`);
    process.exit(1);
  }
}

// Each changed file goes to a temporary name in the same folder and is then renamed over its
// target. The temporary names do not end in the run extension, so nothing mistakes them for runs.
mkdirSync(folder, { recursive: true });
const temporary: string[] = [];
try {
  const pending: { file: string; temp: string }[] = [];
  for (const result of results) {
    if (result.state === 'byte-identical') continue;
    const temp = `${result.file}.tmp-${process.pid}`;
    temporary.push(temp);
    writeFileSync(temp, result.text);
    pending.push({ file: result.file, temp });
  }
  for (const { file, temp } of pending) renameSync(temp, file);
} catch (error) {
  for (const temp of temporary) rmSync(temp, { force: true });
  throw error;
}
for (const result of results)
  console.log(`${result.name}: ${result.frames} frames, ${result.seconds} s, ${result.state}`);

// Only a full re-record removes files, so the folder and the source list cannot drift. Only
// regular files with the run extension and no source are removed.
if (!wanted.length) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(RUN_EXTENSION)) continue;
    if (names.includes(entry.name.slice(0, -RUN_EXTENSION.length))) continue;
    unlinkSync(join(folder, entry.name));
    console.log(`${entry.name}: removed, no source owns it`);
  }
}
