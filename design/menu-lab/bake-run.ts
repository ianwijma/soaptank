// Writes the prototype's tank pictures to out/site/art (run `bun run dev --port 3177` first):
//   bun design/menu-lab/bake-run.ts
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const here = import.meta.dir;
const art = `${here}/out/site/art`;
mkdirSync(art, { recursive: true });
const built = await Bun.build({ entrypoints: [`${here}/bake.ts`], target: 'browser' });
if (!built.success) throw new Error(built.logs.join('\n'));
const browser = await chromium.launch({
  args: ['--no-sandbox', '--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'],
});
const page = await browser.newPage();
await page.goto('http://localhost:3177/healthz', { timeout: 60000 });
await page.addScriptTag({ content: await built.outputs[0]!.text(), type: 'module' });
await page.waitForFunction(() => 'bake' in window);
const names = process.argv.slice(2);
if (!names.length) {
  console.log(
    await page.evaluate(() =>
      (window as never as { tankNames(): string[] }).tankNames().join(', '),
    ),
  );
} else {
  const pictures = await page.evaluate(
    (list) =>
      (window as never as { bake(n: string[], s: number): Promise<Record<string, string>> }).bake(
        list,
        200,
      ),
    names,
  );
  for (const [name, url] of Object.entries(pictures)) {
    const file = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
    await Bun.write(`${art}/${file}`, Buffer.from(url.split(',')[1]!, 'base64'));
    console.log(file);
  }
}
await browser.close();
