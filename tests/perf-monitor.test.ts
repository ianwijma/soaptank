import { describe, expect, test } from 'bun:test';
import {
  PerfMonitor,
  RECORDING_MAX_FRAMES,
  RECORDING_MAX_MS,
  RECORDING_MAX_SAMPLES,
  RING_SIZE,
  pixiTextureBytes,
  readHeap,
  type DeviceInfo,
  type PerfSource,
} from '../src/game/services/perf-monitor';
import {
  deviceLine,
  gzipPerformanceReport,
  performanceMessage,
  summarize,
  toPerformanceReport,
} from '../src/game/services/perf-report';
import {
  FEEDBACK_MAX_CHARACTERS,
  FEEDBACK_PERFORMANCE_MAX_BYTES,
} from '../src/game/core/feedback-form';

const device: DeviceInfo = {
  userAgent: 'test',
  hardwareConcurrency: 8,
  deviceMemory: 8,
  devicePixelRatio: 2,
  screen: { width: 1920, height: 1080 },
  canvas: { width: 1280, height: 720 },
  renderScale: 1,
  efficiencyMode: false,
  glRenderer: 'Test GPU',
};

const build = () => ({ version: '1.2.3', release: false, previewPr: 7 });

function source(census: Record<string, number> = { tanks: 3, bullets: 4 }): PerfSource {
  return {
    census: () => census,
    state: () => ({ depth: 2, level: 3, cheatsUsed: ['dev-heal'] }),
    textureBytes: () => 8 * 1024 * 1024,
  };
}

function monitor() {
  return new PerfMonitor({
    readHeap: () => ({ used: 50e6, total: 80e6, limit: 2e9 }),
    wallClock: () => new Date('2026-12-19T10:00:00Z'),
    build,
  });
}

/** Frames of `ms` each from `from` up to (not past) `to`. */
function run(m: PerfMonitor, from: number, to: number, ms: number) {
  let now = from;
  m.frame(now);
  while (now + ms <= to) {
    now += ms;
    m.frame(now);
  }
  return now;
}

describe('frame statistics', () => {
  test('fps, average and worst frame time of the last second and five seconds', () => {
    const m = monitor();
    run(m, 0, 6000, 10);
    m.frame(6000 + 100); // one slow frame
    const s = m.refresh(6100);
    expect(s.worstMs1s).toBeCloseTo(100, 3);
    expect(s.worstMs5s).toBeCloseTo(100, 3);
    expect(s.fps).toBeGreaterThanOrEqual(90);
    expect(s.fps).toBeLessThanOrEqual(100);
    expect(s.avgMs5s).toBeGreaterThan(10);
    expect(s.avgMs5s).toBeLessThan(11);
  });

  test('the worst frame leaves the 1 s window before the 5 s window', () => {
    const m = monitor();
    run(m, 0, 1000, 10);
    m.frame(1100);
    run(m, 1100, 3000, 10);
    const s = m.refresh(3000);
    expect(s.worstMs1s).toBeCloseTo(10, 3);
    expect(s.worstMs5s).toBeCloseTo(100, 3);
  });

  test('the per-second series covers 20 seconds, oldest first', () => {
    const m = monitor();
    run(m, 0, 20_000, 20); // 50 fps
    const s = m.refresh(20_000);
    expect(s.fpsSeries).toHaveLength(20);
    for (const value of s.fpsSeries.slice(1)) expect(value).toBe(50);
    // A stall in the newest second shows at the end of the series.
    const m2 = monitor();
    run(m2, 0, 19_000, 20);
    m2.frame(19_500);
    m2.frame(20_000);
    const t = m2.refresh(20_000);
    expect(t.fpsSeries.at(-1)).toBe(2);
    expect(t.fpsSeries.at(-2)).toBe(50);
  });

  test('the ring keeps only the newest frames at a high frame rate', () => {
    const m = monitor();
    run(m, 0, 30_000, 1000 / 240);
    const s = m.refresh(30_000);
    expect(s.fps).toBeGreaterThanOrEqual(238);
    expect(s.fps).toBeLessThanOrEqual(241);
    expect(RING_SIZE).toBe(4800);
  });

  test('steps per second', () => {
    const m = monitor();
    for (let t = 0; t < 2000; t += 16) {
      m.step(t);
      m.frame(t);
    }
    const s = m.refresh(2000);
    expect(s.stepsPerSecond).toBeGreaterThanOrEqual(62);
    expect(s.stepsPerSecond).toBeLessThanOrEqual(63);
  });

  test('the snapshot refreshes 4 times a second and listeners hear it', () => {
    const m = monitor();
    let heard = 0;
    const off = m.subscribe(() => heard++);
    run(m, 0, 1000, 10);
    expect(heard).toBeGreaterThanOrEqual(4);
    expect(heard).toBeLessThanOrEqual(5);
    off();
    const before = heard;
    run(m, 1000, 2000, 10);
    expect(heard).toBe(before);
  });

  test('memory and census come from the source, the heap and textures twice a second', () => {
    const m = monitor();
    m.setSource(source());
    run(m, 0, 1000, 10);
    const s = m.snapshot();
    expect(s.heap?.used).toBe(50e6);
    expect(s.textureBytes).toBe(8 * 1024 * 1024);
    expect(s.census.tanks).toBe(3);
  });

  test('a source that throws leaves no memory or census, not a crash', () => {
    const m = monitor();
    m.setSource({
      census: () => {
        throw new Error('x');
      },
      state: () => {
        throw new Error('x');
      },
      textureBytes: () => {
        throw new Error('x');
      },
    });
    run(m, 0, 600, 10);
    expect(m.snapshot().census).toEqual({});
    expect(m.snapshot().textureBytes).toBeNull();
    m.startRecording(device, 600);
    expect(m.stopRecording(700)?.start.cheatsUsed).toEqual([]);
  });
});

