/**
 * The performance monitor of the developer tools (docs/preview-dev-tools-spec.md, section 4). A
 * browser service: no rule reads it, and it reads the world only through the `PerfSource` the shell
 * hands it (the entity census is a read-only function of the world).
 *
 * API for the UI:
 * - the RAF loop calls `perfMonitor.frame(performance.now())` once per drawn frame, and
 *   `perfMonitor.step(performance.now())` once per world step (for steps per second);
 * - `perfMonitor.setSource({ census, state, textureBytes })` once, so samples carry the entity
 *   census, the depth, level and cheats used, and the texture estimate (`pixiTextureBytes`);
 * - read `perfMonitor.snapshot()` (the latest `PerfSnapshot`, refreshed 4 times a second while
 *   frames are drawn) or `perfMonitor.subscribe(listener)` (called on each refresh; returns an
 *   unsubscribe function);
 * - `startRecording(device)`, `stopRecording()`; a recording ends by itself at 60 s. The finished
 *   recording stays at `perfMonitor.lastRecording()` until the next start or `clearRecording()`.
 *   `perf-report.ts` turns it into the JSON, the gzip file and the feedback message.
 *
 * Memory is bounded: the frame ring holds 20 s at 240 Hz, a recording at most 60 s at 240 Hz of
 * frame times and 4 samples per second.
 */
import { buildInfo, type BuildInfo } from '../../components/build-info';

export const MONITOR_HZ = 240;
export const RING_SECONDS = 20;
export const RING_SIZE = RING_SECONDS * MONITOR_HZ;
export const STEP_RING_SIZE = 8 * MONITOR_HZ;
/** The snapshot and a recording's samples: 4 a second. */
export const SAMPLE_MS = 250;
/** Heap and textures are read 2 times a second. */
export const MEMORY_MS = 500;
export const RECORDING_MAX_MS = 60_000;
export const RECORDING_MAX_FRAMES = (RECORDING_MAX_MS / 1000) * MONITOR_HZ;
export const RECORDING_MAX_SAMPLES = RECORDING_MAX_MS / SAMPLE_MS + 8;

export interface HeapReading {
  used: number;
  total: number;
  limit: number;
}

/** Chromium's `performance.memory`, or null (Firefox, Safari). */
export function readHeap(
  source: {
    memory?: { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number };
  } = typeof performance === 'undefined' ? {} : (performance as object),
): HeapReading | null {
  const memory = source.memory;
  if (!memory || !Number.isFinite(memory.usedJSHeapSize)) return null;
  return {
    used: memory.usedJSHeapSize,
    total: memory.totalJSHeapSize,
    limit: memory.jsHeapSizeLimit,
  };
}

/** The part of a Pixi texture source the estimate reads. */
export interface TextureSourceLike {
  pixelWidth: number;
  pixelHeight: number;
  format?: string;
  mipLevelCount?: number;
  destroyed?: boolean;
}

/** What the estimate needs of a Pixi 8 renderer (`app.renderer`); WebGL and WebGPU both have it. */
export interface TextureHost {
  texture?: { managedTextures?: readonly TextureSourceLike[] };
}

/** Bytes per pixel of the formats the game can hold; unknown formats count as 4 (rgba8). */
function bytesPerPixel(format: string | undefined): number {
  if (!format) return 4;
  if (format.startsWith('rgba32')) return 16;
  if (format.startsWith('rgba16')) return 8;
  if (/^r8|^stencil8/.test(format)) return 1;
  if (/^rg8|^r16|^depth16/.test(format)) return 2;
  return 4;
}

/**
 * The estimated graphics memory of the textures Pixi has uploaded: width x height x bytes per
 * pixel (x 4/3 with mip levels), summed over `renderer.texture.managedTextures`. That list is
 * marked deprecated since Pixi 8.15 but still exists in 8.22 on both the WebGL and WebGPU
 * renderers, and Pixi has no replacement. Browsers expose no real GPU memory, so this is a count
 * of what was made, not a reading. Render buffers and the canvas itself are not counted. Null when
 * the renderer has no such list (a later Pixi, or no renderer yet).
 */
