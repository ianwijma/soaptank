// Real in-game check of decisions 234 and 235 (photoreal guns aim where they shoot; idle guns stay
// still): a built-in tank is put into the test arena by its code, stands still for six crops 0.2 s
// apart, then aims at a marked point and fires, and a crop with the shots in flight is taken.
//   bun design/photoreal-lab/ingame/capture_gun_aim.ts <base url> <tank name> <out prefix>
// Writes <out prefix>-idle-0..5.png and <out prefix>-aim.png. `gun_aim_sheet.py` makes the sheets.
// Run it as `flock /workspace/build-cache/ian/capture.lock bun ...` (software GL, desktop 1280x800).
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
import tanks from '../../../src/game/data/tanks.json';

const [base = 'http://localhost:3917', name = 'Hellbug', out = 'gun-aim'] = process.argv.slice(2);
const tank = (tanks.avatar_defaults as { name: string; code: string }[]).find(
  (t) => t.name === name,
);
if (!tank) throw new Error(`no built-in tank called ${name}`);
const shell =
  process.env.CHROME_PATH ??
  '/home/ian/.cache/ms-playwright/chromium_headless_shell-1259/chrome-headless-shell-linux64/chrome-headless-shell';
const browser = await chromium.launch({
  executablePath: existsSync(shell) ? shell : undefined,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
/** The aim point, in the page; the crop below holds it and the tank (it stands at about 640, 400). */
const AIM = { x: 420, y: 170 };
const clip = { x: 340, y: 120, width: 600, height: 560 };
try {
  const page = await (
    await browser.newContext({ viewport: { width: 1280, height: 800 } })
  ).newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(`${base}/?photoreal=1&depth=0`);
  await page.getByRole('button', { name: 'Play' }).click();
  await page.getByRole('button', { name: 'Test arena', exact: true }).click({ timeout: 90000 });
  await page.getByRole('button', { name: 'Enter tank code' }).click({ timeout: 60000 });
  await page.getByRole('textbox', { name: 'Tank code' }).fill(tank.code);
  await page.getByRole('button', { name: 'TRY IT' }).click();
  await page.addStyleTag({ content: '[data-photoreal-readout]{display:none!important}' });
  // Models go up one texture a frame in software GL: give them time.
  await page.waitForTimeout(60000);
  for (let i = 0; i < 6; i++) {
    await page.screenshot({ path: `${out}-idle-${i}.png`, clip, timeout: 240000 });
    await page.waitForTimeout(200);
  }
  await page.evaluate(({ x, y }) => {
    const mark = document.createElement('div');
    mark.style.cssText = `position:fixed;left:${x - 9}px;top:${y - 9}px;width:14px;height:14px;border:2px solid #e0245e;border-radius:50%;pointer-events:none;z-index:99999`;
    document.body.appendChild(mark);
  }, AIM);
  await page.mouse.move(AIM.x, AIM.y);
  await page.mouse.down();
  await page.waitForTimeout(5000);
  await page.screenshot({ path: `${out}-aim.png`, clip, timeout: 240000 });
  await page.mouse.up();
  console.log('wrote', out);
} finally {
  await browser.close();
}
