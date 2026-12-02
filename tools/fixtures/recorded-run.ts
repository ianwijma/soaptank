import { decodeRecording } from '../recorded-runs/codec';
import { describeReplayFailure, replayRunAsync, type ReplayResult } from '../recorded-runs/run';

/** Everything in the report comes from what this page's replay actually did. */
export interface RecordedRunReport {
  name: string;
  /** Frames this page replayed. */
  frames: number;
  ok: boolean;
  /** The number of fingerprints this page compared, the differing one included. */
  checkpoints: number;
  /** The first and last fingerprint this page's world computed (not the stored ones). */
  firstFingerprint: string | undefined;
  lastFingerprint: string | undefined;
  /** The frame of the last comparison. */
  lastComparedFrame: number;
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
 * `isCurrent` says whether this replay is still wanted; once it is not, the replay stops at its
 * next yield, `progress` is not called again and the result is `undefined`.
 */
export async function replayStoredRun(
  name: string,
  tamper: boolean,
  progress: (text: string) => void,
  isCurrent: () => boolean = () => true,
): Promise<RecordedRunReport | undefined> {
  const response = await fetch(`/recordings/${name}.run.txt`);
  if (!response.ok) throw new Error(`Could not load recording ${name}: ${response.status}`);
  let text = await response.text();
  if (!isCurrent()) return undefined;
  if (tamper) {
    const line = /^F 50 ([0-9a-f])/m.exec(text);
    if (!line) throw new Error('The recording has no fingerprint at frame 50');
    const at = line.index + 5;
    text = `${text.slice(0, at)}${text[at] === '0' ? '1' : '0'}${text.slice(at + 1)}`;
  }
  const recording = decodeRecording(text);
  // A task boundary without setTimeout's clamp on nested timers, as the playthrough uses.
  const channel = new MessageChannel();
  const abandoned = new Error('Replay abandoned');
  const yieldNow = () =>
    new Promise<void>((resolve, reject) => {
      channel.port1.onmessage = () => (isCurrent() ? resolve() : reject(abandoned));
      channel.port2.postMessage(null);
    });
  const total = recording.frames.length;
  let framesReplayed = 0,
    checkpoints = 0,
    lastComparedFrame = 0,
    firstFingerprint: string | undefined,
    lastFingerprint: string | undefined;
  const started = performance.now();
  let result: ReplayResult;
  try {
    result = await replayRunAsync(recording, {
      yieldEvery: 50,
      yieldNow,
      onFrame: (_world, frame) => {
        framesReplayed = frame;
        if (frame % 5000 === 0 && isCurrent()) progress(`Replay · frame ${frame} of ${total}`);
      },
      onCheckpoint: (frame, _expected, actual) => {
        checkpoints++;
        lastComparedFrame = frame;
        firstFingerprint ??= actual;
        lastFingerprint = actual;
      },
    });
  } catch (error) {
    if (error === abandoned) return undefined;
    throw error;
  } finally {
    channel.port1.close();
  }
  const milliseconds = Math.round(performance.now() - started);
  return {
    name,
    frames: framesReplayed,
    ok: result.ok,
    checkpoints,
    firstFingerprint,
    lastFingerprint,
    lastComparedFrame,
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