export function pixiTextureBytes(renderer: TextureHost | null | undefined): number | null {
  let sources: readonly TextureSourceLike[] | undefined;
  try {
    sources = renderer?.texture?.managedTextures;
  } catch {
    return null;
  }
  if (!Array.isArray(sources)) return null;
  let bytes = 0;
  for (const source of sources) {
    if (source.destroyed || !(source.pixelWidth > 0) || !(source.pixelHeight > 0)) continue;
    const base = source.pixelWidth * source.pixelHeight * bytesPerPixel(source.format);
    bytes += (source.mipLevelCount ?? 1) > 1 ? Math.round((base * 4) / 3) : base;
  }
  return bytes;
}

/** Where depth, level and cheats come from, read by the monitor when it samples. */
export interface RunState {
  depth: number;
  level: number;
  cheatsUsed: string[];
}

export interface PerfSource {
  /** `censusOf(world)`. */
  census(): Record<string, number>;
  state(): RunState;
  /** `pixiTextureBytes(app.renderer)`; null when not available. */
  textureBytes(): number | null;
}

export interface PerfSnapshot {
  /** The `now` the snapshot was made at (performance.now()). */
  at: number;
  /** Frames drawn in the last second. */
  fps: number;
  avgMs1s: number;
  worstMs1s: number;
  avgMs5s: number;
  worstMs5s: number;
  stepsPerSecond: number;
  /** Frames per second for each of the last 20 seconds, oldest first. */
  fpsSeries: number[];
  /** null outside Chromium. */
  heap: HeapReading | null;
  /** Estimated texture bytes, or null when not reachable. */
  textureBytes: number | null;
  census: Record<string, number>;
  recording: { active: boolean; elapsedMs: number; maxMs: number };
}

/** The device and page a recording was made on (spec, section 4). */
export interface DeviceInfo {
  userAgent: string;
  hardwareConcurrency: number | null;
  deviceMemory: number | null;
  devicePixelRatio: number;
  screen: { width: number; height: number };
  canvas: { width: number; height: number } | null;
  renderScale: number | null;
  efficiencyMode: boolean | null;
  /** `WEBGL_debug_renderer_info`'s renderer string, when the browser gives it. */
  glRenderer: string | null;
}

export interface RecordingSample {
  /** Milliseconds since the recording began. */
  t: number;
  fps: number;
  avgMs: number;
  worstMs: number;
  heap: number | null;
  textures: number | null;
  census: Record<string, number>;
}

export interface Recording {
  build: BuildInfo;
  /** ISO 8601, wall clock, when it began. */
  startedAt: string;
  device: DeviceInfo;
  start: RunState;
  end: RunState;
  durationMs: number;
  /** Every drawn frame's time in milliseconds, in order. */
  frameTimesMs: Float32Array;
  samples: RecordingSample[];
}

/** The browser's device facts. Pass what only the stage knows (canvas, scale, efficient, GL). */
export function browserDeviceInfo(
  extra: {
    canvas?: { width: number; height: number } | null;
    renderScale?: number | null;
    efficiencyMode?: boolean | null;
    glRenderer?: string | null;
  } = {},
): DeviceInfo {
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    userAgent: nav.userAgent,
    hardwareConcurrency: nav.hardwareConcurrency ?? null,
    deviceMemory: nav.deviceMemory ?? null,
    devicePixelRatio: devicePixelRatio,
    screen: { width: screen.width, height: screen.height },
    canvas: extra.canvas ?? null,
    renderScale: extra.renderScale ?? null,
    efficiencyMode: extra.efficiencyMode ?? null,
    glRenderer: extra.glRenderer ?? null,
  };
}

/** The renderer string of a WebGL context (`WEBGL_debug_renderer_info`), or null. */
export function webglRendererString(
  gl: WebGLRenderingContext | WebGL2RenderingContext,
): string | null {
  try {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    if (!info) return null;
    const value = gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
    return typeof value === 'string' ? value : null;
  } catch {
    return null;
  }
}