describe('memory readings', () => {
  test('readHeap reads Chromium performance.memory and is null elsewhere', () => {
    expect(
      readHeap({ memory: { usedJSHeapSize: 1, totalJSHeapSize: 2, jsHeapSizeLimit: 3 } }),
    ).toEqual({ used: 1, total: 2, limit: 3 });
    expect(readHeap({})).toBeNull();
  });

  test('pixiTextureBytes sums width x height x 4, a third more with mip levels', () => {
    const renderer = {
      texture: {
        managedTextures: [
          { pixelWidth: 100, pixelHeight: 100 },
          { pixelWidth: 30, pixelHeight: 30, mipLevelCount: 4 },
          { pixelWidth: 10, pixelHeight: 10, format: 'r8unorm' },
          { pixelWidth: 1000, pixelHeight: 1000, destroyed: true },
        ],
      },
    };
    expect(pixiTextureBytes(renderer)).toBe(40000 + Math.round((3600 * 4) / 3) + 100);
  });

  test('pixiTextureBytes is null when the renderer has no texture list', () => {
    expect(pixiTextureBytes(null)).toBeNull();
    expect(pixiTextureBytes({})).toBeNull();
    expect(pixiTextureBytes({ texture: {} })).toBeNull();
  });
});

describe('recording', () => {
  test('keeps frame times, 4 Hz samples, the run state at start and end', () => {
    const m = monitor();
    m.setSource(source());
    run(m, 0, 1000, 10);
    m.startRecording(device, 1000);
    expect(m.isRecording()).toBe(true);
    run(m, 1000, 4000, 10);
    const recording = m.stopRecording(4000)!;
    expect(m.isRecording()).toBe(false);
    expect(m.lastRecording()).toBe(recording);
    expect(recording.frameTimesMs.length).toBeGreaterThan(290);
    expect(recording.frameTimesMs.length).toBeLessThanOrEqual(301);
    expect(recording.samples.length).toBeGreaterThanOrEqual(11);
    expect(recording.samples.length).toBeLessThanOrEqual(13);
    expect(recording.samples.at(-1)?.heap).toBe(50e6);
    expect(recording.samples.at(-1)?.census).toEqual({ tanks: 3, bullets: 4 });
    expect(recording.start).toEqual({ depth: 2, level: 3, cheatsUsed: ['dev-heal'] });
    expect(recording.end.depth).toBe(2);
    expect(recording.startedAt).toBe('2026-12-19T10:00:00.000Z');
    expect(recording.build).toEqual(build());
    expect(recording.durationMs).toBe(3000);
    expect(m.stopRecording(4100)).toBeNull();
  });

  test('ends by itself at 60 s, within the memory caps', () => {
    const m = monitor();
    m.setSource(source());
    m.frame(0);
    m.startRecording(device, 0);
    run(m, 0, 70_000, 1000 / 240);
    expect(m.isRecording()).toBe(false);
    const recording = m.lastRecording()!;
    expect(recording.durationMs).toBeLessThanOrEqual(RECORDING_MAX_MS);
    expect(recording.frameTimesMs.length).toBeLessThanOrEqual(RECORDING_MAX_FRAMES);
    expect(recording.samples.length).toBeLessThanOrEqual(RECORDING_MAX_SAMPLES);
    expect(recording.durationMs).toBeGreaterThanOrEqual(59_000);
  });

  test('starting a new recording clears the old one', () => {
    const m = monitor();
    m.startRecording(device, 0);
    m.stopRecording(10);
    expect(m.lastRecording()).not.toBeNull();
    m.startRecording(device, 20);
    expect(m.lastRecording()).toBeNull();
  });
});

