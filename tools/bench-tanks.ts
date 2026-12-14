/**
 * CPU cost per frame of ten live tier 8 tanks, classic look against new look, at 4x CPU throttle.
 *   bun tools/bench-tanks.ts [--runs 10] [--warmup 60] [--frames 150] [--throttle 4] [--limit 110]
 *     [--url <base>]
 * The `perf-tanks` fixture is frozen and stepped by hand (`window.__perfTanks`), so the time per
 * frame is the CPU work of one frame (art clocks, tank views, Pixi update and render call) and is
 * not quantised by vsync. Every repeat loads a fresh page per look and runs classic, new, then
 * classic again (the control: its difference to the first classic is the noise floor). The result
 * of a look is the minimum over the repeats, the least disturbed run on a shared machine; means
 * and medians are printed too. Exits 1 when new is more than `--limit` percent of classic.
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
  limit: number;
  url?: string;
};

const NUMBER_FLAGS = ['--runs', '--warmup', '--frames', '--throttle', '--limit'] as const;

/** Reads the command line; throws a message that names the problem. */
export function parseArgs(argv: string[]): BenchArgs {
  const args: BenchArgs = { runs: 10, warmup: 60, frames: 150, throttle: 4, limit: 110 };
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
    else if (flag === '--throttle') args.throttle = n;
    else args.limit = n;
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

/** How much larger `value` is than `base`, in percent (110 vs 100 is +10). */
export function percentDiff(value: number, base: number): number {
  return (value / base - 1) * 100;
}

/** Whether `value` is within `limit` percent of `base`. */
export function withinLimit(value: number, base: number, limit: number): boolean {
  return value <= (base * limit) / 100;
}

export type Look = 'classic' | 'new' | 'control';

/** The runs in order: each repeat is classic, new, control (classic again), so drift hits all. */
export function runOrder(runs: number): Look[] {
  return Array.from({ length: runs }, () => ['classic', 'new', 'control'] as Look[]).flat();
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
  const times: Record<Look, number[]> = { classic: [], new: [], control: [] };
  let gpu = 'unknown';
  let shown: { bubbles: number; rasters: number } | undefined;
  try {
    for (const look of runOrder(args.runs)) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      page.on('pageerror', (error) => console.error(`page error: ${error.message}`));
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: args.throttle });
      const fixtureLook = look === 'new' ? 'new' : 'classic';
      await page.goto(`${base}/?fixture=perf-tanks&look=${fixtureLook}`);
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
      const ms = await page.evaluate(
        ({ warmup, frames }) => {
          const probe = (window as any).__perfTanks;
          probe.freeze();
          probe.step(warmup);
          return probe.timeSteps(frames) as number;
        },
        { warmup: args.warmup, frames: args.frames },
      );
      if (look === 'new') shown = await page.evaluate(() => (window as any).__perfTanks.info());
      if (look === 'classic')
        shown = { bubbles: 0, ...(await page.evaluate(() => (window as any).__perfTanks.info())) };
      times[look].push(ms);
      console.log(`${look.padEnd(7)} run ${times[look].length}: ${f(ms)} ms per frame`);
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
    `  CPU throttle: ${args.throttle}x, ${args.warmup} warm up frames, ${args.frames} timed frames, ${args.runs} repeats of classic, new, control (classic again)`,
  );
  console.log(`  on screen (last run): ${JSON.stringify(shown)}`);
  console.log('\nCPU ms per frame        min     median     mean');
  for (const look of ['classic', 'new', 'control'] as Look[])
    console.log(
      `  ${look.padEnd(10)} ${f(minimum(times[look]))} ${f(median(times[look]))} ${f(mean(times[look]))}`,
    );
  const c = minimum(times.classic),
    n = minimum(times.new);
  console.log(
    `\nnew vs classic: min ${percentDiff(n, c).toFixed(1)}%, median ${percentDiff(median(times.new), median(times.classic)).toFixed(1)}%, mean ${percentDiff(mean(times.new), mean(times.classic)).toFixed(1)}%`,
  );
  console.log(
    `noise floor (control vs classic): min ${percentDiff(minimum(times.control), c).toFixed(1)}%, median ${percentDiff(median(times.control), median(times.classic)).toFixed(1)}%`,
  );
  const ok = withinLimit(n, c, args.limit);
  console.log(
    `\n${ok ? 'PASS' : 'FAIL'}: new is ${((n / c) * 100).toFixed(1)}% of classic by the minimum (limit ${args.limit}%)`,
  );
  if (!ok) process.exitCode = 1;
}

if (import.meta.main) await main();
