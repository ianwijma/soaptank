'use client';
import { useEffect, useRef, useState } from 'react';
import { buildInfo } from '../build-info';
import {
  browserFeedbackClient,
  browserFeedbackDetails,
  type FeedbackCheck,
} from '@/game/services/feedback-client';
import { browserDeviceInfo, perfMonitor, type PerfSnapshot } from '@/game/services/perf-monitor';
import {
  deviceLine,
  gzipPerformanceReport,
  performanceMessage,
  toPerformanceReport,
} from '@/game/services/perf-report';
import { PerfGraph } from './perf-graph';

export type PanelSize = 2 | 3;

const mb = (bytes: number | null | undefined) =>
  bytes === null || bytes === undefined ? 'n/a' : `${(bytes / 1048576).toFixed(0)} MB`;
const TOP_LEVEL = [
  'tanks.player',
  'tanks.allies',
  'tanks.enemies',
  'bullets',
  'bubbles',
  'effects',
];

type Send =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'sent'; issue: number }
  | { kind: 'failed'; why: string };

/** The performance panel at sizes 2 and 3 (size 1 is the button). */
export function PerfPanel({
  snapshot,
  size,
  onCycle,
}: {
  snapshot: PerfSnapshot;
  size: PanelSize;
  onCycle: () => void;
}) {
  const [send, setSend] = useState<Send>({ kind: 'idle' });
  const widget = useRef<HTMLDivElement>(null);
  const check = useRef<FeedbackCheck | null>(null);
  const [, redraw] = useState(0);
  useEffect(() => () => check.current?.remove(), []);
  const recording = snapshot.recording;
  const finished = recording.active ? null : perfMonitor.lastRecording();
  const censusEntries = Object.entries(snapshot.census);

  const record = () => {
    const canvas = document.querySelector('canvas');
    perfMonitor.startRecording(
      browserDeviceInfo({
        canvas: canvas ? { width: canvas.width, height: canvas.height } : null,
      }),
      performance.now(),
    );
    setSend({ kind: 'idle' });
    redraw((n) => n + 1);
  };
  const stop = () => {
    perfMonitor.stopRecording(performance.now());
    redraw((n) => n + 1);
  };
  const file = async () => {
    if (!finished) return null;
    const blob = await gzipPerformanceReport(toPerformanceReport(finished));
    return typeof blob === 'string' ? null : blob;
  };
  const download = async () => {
    const blob = await file();
    if (!blob) return setSend({ kind: 'failed', why: 'The recording could not be zipped.' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'performance.json.gz';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  const sendReport = async () => {
    if (!finished || send.kind === 'sending') return;
    setSend({ kind: 'sending' });
    try {
      const blob = await file();
      if (!blob) return setSend({ kind: 'failed', why: 'The recording could not be zipped.' });
      const client = browserFeedbackClient();
      const key = await client.siteKey();
      if (key === null || !widget.current)
        return setSend({
          kind: 'failed',
          why: 'Feedback cannot be sent right now. Download the file instead.',
        });
      check.current?.remove();
      check.current = client.startCheck(key, widget.current, () => {});
      const answer = await check.current.token();
      if ('failure' in answer)
        return setSend({ kind: 'failed', why: 'The bot check failed. Download the file instead.' });
      const { address, ...browser } = browserFeedbackDetails();
      const outcome = await client.sendPerformanceReport({
        message: performanceMessage(finished),
        details: { build: buildInfo(), page: { address }, ...browser },
        token: answer.token,
        file: blob,
      });
      setSend(
        outcome.kind === 'sent'
          ? { kind: 'sent', issue: outcome.issue }
          : {
              kind: 'failed',
              why:
                outcome.kind === 'unavailable'
                  ? 'Feedback cannot be sent right now. Download the file instead.'
                  : 'The report was not sent.',
            },
      );
    } catch {
      setSend({ kind: 'failed', why: 'The report was not sent.' });
    } finally {
      check.current?.remove();
      check.current = null;
    }
  };

  return (
    <div className={`dev-panel dev-panel-${size}`} role="region" aria-label="Performance">
      <button type="button" className="dev-panel-header" onClick={onCycle}>
        Performance · {snapshot.fps} FPS
      </button>
      <div className="dev-panel-body">
        <PerfGraph series={snapshot.fpsSeries} />
        <p>
          Heap {snapshot.heap ? `${mb(snapshot.heap.used)} of ${mb(snapshot.heap.limit)}` : 'n/a'}
        </p>
        <p>
          {TOP_LEVEL.map((key) => `${key.replace('tanks.', '')} ${snapshot.census[key] ?? 0}`).join(
            ' · ',
          )}
        </p>
        {size === 3 ? (
          <>
            <p>
              Frame avg {snapshot.avgMs1s.toFixed(1)} ms · worst {snapshot.worstMs1s.toFixed(1)} ms
              (1 s)
            </p>
            <p>
              Frame avg {snapshot.avgMs5s.toFixed(1)} ms · worst {snapshot.worstMs5s.toFixed(1)} ms
              (5 s)
            </p>
            <p>
              Textures (est.) {mb(snapshot.textureBytes)} · {snapshot.stepsPerSecond.toFixed(0)}{' '}
              steps/s
            </p>
            <table className="dev-census">
              <tbody>
                {censusEntries
                  .filter(([key]) => !TOP_LEVEL.includes(key))
                  .map(([key, value]) => (
                    <tr key={key}>
                      <td>{key}</td>
                      <td>{value}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
            {finished ? <p>{deviceLine(finished.device)}</p> : null}
          </>
        ) : null}
        <div className="dev-row">
          {recording.active ? (
            <button type="button" className="dev-button" onClick={stop}>
              Stop ({Math.round(recording.elapsedMs / 1000)}s)
            </button>
          ) : (
            <button type="button" className="dev-button" onClick={record}>
              Record
            </button>
          )}
          {finished ? (
            <>
              <button
                type="button"
                className="dev-button"
                disabled={send.kind === 'sending'}
                onClick={() => void sendReport()}
              >
                Send
              </button>
              <button type="button" className="dev-button" onClick={() => void download()}>
                Download
              </button>
            </>
          ) : null}
        </div>
        {send.kind === 'sending' ? <p role="status">Sending…</p> : null}
        {send.kind === 'sent' ? <p role="status">Sent. Report number {send.issue}.</p> : null}
        {send.kind === 'failed' ? <p role="status">{send.why}</p> : null}
        <div ref={widget} className="dev-turnstile" />
      </div>
    </div>
  );
}
