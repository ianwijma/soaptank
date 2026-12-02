import { decodeRecording } from '../recorded-runs/codec';
import { describeReplayFailure, replayRunAsync, type ReplayResult } from '../recorded-runs/run';

export interface RecordedRunReport {
  name: string;
  frames: number;
  ok: boolean;
  /** The number of fingerprints compared (all of them when the replay was ok). */
  checkpoints: number;
  firstFingerprint: string | undefined;
  lastFingerprint: string | undefined;
  mismatch?: { frame: number; expected: string; actual: string; lastMatchingFrame: number };
  milliseconds: number;
  userAgent: string;
  /** `describeReplayFailure` for this result. */
  description: string;
}

/**
 * Replays a stored recording in this page, with the rules and fingerprints the Bun test uses.
 * The text is the committed file as the fixture server sends it. With `tamper`, one hex digit
 * of the fingerprint at frame 50 is flipped before decoding, which a replay must report.
 */
export async function replayStoredRun(
  name: string,
  tamper: boolean,
  progress: (text: string) => void,
): Promise<RecordedRunReport> {
  const response = await fetch(`/recordings/${name}.run.txt`);
  if (!response.ok) throw new Error(`Could not load recording ${name}: ${response.status}`);
  let text = await response.text();
  if (tamper) {
    const line = /^F 50 ([0-9a-f])/m.exec(text);
    if (!line) throw new Error('The recording has no fingerprint at frame 50');
    const at = line.index + 5;
    text = `${text.slice(0, at)}${text[at] === '0' ? '1' : '0'}${text.slice(at + 1)}`;
  }
  const recording = decodeRecording(text);
  // A task boundary without setTimeout's clamp on nested timers, as the playthrough uses.
  const channel = new MessageChannel();
  const yieldNow = () =>
    new Promise<void>((resolve) => {
      channel.port1.onmessage = () => resolve();
      channel.port2.postMessage(null);
    });
  const total = recording.frames.length;
  const started = performance.now();
  const result: ReplayResult = await replayRunAsync(recording, {
    yieldEvery: 50,
    yieldNow,
    onFrame: (_world, frame) => {
      if (frame % 5000 === 0) progress(`Replay · frame ${frame} of ${total}`);
    },
  });
  const milliseconds = Math.round(performance.now() - started);
  channel.port1.close();
  const checkpoints = result.ok
    ? recording.fingerprints.length
    : recording.fingerprints.findIndex((fingerprint) => fingerprint.frame === result.frame) + 1;
  return {
    name,
    frames: result.ok ? result.frames : total,
    ok: result.ok,
    checkpoints,
    firstFingerprint: recording.fingerprints[0]?.value,
    lastFingerprint: recording.fingerprints.at(-1)?.value,
    ...(result.ok
      ? {}
      : {
          mismatch: {
            frame: result.frame,
            expected: result.expected,
            actual: result.actual,
            lastMatchingFrame: result.lastMatchingFrame,
          },
        }),
    milliseconds,
    userAgent: navigator.userAgent,
    description: describeReplayFailure(name, result),
  };
}
