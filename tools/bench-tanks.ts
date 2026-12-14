/**
 * Frame cost of ten live tier 8 tanks, classic look against new look, at 4x CPU throttle.
 *   bun tools/bench-tanks.ts [--runs 5] [--warmup 3] [--measure 10] [--throttle 4] [--limit 10]
 *     [--url <base>]
 * The `perf-tanks` fixture runs on its own requestAnimationFrame loop and records the interval
 * between frames and the CPU work of each frame. The looks alternate (classic, new, classic, ...),
 * each in a fresh page. Prints a table and exits 1 when the new look's mean frame interval is more
 * than `--limit` percent of the classic one (default 110), comparing the medians of the per-run
 * means; the means over runs are printed too.
 */
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';

export type BenchArgs = {
  runs: number;
  warmup: number;
  measure: number;
  throttle: number;
  limit: number;
  url?: string;
};

const NUMBER_FLAGS = ['--runs', '--warmup', '--measure', '--throttle', '--limit'] as const;

/** Reads the command line; throws a message that names the problem. */
export function parseArgs(argv: string[]): BenchArgs {
  const args: BenchArgs = { runs: 5, warmup: 3, measure: 10, throttle: 4, limit: 110 };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = argv[i + 1];
    const numeric = (NUMBER_FLAGS as readonly string[]).includes(flag);
    if (!numeric && flag !== '--url') throw new Error(`Unknown argument ${flag}`);
    if (value === undefined || value.startsWith('--')) throw new Error(`${flag} needs a value`);
    i++;
    if (flag === '--url') {
      args.url = value;
      continue;
    }
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) throw new Error(`${flag} must be a positive number`);
    if (flag === '--runs') args.runs = n;
    else if (flag === '--warmup') args.warmup = n;
    else if (flag === '--measure') args.measure = n;
    else if (flag === '--throttle') args.throttle = n;
    else args.limit = n;
  }
  if (!Number.isInteger(args.runs)) throw new Error('--runs must be a whole number');
  return args;
}

export function median(values: readonly number[]): number {
  return percentile(values, 50);
}

export function mean(values: readonly number[]): number {
  return values.length === 0 ? NaN : values.reduce((a, b) => a + b, 0) / values.length;
}

/** The nearest rank percentile (p in 0..100) of the values. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))]!;
}

export type RunStats = {
  frames: number;
  intervalMean: number;
  intervalP95: number;
  workMean: number;
  workP95: number;
};

export function summarize(intervals: readonly number[], work: readonly number[]): RunStats {
  return {
    frames: intervals.length,
    intervalMean: mean(intervals),
    intervalP95: percentile(intervals, 95),
    workMean: mean(work),
    workP95: percentile(work, 95),
  };
}

/** How much larger `value` is than `base`, in percent (110 vs 100 is +10). */
export function percentDiff(value: number, base: number): number {
  return (value / base - 1) * 100;
}

/** Whether the new mean frame interval is within `limit` percent of the classic one. */
export function withinLimit(newMean: number, classicMean: number, limit: number): boolean {
  return newMean <= (classicMean * limit) / 100;
}

type Look = 'classic' | 'new';

/** Looks in the order they run: alternating, so drift in the machine hits both. */
export function runOrder(runs: number): Look[] {
  return Array.from({ length: runs * 2 }, (_, i) => (i % 2 === 0 ? 'classic' : 'new'));
}

