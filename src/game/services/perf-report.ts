/**
 * A performance recording as a report (docs/preview-dev-tools-spec.md, sections 4 and 5): the JSON
 * (`toPerformanceReport`), its gzip file (`gzipPerformanceReport`, within the backend's caps) and
 * the generated feedback message (`performanceMessage`). Pure apart from the gzip. No rule reads it.
 */
import type { BuildInfo } from '../../components/build-info';
import {
  FEEDBACK_MAX_CHARACTERS,
  FEEDBACK_PERFORMANCE_MAX_BYTES,
  FEEDBACK_PERFORMANCE_MAX_UNZIPPED_BYTES,
} from '../core/feedback-form';
import { gzipSave } from './feedback-files';
import type { DeviceInfo, Recording, RecordingSample, RunState } from './perf-monitor';

export const PERFORMANCE_FORMAT = 'soaptank-perf';
export const PERFORMANCE_VERSION = 1;

export interface PerformanceSummary {
  durationMs: number;
  frames: number;
  fpsAvg: number;
  /** The lowest per-second fps of the recording (the first, partial second left out). */
  fpsMin: number;
  worstFrameMs: number;
  avgFrameMs: number;
  heapPeakBytes: number | null;
  texturesPeakBytes: number | null;
  /** The highest count of each census key across the samples. */
  peakCensus: Record<string, number>;
}

export interface PerformanceReport {
  format: typeof PERFORMANCE_FORMAT;
  version: typeof PERFORMANCE_VERSION;
  build: BuildInfo;
  startedAt: string;
  durationMs: number;
  device: DeviceInfo;
  start: RunState;
  end: RunState;
  summary: PerformanceSummary;
  /** Every frame's time in ms, to 0.1 ms. */
  frameTimesMs: number[];
  samples: RecordingSample[];
}

const round = (value: number, places: number) => {
  const scale = 10 ** places;
  return Math.round(value * scale) / scale;
};

const peak = (values: (number | null)[]): number | null => {
  const known = values.filter((value): value is number => value !== null);
  return known.length === 0 ? null : Math.max(...known);
};

export function summarize(recording: Recording): PerformanceSummary {
  const frames = recording.frameTimesMs.length;
  let total = 0;
  let worst = 0;
  for (const ms of recording.frameTimesMs) {
    total += ms;
    if (ms > worst) worst = ms;
  }
  // A sample counts the frames of the last second: the first ones cover less than a second.
  const full = recording.samples.filter((sample) => sample.t >= 1000);
  const fps = (full.length > 0 ? full : recording.samples).map((sample) => sample.fps);
  const peakCensus: Record<string, number> = {};
  for (const { census } of recording.samples)
    for (const [key, n] of Object.entries(census))
      if (n > (peakCensus[key] ?? 0)) peakCensus[key] = n;
  return {
    durationMs: round(recording.durationMs, 0),
    frames,
    fpsAvg: recording.durationMs > 0 ? round((frames * 1000) / recording.durationMs, 1) : 0,
    fpsMin: fps.length > 0 ? Math.min(...fps) : 0,
    worstFrameMs: round(worst, 1),
    avgFrameMs: frames > 0 ? round(total / frames, 2) : 0,
    heapPeakBytes: peak(recording.samples.map((sample) => sample.heap)),
    texturesPeakBytes: peak(recording.samples.map((sample) => sample.textures)),
    peakCensus,
  };
}

/** The report: versioned JSON, ready for `JSON.stringify`. */
export function toPerformanceReport(recording: Recording): PerformanceReport {
  return {
    format: PERFORMANCE_FORMAT,
    version: PERFORMANCE_VERSION,
    build: recording.build,
    startedAt: recording.startedAt,
    durationMs: round(recording.durationMs, 0),
    device: recording.device,
    start: recording.start,
    end: recording.end,
    summary: summarize(recording),
    frameTimesMs: Array.from(recording.frameTimesMs, (ms) => round(ms, 1)),
    samples: recording.samples.map((sample) => ({
      ...sample,
      t: round(sample.t, 0),
      avgMs: round(sample.avgMs, 2),
      worstMs: round(sample.worstMs, 1),
    })),
  };
}

/** The report gzipped as the backend takes it, or why not (`gzipSave`'s answers). */
export function gzipPerformanceReport(report: PerformanceReport) {
  return gzipSave(
    JSON.stringify(report),
    FEEDBACK_PERFORMANCE_MAX_BYTES,
    FEEDBACK_PERFORMANCE_MAX_UNZIPPED_BYTES,
  );
}

const mb = (bytes: number | null) =>
  bytes === null ? 'n/a' : `${(bytes / 1048576).toFixed(0)} MB`;

/** The device in one line. */
export function deviceLine(device: DeviceInfo): string {
  const parts = [
    device.glRenderer ?? 'GPU unknown',
    device.hardwareConcurrency === null ? null : `${device.hardwareConcurrency} cores`,
    device.deviceMemory === null ? null : `${device.deviceMemory} GB`,
    `${device.screen.width}x${device.screen.height} @${device.devicePixelRatio}x`,
    device.canvas ? `canvas ${device.canvas.width}x${device.canvas.height}` : null,
    device.renderScale === null ? null : `scale ${device.renderScale}`,
    device.efficiencyMode ? 'efficiency mode' : null,
  ];
  return parts.filter((part): part is string => part !== null).join(', ');
}

/**
 * The feedback message (at most 2,000 characters, the form's cap): the generated summary first, the
 * player's optional note after it, cut to what is left.
 */
export function performanceMessage(recording: Recording, note = ''): string {
  const summary = summarize(recording);
  const census = Object.entries(summary.peakCensus)
    .filter(([key]) => !key.includes(':') && !key.includes('.'))
    .map(([key, n]) => `${key} ${n}`)
    .join(', ');
  const lines = [
    `Performance recording, ${(summary.durationMs / 1000).toFixed(1)} s, ${summary.frames} frames`,
    `FPS avg ${summary.fpsAvg}, min ${summary.fpsMin}; frame avg ${summary.avgFrameMs} ms, worst ${summary.worstFrameMs} ms`,
    `Heap peak ${mb(summary.heapPeakBytes)}; textures (est.) peak ${mb(summary.texturesPeakBytes)}`,
    `Peak entities: ${census || 'n/a'}`,
    `Device: ${deviceLine(recording.device)}`,
    `Level ${recording.start.level} to ${recording.end.level}, depth ${recording.start.depth} to ${recording.end.depth}`,
    `Cheats used: ${[...new Set([...recording.start.cheatsUsed, ...recording.end.cheatsUsed])].join(', ') || 'none'}`,
  ];
  const head = Array.from(lines.join('\n')).slice(0, FEEDBACK_MAX_CHARACTERS).join('');
  const trimmed = note.trim();
  if (!trimmed) return head;
  const room = FEEDBACK_MAX_CHARACTERS - Array.from(head).length - 2;
  return room > 0 ? `${head}\n\n${Array.from(trimmed).slice(0, room).join('')}` : head;
}
