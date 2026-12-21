'use client';
import { useState } from 'react';
import {
  browserDeviceInfo,
  getPerfMonitor,
  webglRendererString,
  type PerfSnapshot,
} from '@/game/services/perf-monitor';
import { getRenderProbe } from '@/game/services/render-probe';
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

type Send = { kind: 'idle' } | { kind: 'failed'; why: string };

/** The performance panel at sizes 2 and 3 (size 1 is the button). */
export function PerfPanel({
  snapshot,
  size,
  onCycle,
  onSend,
}: {
  snapshot: PerfSnapshot;
  size: PanelSize;
  onCycle: () => void;
  /** Opens the Feedback dialog with this summary and recording (the normal send path). */
  onSend: (report: { message: string; file: Blob }) => void;
}) {
  const [send, setSend] = useState<Send>({ kind: 'idle' });
  const [busy, setBusy] = useState(false);
  const [, redraw] = useState(0);
  const recording = snapshot.recording;
  const perfMonitor = getPerfMonitor();
  const finished = recording.active ? null : perfMonitor.lastRecording();
  const censusEntries = Object.entries(snapshot.census);

  const record = () => {
    // The game stage's own canvas, not the first `<canvas>` of the page.
    const probe = getRenderProbe();
    perfMonitor.startRecording(
      browserDeviceInfo({
        canvas: probe ? { width: probe.canvas.width, height: probe.canvas.height } : null,
        renderScale: probe?.resolution() ?? null,
        efficiencyMode: probe?.efficient() ?? null,
        glRenderer: probe?.gl ? webglRendererString(probe.gl) : null,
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
  // Send opens the Feedback dialog: Performance, the generated summary, the recording attached.
  const sendReport = async () => {
    if (!finished || busy) return;
    setBusy(true);
    try {
      const blob = await file();
      if (!blob) return setSend({ kind: 'failed', why: 'The recording could not be zipped.' });
      setSend({ kind: 'idle' });
      onSend({ message: performanceMessage(finished), file: blob });
    } catch {
      setSend({ kind: 'failed', why: 'The recording could not be zipped.' });
    } finally {
      setBusy(false);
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
                disabled={busy}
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
        {send.kind === 'failed' ? <p role="status">{send.why}</p> : null}
      </div>
    </div>
  );
}