export interface PerfMonitorOptions {
  readHeap?: () => HeapReading | null;
  wallClock?: () => Date;
  build?: () => BuildInfo;
}

const NO_STATE: RunState = { depth: 0, level: 0, cheatsUsed: [] };

export class PerfMonitor {
  private readonly at = new Float64Array(RING_SIZE);
  private readonly ms = new Float32Array(RING_SIZE);
  /** Frames ever pushed; the newest is at `(count - 1) % RING_SIZE`. */
  private count = 0;
  private lastFrame: number | null = null;
  private readonly stepAt = new Float64Array(STEP_RING_SIZE);
  private stepCount = 0;

  private source: PerfSource | null = null;
  private latest: PerfSnapshot | null = null;
  private lastSample = -Infinity;
  private lastMemory = -Infinity;
  private heap: HeapReading | null = null;
  private textures: number | null = null;
  private census: Record<string, number> = {};
  private readonly listeners = new Set<(snapshot: PerfSnapshot) => void>();

  private active: {
    startedAt: number;
    wall: string;
    device: DeviceInfo;
    start: RunState;
    frames: Float32Array;
    frameCount: number;
    samples: RecordingSample[];
  } | null = null;
  private finished: Recording | null = null;

  constructor(private readonly options: PerfMonitorOptions = {}) {}

  setSource(source: PerfSource | null) {
    this.source = source;
  }

  /** Once per drawn frame, with `performance.now()`. */
  frame(now: number) {
    if (this.lastFrame !== null) {
      const ms = Math.max(0, now - this.lastFrame);
      const slot = this.count % RING_SIZE;
      this.at[slot] = now;
      this.ms[slot] = ms;
      this.count++;
      const recording = this.active;
      if (recording && recording.frameCount < RECORDING_MAX_FRAMES)
        recording.frames[recording.frameCount++] = ms;
    }
    this.lastFrame = now;
    if (now - this.lastMemory >= MEMORY_MS) this.readMemory(now);
    if (now - this.lastSample >= SAMPLE_MS) this.refresh(now);
  }

  /** Once per world step, with `performance.now()`. */
  step(now: number) {
    this.stepAt[this.stepCount % STEP_RING_SIZE] = now;
    this.stepCount++;
  }

  private readMemory(now: number) {
    this.lastMemory = now;
    this.heap = (this.options.readHeap ?? readHeap)();
    try {
      this.textures = this.source?.textureBytes() ?? null;
    } catch {
      this.textures = null;
    }
  }

  /** The newest snapshot, or an empty one before the first sample. */
  snapshot(): PerfSnapshot {
    return this.latest ?? this.compute(this.lastFrame ?? 0);
  }