describe('report', () => {
  function recorded() {
    const m = monitor();
    m.setSource(source());
    run(m, 0, 1000, 10);
    m.startRecording(device, 1000);
    run(m, 1000, 5000, 20);
    m.frame(5300);
    return m.stopRecording(5300)!;
  }

  test('summary: duration, fps avg and min, worst frame, heap peak, entity peaks', () => {
    const summary = summarize(recorded());
    expect(summary.durationMs).toBe(4300);
    expect(summary.worstFrameMs).toBe(300);
    expect(summary.fpsAvg).toBeGreaterThan(40);
    expect(summary.fpsAvg).toBeLessThan(52);
    expect(summary.fpsMin).toBeGreaterThan(0);
    expect(summary.heapPeakBytes).toBe(50e6);
    expect(summary.texturesPeakBytes).toBe(8 * 1024 * 1024);
    expect(summary.peakCensus).toEqual({ tanks: 3, bullets: 4 });
  });

  test('the JSON is versioned and holds the header, frames and samples', () => {
    const report = toPerformanceReport(recorded());
    expect(report.format).toBe('soaptank-perf');
    expect(report.version).toBe(1);
    expect(report.build.previewPr).toBe(7);
    expect(report.device.glRenderer).toBe('Test GPU');
    expect(report.frameTimesMs.length).toBeGreaterThan(200);
    expect(report.frameTimesMs.every((ms) => Number.isFinite(ms))).toBe(true);
    expect(report.samples[0]?.census).toBeDefined();
    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
  });

  test('a full 60 s recording gzips under the backend cap', async () => {
    const m = monitor();
    m.setSource(source({ tanks: 30, bullets: 40, bubbles: 100, effects: 500, 'enemy:abc': 12 }));
    m.frame(0);
    m.startRecording(device, 0);
    let now = 0;
    for (let i = 0; i < RECORDING_MAX_FRAMES + 10; i++) {
      now += 1000 / 240 + (i % 7) * 0.13;
      m.frame(now);
    }
    const file = await gzipPerformanceReport(toPerformanceReport(m.lastRecording()!));
    expect(file).toBeInstanceOf(Blob);
    expect((file as Blob).size).toBeLessThanOrEqual(FEEDBACK_PERFORMANCE_MAX_BYTES);
    const text = await new Response(
      (file as Blob).stream().pipeThrough(new DecompressionStream('gzip')),
    ).text();
    expect(JSON.parse(text).format).toBe('soaptank-perf');
  });

  test('the message is a summary of at most 2,000 characters, then the note', () => {
    const recording = recorded();
    const message = performanceMessage(recording, 'It stutters when I fire.');
    expect(message).toContain('FPS avg');
    expect(message).toContain('worst 300 ms');
    expect(message).toContain('Heap peak 48 MB');
    expect(message).toContain('Peak entities: tanks 3, bullets 4');
    expect(message).toContain('Cheats used: dev-heal');
    expect(message).toContain(deviceLine(device));
    expect(message.endsWith('It stutters when I fire.')).toBe(true);
    const long = performanceMessage(recording, 'x'.repeat(5000));
    expect(Array.from(long).length).toBeLessThanOrEqual(FEEDBACK_MAX_CHARACTERS);
    expect(performanceMessage(recording)).not.toContain('\n\n\n');
  });
});
