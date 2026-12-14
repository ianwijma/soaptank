/**
 * Renders every visual fixture with the classic and the new look and writes a side by side PNG
 * (left classic, right new) plus the raw halves.
 *   bun tools/look-compare.ts --out <dir> [--fixture <name>]... [--size 1280x800] [--url <base>]
 *     [--baseline <dir>] [--query <k=v&...>]
 * `--query` is added to every fixture address, e.g. `--query "light=0.5"` or `field=60,0`.
 * `--baseline <dir>` also compares each classic half with `<dir>/<fixture>-classic.png` and exits 1
 * when any differ: the guard that the classic look stays pixel-identical.
 */
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

export type CompareArgs = {
  fixtures: string[];
  out: string;
  size: { width: number; height: number };
  url?: string;
  baseline?: string;
  /** Extra query parameters for every fixture address, such as `light=0.5&field=60,0`. */
  query?: string;
};

/** Reads the command line; throws a message that names the problem. */
export function parseArgs(argv: string[]): CompareArgs {
  const fixtures: string[] = [];
  let out: string | undefined;
  let url: string | undefined;
  let baseline: string | undefined;
  let query: string | undefined;
  let size = { width: 1280, height: 800 };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (!['--fixture', '--out', '--size', '--url', '--baseline', '--query'].includes(flag))
      throw new Error(`Unknown argument ${flag}`);
    if (value === undefined || value.startsWith('--')) throw new Error(`${flag} needs a value`);
    i++;
    if (flag === '--fixture') fixtures.push(value);
    else if (flag === '--out') out = value;
    else if (flag === '--url') url = value;
    else if (flag === '--baseline') baseline = value;
    else if (flag === '--query') query = value.replace(/^[?&]/, '');
    else {
      const match = /^(\d+)x(\d+)$/.exec(value);
      if (!match || +match[1] < 1 || +match[2] < 1)
        throw new Error(`--size must be WxH, got ${value}`);
      size = { width: +match[1], height: +match[2] };
    }
  }
  if (!out) throw new Error('--out <dir> is required');
  return {
    fixtures,
    out,
    size,
    ...(url ? { url } : {}),
    ...(baseline ? { baseline } : {}),
    ...(query ? { query } : {}),
  };
}

/** Throws a message that names each unknown fixture and lists the valid ones. */
export function checkFixtureNames(names: string[], valid: string[]) {
  const unknown = names.filter((name) => !valid.includes(name));
  if (unknown.length > 0)
    throw new Error(`Unknown fixture ${unknown.join(', ')}. Valid fixtures: ${valid.join(', ')}`);
}

export type RawImage = { data: Uint8Array; width: number; height: number };

/** How many pixels differ in any channel. Images of different size differ in every pixel of the larger. */
export function countChangedPixels(a: RawImage, b: RawImage): number {
  if (a.width !== b.width || a.height !== b.height)
    return Math.max(a.width * a.height, b.width * b.height);
  let changed = 0;
  for (let p = 0; p < a.width * a.height; p++) {
    const i = p * 4;
    if (
      a.data[i] !== b.data[i] ||
      a.data[i + 1] !== b.data[i + 1] ||
      a.data[i + 2] !== b.data[i + 2] ||
      a.data[i + 3] !== b.data[i + 3]
    )
      changed++;
  }
  return changed;
}

export const LABEL_BAR = 32;

/** Where each half and its label bar go on the composed sheet. */
export function compareLayout(width: number, height: number) {
  return {
    width: width * 2,
    height: height + LABEL_BAR,
    bars: [
      { left: 0, top: 0, width, height: LABEL_BAR },
      { left: width, top: 0, width, height: LABEL_BAR },
    ],
    images: [
      { left: 0, top: LABEL_BAR },
      { left: width, top: LABEL_BAR },
    ],
  };
}

function escapeXml(text: string) {
  return text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
}

function labelBar(text: string, width: number) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${LABEL_BAR}">` +
      `<rect width="${width}" height="${LABEL_BAR}" fill="#10303d"/>` +
      `<text x="12" y="21" font-family="Arial, sans-serif" font-size="16" fill="#d5f3fa">${escapeXml(text)}</text></svg>`,
  );
}

async function raw(png: Buffer): Promise<RawImage> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

async function compose(
  fixture: string,
  classic: Buffer,
  other: Buffer,
  width: number,
  height: number,
) {
  const layout = compareLayout(width, height);
  return sharp({
    create: {
      width: layout.width,
      height: layout.height,
      channels: 4,
      background: '#000000',
    },
  })
    .composite([
      { input: labelBar(`classic · ${fixture}`, width), ...layout.bars[0] },
      { input: labelBar(`new · ${fixture}`, width), ...layout.bars[1] },
      { input: classic, ...layout.images[0] },
      { input: other, ...layout.images[1] },
    ])
    .png()
    .toBuffer();
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  mkdirSync(args.out, { recursive: true });
  // Loaded here: importing it builds the fixture bundle, which the unit tests do not need.
  const server = args.url ? undefined : (await import('./visual-fixtures')).startFixtureServer(0);
  const base = args.url ?? `http://127.0.0.1:${server!.port}`;
  const browser = await chromium.launch({
    executablePath: existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined,
    args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  let differing = 0;
  try {
    const page = await browser.newPage({ viewport: args.size });
    page.on('pageerror', (error) => console.error(`page error: ${error.message}`));
    const shoot = async (fixture: string, look: 'classic' | 'new') => {
      await page.goto(
        `${base}/?fixture=${encodeURIComponent(fixture)}&look=${look}${args.query ? `&${args.query}` : ''}`,
      );
      await page.click('#start');
      await page.waitForFunction(
        () => /^(Ready|Error)/.test(document.querySelector('#status')?.textContent ?? ''),
        undefined,
        { timeout: 120000 },
      );
      const status = (await page.textContent('#status')) ?? '';
      if (status.startsWith('Error'))
        throw new Error(`Fixture ${fixture} (${look}) failed: ${status}`);
      // A last frame to settle after the page says it is ready.
      await page.waitForTimeout(250);
      return page.screenshot();
    };
    await page.goto(base);
    const valid = await page.$$eval('#fixture option', (options) =>
      options.map((option) => (option as HTMLOptionElement).value),
    );
    checkFixtureNames(args.fixtures, valid);
    const names = args.fixtures.length > 0 ? args.fixtures : valid;
    for (const name of names) {
      const classic = await shoot(name, 'classic');
      const other = await shoot(name, 'new');
      writeFileSync(join(args.out, `${name}-classic.png`), classic);
      writeFileSync(join(args.out, `${name}-new.png`), other);
      const a = await raw(classic);
      const b = await raw(other);
      writeFileSync(
        join(args.out, `${name}-compare.png`),
        await compose(name, classic, other, a.width, a.height),
      );
      let line = `${name}: ${countChangedPixels(a, b)} pixels differ classic vs new`;
      if (args.baseline) {
        const file = join(args.baseline, `${name}-classic.png`);
        if (!existsSync(file)) {
          line += `; baseline missing (${file})`;
          differing++;
        } else {
          const changed = countChangedPixels(a, await raw(readFileSync(file)));
          line += `; ${changed} pixels differ from baseline classic`;
          if (changed > 0) differing++;
        }
      }
      console.log(line);
    }
  } finally {
    await browser.close();
    server?.stop(true);
  }
  if (differing > 0) {
    console.error(`${differing} fixture(s) differ from the baseline`);
    process.exitCode = 1;
  }
}

if (import.meta.main) await main();
