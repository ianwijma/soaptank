/**
 * The durations of the last frames, for a feedback report. A fixed typed ring: pushing is O(1) and
 * allocates nothing. Nothing in `simulation/` imports this.
 */
export const FRAME_CAPACITY = 600;

const round = (value: number) => Math.round(value * 10) / 10;

export interface FrameSummary {
  fps: number;
  frameMsP95: number;
  frameMsMax: number;
  samples: number;
}

export function createFrameTimes(capacity = FRAME_CAPACITY) {
  const ring = new Float32Array(capacity);
  let next = 0;
  let size = 0;
  /** Oldest first. */
  const ordered = () => {
    const out: number[] = [];
    const first = size < capacity ? 0 : next;
    for (let i = 0; i < size; i++) out.push(ring[(first + i) % capacity]!);
    return out;
  };
  return {
    push(ms: number) {
      if (!Number.isFinite(ms) || ms < 0) return;
      ring[next] = ms;
      next = next + 1 === capacity ? 0 : next + 1;
      if (size < capacity) size++;
    },
    /** Null while no frame was seen. */
    summary(): FrameSummary | null {
      if (size === 0) return null;
      const sorted = ordered().sort((a, b) => a - b);
      const total = sorted.reduce((sum, ms) => sum + ms, 0);
      const p95 = sorted[Math.min(size - 1, Math.ceil(size * 0.95) - 1)]!;
      return {
        fps: total > 0 ? Math.round((size * 1000) / total) : 0,
        frameMsP95: round(p95),
        frameMsMax: round(sorted[size - 1]!),
        samples: size,
      };
    },
    /** The frame durations, oldest first, to 0.1 ms. */
    samples(): number[] {
      return ordered().map(round);
    },
    clear() {
      next = 0;
      size = 0;
    },
  };
}

/** This page's frame durations. */
export const frameTimes = createFrameTimes();
