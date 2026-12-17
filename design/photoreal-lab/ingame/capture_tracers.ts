// Steel tracers (decision 205) in a fight: the running game on an upright phone at depth 0 and
// depth 60, the player holding fire at the top of the screen, so shots from both sides are in flight.
//   bun design/photoreal-lab/ingame/capture_tracers.ts <base url> <out dir> [shots per depth]
// Writes tracers-d<depth>-<n>.png into <out dir>; `tracers_sheet.py` picks two and puts them side
// by side. Software GL (SwiftShader) only. Use a localhost base url (the dev server blocks 127.0.0.1).
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const [base = 'http://localhost:3201', out = 'tracers-out', countArg = '6'] = process.argv.slice(2);
const count = Number(countArg);
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  for (const depth of [0, 60]) {
    // A phone-sized viewport with a mouse (not touch), so a held left button is the fire button.
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      // a phone page (so the HUD fits the 390 px frame), still driven by the mouse
      isMobile: true,
      serviceWorkers: 'block',
    });
    try {
      const page = await context.newPage();
      page.on('pageerror', (e) => console.log('pageerror', e.message));
      page.on('console', (m) => {
        const text = m.text();
        if (/photoreal|shot layer|GL|shader|WebGL/i.test(text) && m.type() !== 'log')
          console.log(`console.${m.type()}`, text.slice(0, 300));
      });
      await page.goto(`${base}/?photoreal=1&depth=${depth}`);
      await page.getByRole('button', { name: 'Play' }).click();
      const play = page.getByRole('button', { name: 'Play', exact: true });
      await play.waitFor({ timeout: 60000 });
      for (let i = 0; i < 60 && !(await play.isEnabled()); i++) await page.waitForTimeout(500);
      await play.click();
      await page.locator('.game-canvas canvas').waitFor({ timeout: 90000 });
      await page
        .locator('#map-description')
        .filter({ hasText: `Position (${depth}, 0)` })
        .waitFor({ state: 'attached', timeout: 60000 });
      await page.waitForTimeout(16000);
      await page.addStyleTag({ content: '[data-photoreal-readout]{display:none!important}' });
      // aim up the screen and hold fire
      await page.mouse.move(195, 200);
      await page.mouse.down();
      // The first field has no enemies: drive out of its bubble (right) into the next one, where
      // they are, then stop and keep firing.
      await page.keyboard.down('KeyD');
      for (let n = 0; n < count; n++) {
        await page.waitForTimeout(2500);
        if (n === Number(process.env.TRACERS_STOP ?? 3)) await page.keyboard.up('KeyD');
        console.log(await page.locator('#map-description').innerText());
        const path = `${out}/tracers-d${depth}-${n}.png`;
        await page.screenshot({ path, timeout: 240000 });
        console.log('wrote', path);
      }
      await page.mouse.up();
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