const f = (n: number) => n.toFixed(2).padStart(8);

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const server = args.url ? undefined : (await import('./visual-fixtures')).startFixtureServer(0);
  const base = args.url ?? `http://127.0.0.1:${server!.port}`;
  const launch = ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  const browser = await chromium.launch({
    executablePath: existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined,
    args: launch,
  });
  const results: Record<Look, RunStats[]> = { classic: [], new: [] };
  const shown: Record<Look, { bubbles: number; rasters: number } | undefined> = {
    classic: undefined,
    new: undefined,
  };
  let gpu = 'unknown';
  try {
    for (const look of runOrder(args.runs)) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      page.on('pageerror', (error) => console.error(`page error: ${error.message}`));
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: args.throttle });
      await page.goto(`${base}/?fixture=perf-tanks&look=${look}`);
      await page.click('#start');
      await page.waitForFunction(
        () => /^(Ready|Error)/.test(document.querySelector('#status')?.textContent ?? ''),
        undefined,
        { timeout: 180000 },
      );
      const status = (await page.textContent('#status')) ?? '';
      if (status.startsWith('Error')) throw new Error(`perf-tanks (${look}) failed: ${status}`);
      gpu = await page.evaluate(() => {
        const gl = document.createElement('canvas').getContext('webgl');
        const info = gl?.getExtension('WEBGL_debug_renderer_info');
        return info ? String(gl!.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'unknown';
      });
      await page.waitForTimeout(args.warmup * 1000);
      await page.evaluate(() => (window as any).__perfTanks.start());
      await page.waitForTimeout(args.measure * 1000);
      const { intervals, work } = await page.evaluate(() => (window as any).__perfTanks.stop());
      shown[look] = await page.evaluate(() => (window as any).__perfTanks.info());
      const stats = summarize(intervals, work);
      results[look].push(stats);
      console.log(
        `${look.padEnd(7)} run ${results[look].length}: ${stats.frames} frames, interval ${f(stats.intervalMean)} ms mean ${f(stats.intervalP95)} ms p95, work ${f(stats.workMean)} ms mean ${f(stats.workP95)} ms p95`,
      );
      await page.close();
    }
  } finally {
    await browser.close();
    server?.stop(true);
  }
  const overall = (look: Look, pick: (values: number[]) => number): RunStats => ({
    frames: results[look].reduce((a, r) => a + r.frames, 0),
    intervalMean: pick(results[look].map((r) => r.intervalMean)),
    intervalP95: pick(results[look].map((r) => r.intervalP95)),
    workMean: pick(results[look].map((r) => r.workMean)),
    workP95: pick(results[look].map((r) => r.workP95)),
  });
  const c = overall('classic', mean),
    n = overall('new', mean),
    cm = overall('classic', median),
    nm = overall('new', median);
  console.log('\nEnvironment');
  console.log(`  headless: yes (Playwright default), chrome flags: ${launch.join(' ')}`);
  console.log(`  GL renderer: ${gpu}`);
  console.log(
    `  CPU throttle: ${args.throttle}x, warm up ${args.warmup} s, measure ${args.measure} s, ${args.runs} runs per look`,
  );
  console.log(
    `  on screen: classic ${shown.classic?.rasters} raster sprites, new ${shown.new?.bubbles} bubbles (2 sprites each)`,
  );
  console.log('\nMean over runs (ms)            classic       new    diff %');
  const row = (name: string, a: number, b: number) =>
    console.log(
      `  ${name.padEnd(26)} ${f(a)}  ${f(b)}  ${percentDiff(b, a).toFixed(1).padStart(7)}`,
    );
  row('frame interval mean', c.intervalMean, n.intervalMean);
  row('frame interval p95', c.intervalP95, n.intervalP95);
  row('CPU work mean', c.workMean, n.workMean);
  row('CPU work p95', c.workP95, n.workP95);
  console.log('\nMedian over runs (ms)          classic       new    diff %');
  row('frame interval mean', cm.intervalMean, nm.intervalMean);
  row('frame interval p95', cm.intervalP95, nm.intervalP95);
  row('CPU work mean', cm.workMean, nm.workMean);
  row('CPU work p95', cm.workP95, nm.workP95);
  // The gate is the median of the per-run mean intervals: one noisy run on a shared machine
  // does not decide it.
  const ok = withinLimit(nm.intervalMean, cm.intervalMean, args.limit);
  console.log(
    `\n${ok ? 'PASS' : 'FAIL'}: new median frame interval is ${((nm.intervalMean / cm.intervalMean) * 100).toFixed(1)}% of classic (limit ${args.limit}%)`,
  );
  if (!ok) process.exitCode = 1;
}

if (import.meta.main) await main();
