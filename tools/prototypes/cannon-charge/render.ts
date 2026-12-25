// PROTOTYPE (decision 298): renders the three charge options as pictures (software GL only).
//   bun tools/prototypes/cannon-charge/render.ts <outDir> [sheet|game|video ...]
import { chromium, type Page } from '@playwright/test';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import sharp, { type OverlayOptions } from 'sharp';

const [out, ...wanted] = process.argv.slice(2);
if (!out) throw new Error('usage: render.ts <outDir> [sheet|game|video ...]');
const does = (name: string) => wanted.length === 0 || wanted.includes(name);
mkdirSync(out, { recursive: true });

const OPTIONS = [
  ['a', 'A: Soap bubble'],
  ['b', 'B: Water gathers'],
  ['c', 'C: Boiling muzzle'],
] as const;
const DPR = 3;

const build = await Bun.build({
  entrypoints: [join(import.meta.dir, 'page.ts')],
  target: 'browser',
});
if (!build.success) throw new AggregateError(build.logs, 'Could not build the page');
const bundle = await build.outputs[0]!.text();
const PHOTOREAL = resolve(import.meta.dir, '../../../public/photoreal');
const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === '/')
      return new Response(
        '<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><style>body{margin:0;background:#000}#stage{width:550px;height:450px}canvas{display:block}</style><div id="stage"></div><script type="module" src="/page.js"></script>',
        { headers: { 'content-type': 'text/html' } },
      );
    if (path === '/page.js')
      return new Response(bundle, { headers: { 'content-type': 'application/javascript' } });
    if (path.startsWith('/photoreal/')) {
      const full = resolve(PHOTOREAL, decodeURIComponent(path.slice('/photoreal/'.length)));
      const file = Bun.file(full);
      if (full.startsWith(PHOTOREAL + sep) && (await file.exists()))
        return new Response(file, {
          headers: {
            'content-type': full.endsWith('.glb') ? 'model/gltf-binary' : file.type,
          },
        });
    }
    return new Response('Not found', { status: 404 });
  },
});

