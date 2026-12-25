// Pictures of the prototype (run `bun design/menu-lab/build.ts --serve` first):
//   bun design/menu-lab/shots.ts <out dir> name=query [name=query ...]
// `@390x844` after a name sets the window, e.g. phone@390x844='place=workshop'.
import { chromium } from '@playwright/test';

const [out, ...wanted] = process.argv.slice(2);
const browser = await chromium.launch({
  args: ['--no-sandbox', '--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'],
});
await Promise.all(
  wanted.map(async (entry) => {
    const cut = entry.indexOf('='),
      [name, size = '1600x900'] = entry.slice(0, cut).split('@');
    const [width, height] = size.split('x').map(Number);
    const page = await browser.newPage({ viewport: { width: width!, height: height! } });
    page.on('pageerror', (error) => console.log(name, 'ERROR', error.message));
    page.on(
      'console',
      (message) => message.type() === 'error' && console.log(name, message.text()),
    );
    await page.goto(`http://localhost:3188/?bar=0&mute&still&${entry.slice(cut + 1)}`);
    await page.waitForFunction(() => 'ready' in window, null, { timeout: 30000 });
    await page.waitForTimeout(2200);
    await page.screenshot({ path: `${out}/${name}.png` });
    await page.close();
  }),
);
await browser.close();
