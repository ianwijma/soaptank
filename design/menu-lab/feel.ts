// Films the kit being used, and checks that its parts answer
// (run `bun design/menu-lab/build.ts --serve` first): bun design/menu-lab/feel.ts <out dir>
import { chromium } from '@playwright/test';

const out = process.argv[2]!;
const browser = await chromium.launch({
  args: ['--no-sandbox', '--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'],
});
const size = { width: 1280, height: 720 };
const context = await browser.newContext({ viewport: size, recordVideo: { dir: out, size } });
const page = await context.newPage();
page.setDefaultTimeout(5000);
const errors: string[] = [];
page.on('pageerror', (error) => errors.push(error.message));
await page.goto('http://localhost:3188/?bar=0&mute&place=kit');
await page.waitForFunction(() => 'ready' in window);
await page.waitForTimeout(900);
const kit = page.locator('#p-kit');
const over = async (name: string) => {
  const box = (await kit.getByRole('button', { name, exact: true }).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 12 });
};
const expect = (what: string, ok: boolean) => console.log(ok ? 'ok' : 'FAILED', what);

for (const name of ['Save', 'Share', 'Delete']) {
  await over(name);
  await page.waitForTimeout(250);
  await page.mouse.down();
  await page.waitForTimeout(120);
  await page.mouse.up();
  await page.waitForTimeout(350);
}
const toggle = kit.getByRole('switch');
for (const want of ['false', 'true']) {
  // The screens sway a little, so nothing ever stands still enough for an ordinary click.
  await toggle.click({ force: true });
  await page.waitForTimeout(650);
  expect(`switch to ${want}`, (await toggle.getAttribute('aria-checked')) === want);
}
for (const name of ['Three', 'Two', 'One']) {
  const button = kit.getByRole('button', { name, exact: true });
  await button.click({ force: true });
  await page.waitForTimeout(550);
  expect(`choose ${name}`, (await button.getAttribute('aria-pressed')) === 'true');
}
const slider = kit.locator('input[type=range]'),
  box = (await slider.boundingBox())!,
  y = box.y + box.height / 2,
  x = (share: number) => box.x + 16 + share * (box.width - 32);
await page.mouse.move(x(0.55), y);
await page.mouse.down();
for (const share of [0.95, 0.1, 0.7]) await page.mouse.move(x(share), y, { steps: 25 });
await page.mouse.up();
console.log('slider at', await slider.inputValue(), 'wanted 70');
expect('drag the slider', Math.abs(Number(await slider.inputValue()) - 70) <= 2);
await slider.press('ArrowRight');
expect('slider by keyboard', Math.abs(Number(await slider.inputValue()) - 71) <= 2);
await page.waitForTimeout(500);
await context.close();
await page.video()!.saveAs(`${out}/feel.webm`);
await browser.close();
console.log(errors.length ? `ERRORS ${errors.join('; ')}` : 'no page errors');
