/**
 * CPU cost per frame of ten live tier 8 tanks at 4x CPU throttle.
 *   bun tools/bench-tanks.ts [--runs 10] [--warmup 60] [--frames 150] [--throttle 4] [--url <base>]
 * The `perf-tanks` fixture is frozen and stepped by hand (`window.__perfTanks`), so the time per
 * frame is the CPU work of one frame (art clocks, tank views, Pixi update and render call) and is
 * not quantised by vsync. Every repeat loads a fresh page per run and runs the tanks, then the
 * control: the same page without tanks. The result of each is the minimum over the repeats, the
 * least disturbed run on a shared machine; means and medians are printed too.
 */
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';

export type BenchArgs = {
  runs: number;
  /** Frames stepped before timing (atlas bakes, JIT). */
  warmup: number;
  /** Frames timed per run. */
  frames: number;
  throttle: number;
  url?: string;
};

const NUMBER_FLAGS = ['--runs', '--warmup', '--frames', '--throttle'] as const;

/** Reads the command line; throws a message that names the problem. */
export function parseArgs(argv: string[]): BenchArgs {
  const args: BenchArgs = { runs: 10, warmup: 60, frames: 150, throttle: 4 };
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
    else if (flag === '--frames') args.frames = n;
    else args.throttle = n;
  }
  for (const key of ['runs', 'warmup', 'frames'] as const)
    if (!Number.isInteger(args[key])) throw new Error(`--${key} must be a whole number`);
  return args;
}

export function mean(values: readonly number[]): number {
  return values.length === 0 ? NaN : values.reduce((a, b) => a + b, 0) / values.length;
}

export function minimum(values: readonly number[]): number {
  return values.length === 0 ? NaN : Math.min(...values);
}

export function median(values: readonly number[]): number {
  return percentile(values, 50);
}

/** The nearest rank percentile (p in 0..100) of the values. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))]!;
}

export type Run = 'tanks' | 'control';

/** The runs in order: each repeat is the tanks, then the control, so drift hits both. */
export function runOrder(runs: number): Run[] {
  return Array.from({ length: runs }, () => ['tanks', 'control'] as Run[]).flat();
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
  const times: Record<Run, number[]> = { tanks: [], control: [] };
  let gpu = 'unknown';
  let shown: { bubbles: number; rasters: number } | undefined;
  try {
    for (const run of runOrder(args.runs)) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      page.on('pageerror', (error) => console.error(`page error: ${error.message}`));
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: args.throttle });
      await page.goto(`${base}/?fixture=perf-tanks${run === 'control' ? '&empty=1' : ''}`);
      await page.click('#start');
      await page.waitForFunction(
        () => /^(Ready|Error)/.test(document.querySelector('#status')?.textContent ?? ''),
        undefined,
        { timeout: 180000 },
      );
      const status = (await page.textContent('#status')) ?? '';
      if (status.startsWith('Error')) throw new Error(`perf-tanks (${run}) failed: ${status}`);
      gpu = await page.evaluate(() => {
        const gl = document.createElement('canvas').getContext('webgl');
        const info = gl?.getExtension('WEBGL_debug_renderer_info');
        return info ? String(gl!.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'unknown';
      });
      const ms = await page.evaluate(
        ({ warmup, frames }) => {
          const probe = (window as any).__perfTanks;
          probe.freeze();
          probe.step(warmup);
          return probe.timeSteps(frames) as number;
        },
        { warmup: args.warmup, frames: args.frames },
      );
      if (run === 'tanks') shown = await page.evaluate(() => (window as any).__perfTanks.info());
      times[run].push(ms);
      console.log(`${run.padEnd(7)} run ${times[run].length}: ${f(ms)} ms per frame`);
      await page.close();
    }
  } finally {
    await browser.close();
    server?.stop(true);
  }
  console.log('\nEnvironment');
  console.log(`  headless: yes (Playwright default), chrome flags: ${launch.join(' ')}`);
  console.log(`  GL renderer: ${gpu}`);
  console.log(
    `  CPU throttle: ${args.throttle}x, ${args.warmup} warm up frames, ${args.frames} timed frames, ${args.runs} repeats of tanks, control (no tanks)`,
  );
  console.log(`  on screen (last run): ${JSON.stringify(shown)}`);
  console.log('\nCPU ms per frame        min     median     mean');
  for (const run of ['tanks', 'control'] as Run[])
    console.log(
      `  ${run.padEnd(10)} ${f(minimum(times[run]))} ${f(median(times[run]))} ${f(mean(times[run]))}`,
    );
}

if (import.meta.main) await main();
