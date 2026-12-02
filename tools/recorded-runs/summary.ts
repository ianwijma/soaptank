import { readFileSync } from 'node:fs';
import { decodeRecording } from './codec';

/**
 * Prints what a stored recording says about itself, as JSON, for tests that run in Node (the
 * browser specs cannot load the game's rules there, but can run this with Bun).
 * Usage: bun tools/recorded-runs/summary.ts recordings/<name>.run.txt
 */
export interface RecordingSummary {
  frames: number;
  checkpoints: number;
  firstFingerprint: { frame: number; value: string };
  lastFingerprint: { frame: number; value: string };
}

const file = process.argv[2];
if (!file) throw new Error('Usage: bun tools/recorded-runs/summary.ts <recording file>');
const recording = decodeRecording(readFileSync(file, 'utf8'));
const summary: RecordingSummary = {
  frames: recording.frames.length,
  checkpoints: recording.fingerprints.length,
  firstFingerprint: recording.fingerprints[0],
  lastFingerprint: recording.fingerprints.at(-1)!,
};
console.log(JSON.stringify(summary));