  subscribe(listener: (snapshot: PerfSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Makes a new snapshot now (also the recording's sample) and tells the listeners. */
  refresh(now: number): PerfSnapshot {
    this.lastSample = now;
    try {
      this.census = this.source?.census() ?? {};
    } catch {
      this.census = {};
    }
    const snapshot = this.compute(now);
    this.latest = snapshot;
    this.recordSample(snapshot, now);
    for (const listener of this.listeners) listener(snapshot);
    return snapshot;
  }

  /** The frames at or after `since`, newest first, as [time, ms] visited by `visit`. */
  private eachFrame(since: number, visit: (at: number, ms: number) => void) {
    const oldest = Math.max(0, this.count - RING_SIZE);
    for (let i = this.count - 1; i >= oldest; i--) {
      const slot = i % RING_SIZE;
      if (this.at[slot]! <= since) break;
      visit(this.at[slot]!, this.ms[slot]!);
    }
  }

  private window(now: number, span: number) {
    let frames = 0;
    let total = 0;
    let worst = 0;
    this.eachFrame(now - span, (_at, ms) => {
      frames++;
      total += ms;
      if (ms > worst) worst = ms;
    });
    return { frames, avg: frames === 0 ? 0 : total / frames, worst };
  }

  private compute(now: number): PerfSnapshot {
    const one = this.window(now, 1000);
    const five = this.window(now, 5000);
    const series = new Array<number>(RING_SECONDS).fill(0);
    this.eachFrame(now - RING_SECONDS * 1000, (at) => {
      const age = Math.floor((now - at) / 1000);
      if (age >= 0 && age < RING_SECONDS) series[RING_SECONDS - 1 - age]!++;
    });
    let steps = 0;
    const oldestStep = Math.max(0, this.stepCount - STEP_RING_SIZE);
    for (let i = this.stepCount - 1; i >= oldestStep; i--) {
      if (this.stepAt[i % STEP_RING_SIZE]! <= now - 1000) break;
      steps++;
    }
    return {
      at: now,
      fps: one.frames,
      avgMs1s: one.avg,
      worstMs1s: one.worst,
      avgMs5s: five.avg,
      worstMs5s: five.worst,
      stepsPerSecond: steps,
      fpsSeries: series,
      heap: this.heap,
      textureBytes: this.textures,
      census: this.census,
      recording: {
        active: this.active !== null,
        elapsedMs: this.active ? now - this.active.startedAt : 0,
        maxMs: RECORDING_MAX_MS,
      },
    };
  }

  private state(): RunState {
    try {
      const state = this.source?.state();
      return state
        ? { ...state, cheatsUsed: [...state.cheatsUsed] }
        : { ...NO_STATE, cheatsUsed: [] };
    } catch {
      return { ...NO_STATE, cheatsUsed: [] };
    }
  }

  private recordSample(snapshot: PerfSnapshot, now: number) {
    const recording = this.active;
    if (!recording) return;
    const t = now - recording.startedAt;
    if (t >= RECORDING_MAX_MS || recording.frameCount >= RECORDING_MAX_FRAMES) {
      this.stopRecording(now);
      return;
    }
    if (recording.samples.length >= RECORDING_MAX_SAMPLES) return;
    recording.samples.push({
      t,
      fps: snapshot.fps,
      avgMs: snapshot.avgMs1s,
      worstMs: snapshot.worstMs1s,
      heap: snapshot.heap?.used ?? null,
      textures: snapshot.textureBytes,
      census: { ...snapshot.census },
    });
  }

  /** Starts a recording at `now`; one that is running is dropped. */
  startRecording(device: DeviceInfo, now: number = this.lastFrame ?? 0) {
    this.finished = null;
    this.active = {
      startedAt: now,
      wall: (this.options.wallClock?.() ?? new Date()).toISOString(),
      device,
      start: this.state(),
      frames: new Float32Array(RECORDING_MAX_FRAMES),
      frameCount: 0,
      samples: [],
    };
    this.refresh(now);
  }

  /** Ends the recording and keeps it at `lastRecording()`; null when none was running. */
  stopRecording(now: number = this.lastFrame ?? 0): Recording | null {
    const recording = this.active;
    if (!recording) return null;
    this.active = null;
    this.finished = {
      build: (this.options.build ?? buildInfo)(),
      startedAt: recording.wall,
      device: recording.device,
      start: recording.start,
      end: this.state(),
      durationMs: Math.min(RECORDING_MAX_MS, Math.max(0, now - recording.startedAt)),
      frameTimesMs: recording.frames.slice(0, recording.frameCount),
      samples: recording.samples,
    };
    return this.finished;
  }

  isRecording() {
    return this.active !== null;
  }

  /** The newest finished recording (also one that ended by itself at 60 s), or null. */
  lastRecording(): Recording | null {
    return this.finished;
  }

  clearRecording() {
    this.finished = null;
  }

  /** Forgets all frames, a recording and the memory readings (tests, a new run). */
  reset() {
    this.count = 0;
    this.stepCount = 0;
    this.lastFrame = null;
    this.latest = null;
    this.lastSample = -Infinity;
    this.lastMemory = -Infinity;
    this.active = null;
    this.finished = null;
  }
}

let shared: PerfMonitor | null = null;

/**
 * The page's one monitor, made on first use: a build without the developer tools never asks for
 * it, so release builds allocate none of its buffers.
 */
export function getPerfMonitor(): PerfMonitor {
  return (shared ??= new PerfMonitor());
}