const browser = await chromium.launch({
  executablePath: existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

type State = { x: number; y: number; shots: number; elapsed: number | null };

async function open(option: string, side: 'player' | 'enemy', dpr: number) {
  const page = await browser.newPage({
    viewport: { width: 550, height: 450 },
    deviceScaleFactor: dpr,
  });
  page.on('pageerror', (error) => console.error(`page error: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') console.error(`console: ${message.text()}`);
  });
  await page.goto(`http://127.0.0.1:${server.port}/`);
  await page.waitForFunction(() => 'setup' in window);
  await page.evaluate(
    ([o, s]) => (window as never as { setup: (...a: unknown[]) => Promise<void> }).setup(o, s),
    [option, side],
  );
  return page;
}

/** Draws step `step` and cuts `w` x `h` view px whose centre is `dx`, `dy` from the tank's. */
async function shot(
  page: Page,
  step: number,
  dx: number,
  dy: number,
  w: number,
  h: number,
  flash = false,
) {
  const state = await page.evaluate(
    ([s, f]) => (window as never as { advance: (s: number, f: boolean) => State }).advance(s, f),
    [step, flash] as const,
  );
  await page.waitForTimeout(60);
  const png = await page.screenshot({
    clip: { x: state.x + dx - w / 2, y: state.y + dy - h / 2, width: w, height: h },
  });
  return { png, state };
}

type Word = { x: number; y: number; size: number; value: string; anchor?: string };
const text = (width: number, height: number, words: Word[]) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${words
      .map(
        (w) =>
          `<text x="${w.x}" y="${w.y}" font-family="Arial, sans-serif" font-weight="bold" font-size="${w.size}" text-anchor="${w.anchor ?? 'start'}" fill="#ffffff">${w.value}</text>`,
      )
      .join('')}</svg>`,
  );
const BACK = '#0f1f2a';
const canvas = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 4, background: BACK } });

try {
  if (does('sheet')) {
    const cw = 420,
      ch = 320,
      gap = 12,
      head = 170,
      row = 76;
    const width = gap + 4 * (cw + gap);
    const foot = 70;
    const height = head + 3 * (row + ch + gap) + foot;
    const layers: OverlayOptions[] = [];
    const words: Word[] = [
      {
        x: width / 2,
        y: height - 22,
        size: 40,
        value: 'Shot leaves: the game&#8217;s white screen flash is left out here.',
        anchor: 'middle',
      },
      {
        x: width / 2,
        y: 68,
        size: 54,
        value: 'Question 1 of 1: Massive Cannon charge',
        anchor: 'middle',
      },
      ...['Start', 'Half', 'Full', 'Shot leaves'].map((value, i) => ({
        x: gap + i * (cw + gap) + cw / 2,
        y: 144,
        size: 52,
        value,
        anchor: 'middle',
      })),
    ];
    for (const [r, [option, name]] of OPTIONS.entries()) {
      const top = head + r * (row + ch + gap);
      words.push({ x: gap + 4, y: top + 56, size: 52, value: name });
      const page = await open(option, 'player', DPR);
      for (const [i, step] of [4, 13, 25, 29].entries()) {
        const { png, state } = await shot(page, step, 78, 0, 176, (176 * ch) / cw);
        console.log(option, step, JSON.stringify(state));
        layers.push({
          input: await sharp(png).resize(cw, ch).toBuffer(),
          left: gap + i * (cw + gap),
          top: top + row,
        });
      }
      await page.close();
    }
    await canvas(width, height)
      .composite([...layers, { input: text(width, height, words), left: 0, top: 0 }])
      .png()
      .toFile(join(out, 'charge-options.png'));
  }

  if (does('game')) {
    // Two device px per view px: a phone shows the game's 550 px wide view at about half that.
    const cw = 440,
      ch = 300,
      gap = 12,
      head = 100,
      row = 56;
    const width = gap + 2 * (cw + gap);
    const height = head + 3 * (row + ch + gap);
    const layers: OverlayOptions[] = [];
    const words: Word[] = [
      { x: gap + cw / 2, y: 66, size: 42, value: 'Player', anchor: 'middle' },
      { x: 2 * gap + cw + cw / 2, y: 66, size: 42, value: 'Enemy', anchor: 'middle' },
    ];
    for (const [r, [option, name]] of OPTIONS.entries()) {
      const top = head + r * (row + ch + gap);
      words.push({ x: gap + 4, y: top + 42, size: 38, value: `${name} (full)` });
      for (const [i, side] of (['player', 'enemy'] as const).entries()) {
        const page = await open(option, side, 2);
        const { png } = await shot(page, 25, side === 'player' ? 30 : -30, 0, cw / 2, ch / 2);
        layers.push({ input: png, left: gap + i * (cw + gap), top: top + row });
        await page.close();
      }
    }
    await canvas(width, height)
      .composite([...layers, { input: text(width, height, words), left: 0, top: 0 }])
      .png()
      .toFile(join(out, 'charge-options-game.png'));
  }

  if (does('video')) {
    if (!Bun.which('ffmpeg')) console.log('ffmpeg is missing: no video');
    else {
      const cw = 360,
        ch = 280,
        gap = 8,
        head = 100;
      const width = gap + 3 * (cw + gap);
      const height = head + ch + gap;
      const FIRST = -8,
        LAST = 44;
      // Normal speed with the game's screen flash, slow without it (it hides the release).
      const record = async (flash: boolean) => {
        const cells: Buffer[][] = [];
        for (const [option] of OPTIONS) {
          const page = await open(option, 'player', 2);
          const own: Buffer[] = [];
          for (let step = FIRST; step <= LAST; step++) {
            const { png } = await shot(page, step, 84, 0, 180, (180 * ch) / cw, flash);
            own.push(await sharp(png).resize(cw, ch).png().toBuffer());
          }
          cells.push(own);
          await page.close();
          console.log('video frames', option, flash);
        }
        return cells;
      };
      const frames = mkdtempSync(join(tmpdir(), 'cannon-charge-'));
      const compose = (cells: Buffer[][], index: number, speed: string) =>
        canvas(width, height)
          .composite([
            ...cells.map((own, i) => ({
              input: own[index]!,
              left: gap + i * (cw + gap),
              top: head,
            })),
            {
              input: text(width, height, [
                { x: width / 2, y: 40, size: 34, value: speed, anchor: 'middle' },
                ...OPTIONS.map(([, name], i) => ({
                  x: gap + i * (cw + gap) + cw / 2,
                  y: 86,
                  size: 30,
                  value: name,
                  anchor: 'middle',
                })),
              ]),
              left: 0,
              top: 0,
            },
          ])
          .png();
      // Output at 50 fps, one game step per frame at normal speed; slow is five frames per step.
      let n = 0;
      const count = LAST - FIRST + 1;
      for (const [speed, repeat, loops, flash] of [
        ['Normal speed', 1, 4, true],
        ['Slow (5x), no screen flash', 5, 2, false],
      ] as const) {
        const cells = await record(flash);
        const made: Buffer[] = [];
        for (let i = 0; i < count; i++) made.push(await compose(cells, i, speed).toBuffer());
        for (let loop = 0; loop < loops; loop++)
          for (let i = 0; i < count; i++)
            for (let r = 0; r < repeat; r++)
              await Bun.write(join(frames, `${String(n++).padStart(5, '0')}.png`), made[i]!);
      }
      const ffmpeg = Bun.spawnSync([
        'ffmpeg',
        '-y',
        '-loglevel',
        'error',
        '-framerate',
        '50',
        '-i',
        join(frames, '%05d.png'),
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-crf',
        '18',
        join(out, 'charge-options.mp4'),
      ]);
      rmSync(frames, { recursive: true, force: true });
      if (ffmpeg.exitCode !== 0) throw new Error(ffmpeg.stderr.toString());
      console.log('video seconds', n / 50);
    }
  }
} finally {
  await browser.close();
  server.stop();
}
