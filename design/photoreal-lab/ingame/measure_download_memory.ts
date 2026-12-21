// Measurement for decisions 200 and 203 (photoreal download under 20 MB, graphics memory 512 MB):
// per window size and depth it loads ?photoreal=1&depth=N, counts every byte requested under
// /photoreal (and the rest of the page), the .glb guns that loaded, and the readout's "gfx" line.
//   bun design/photoreal-lab/ingame/measure_download_memory.ts <base url> <out json>
// Env: MEASURE_SIZES ("390x844,1440x900"), MEASURE_DEPTHS ("0,20,40,60"), MEASURE_WAIT (ms, 25000).
// Run it as `flock /workspace/build-cache/ian/capture.lock bun ...`: SwiftShader only, one at a time.
import { chromium } from '@playwright/test';
import { existsSync, writeFileSync } from 'node:fs';

const [base = 'http://localhost:3917', outFile = 'download-memory.json'] = process.argv.slice(2);
const sizes = (process.env.MEASURE_SIZES ?? '390x844,1440x900').split(',').map((s) => {
  const [w, h] = s.split('x').map(Number);
  return { width: w!, height: h! };
});
const depths = (process.env.MEASURE_DEPTHS ?? '0,20,40,60').split(',').map(Number);
const wait = Number(process.env.MEASURE_WAIT ?? 25000);

const shell =
  process.env.CHROME_PATH ??
  '/home/ian/.cache/ms-playwright/chromium_headless_shell-1259/chrome-headless-shell-linux64/chrome-headless-shell';
const browser = await chromium.launch({
  executablePath: existsSync(shell) ? shell : undefined,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const results: unknown[] = [];
try {
  for (const size of sizes)
    for (const depth of depths) {
      const phone = size.width < 600;
      const context = await browser.newContext({
        viewport: size,
        deviceScaleFactor: phone ? 2 : 1,
        isMobile: phone,
        hasTouch: phone,
        serviceWorkers: 'block',
      });
      try {
        const page = await context.newPage();
        // Bytes per response, from the encoded body size the network reports.
        const cdp = await context.newCDPSession(page);
        await cdp.send('Network.enable');
        const sizeOf = new Map<string, number>();
        const urlOf = new Map<string, string>();
        cdp.on('Network.responseReceived', (e) => urlOf.set(e.requestId, e.response.url));
        cdp.on('Network.loadingFinished', (e) => sizeOf.set(e.requestId, e.encodedDataLength));
        await page.goto(`${base}/?photoreal=1&depth=${depth}`);
        await page.getByRole('button', { name: 'Play' }).click();
        const play = page.getByRole('button', { name: 'Play', exact: true });
        await play.waitFor({ timeout: 120000 });
        for (let i = 0; i < 120 && !(await play.isEnabled()); i++) await page.waitForTimeout(500);
        await play.click();
        await page.locator('.game-canvas canvas').waitFor({ timeout: 120000 });
        await page
          .locator('#map-description')
          .filter({ hasText: `Position (${depth}, 0)` })
          .waitFor({ state: 'attached', timeout: 120000 });
        // Drive right (D) through the wall into the next field, which has the enemies; keep the tank
        // alive; then let the arena fill and the pictures load.
        await page.waitForTimeout(5000);
        const count = () =>
          page.evaluate(() => {
            type Fiber = { memoizedProps?: { world?: unknown }; return?: Fiber };
            const host = document.querySelector('.game-canvas');
            const key = host && Object.keys(host).find((n) => n.startsWith('__reactFiber$'));
            let fiber = key ? (host as unknown as Record<string, Fiber>)[key] : undefined;
            for (; fiber; fiber = fiber.return) {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const world = fiber.memoizedProps?.world as any;
              if (world && 'mode' in world) {
                world.invulnerable = true;
                return world.field.enemies.length as number;
              }
            }
            return -1;
          });
        await page.keyboard.down('KeyD');
        for (let i = 0; i < 90 && (await count()) <= 0; i++) await page.waitForTimeout(1000);
        await page.keyboard.up('KeyD');
        await page.waitForTimeout(wait);
        const info = await page.evaluate(() => {
          const readout = document.querySelector('[data-photoreal-readout]');
          type Fiber = { memoizedProps?: { world?: unknown }; return?: Fiber };
          const host = document.querySelector('.game-canvas');
          const key = host && Object.keys(host).find((n) => n.startsWith('__reactFiber$'));
          let fiber = key ? (host as unknown as Record<string, Fiber>)[key] : undefined;
          let enemies = -1;
          let tank = '';
          let debug = '';
          for (; fiber; fiber = fiber.return) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const world = fiber.memoizedProps?.world as any;
            if (world && 'mode' in world) {
              world.invulnerable = true;
              enemies = world.field.enemies.length;
              debug = `field ${world.field.col},${world.field.row} cleared ${world.field.cleared} pos ${JSON.stringify(world.mapPosition)} flow ${world.flow.state} life ${world.player.life}`;
              tank = world.player.guns.map((g: { part: { type: number } }) => g.part.type).join(',');
              break;
            }
          }
          return { readout: readout?.textContent ?? '', enemies, tank, debug };
        });
        let total = 0,
          photoreal = 0,
          other = 0;
        const guns = new Set<string>();
        const files: Record<string, number> = {};
        for (const [id, url] of urlOf) {
          const bytes = sizeOf.get(id) ?? 0;
          total += bytes;
          if (new URL(url).pathname.startsWith('/photoreal')) {
            photoreal += bytes;
            const name = new URL(url).pathname.replace('/photoreal/', '');
            files[name] = bytes;
            const m = name.match(/^guns\/(\d+)\.glb/);
            if (m) guns.add(m[1]!);
          } else other += bytes;
        }
        const row = {
          size: `${size.width}x${size.height}`,
          depth,
          enemies: info.enemies,
          playerGuns: info.tank,
          gfx: /gfx ~([\d.]+) MB/.exec(info.readout)?.[1] ?? null,
          readout: info.readout.replace(/\s+/g, ' ').trim(),
          photorealMB: +(photoreal / 1048576).toFixed(2),
          pageOtherMB: +(other / 1048576).toFixed(2),
          totalMB: +(total / 1048576).toFixed(2),
          gunsLoaded: [...guns],
          files,
        };
        results.push(row);
        console.log(
          row.size,
          'depth',
          depth,
          'enemies',
          row.enemies,
          'gfx',
          row.gfx,
          'MB; photoreal',
          row.photorealMB,
          'MB; other',
          row.pageOtherMB,
          'MB; guns loaded',
          row.gunsLoaded.join(','),
          '; player guns',
          row.playerGuns,
          '|',
          info.debug,
        );
      } finally {
        await context.close();
      }
      writeFileSync(outFile, JSON.stringify(results, null, 1));
    }
} finally {
  await browser.close();
}
