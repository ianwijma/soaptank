// Real in-game hunt for the black line next to the beam (decision 235 leftover): a built-in tank
// with a beam cannon is put into the test arena by its code, holds fire and turns its aim round
// the tank, with or without moving, and a picture of the whole page is taken each step. The
// beams of the world are printed with every picture.
//   bun design/photoreal-lab/ingame/capture_beam_line.ts <base url> <tank name> <out prefix> [steps]
// Env: LINE_DEPTH (default 0), LINE_MOVE (a key to hold while it fires), LINE_SPACE=1 (hold space).
// Run it as `flock /workspace/build-cache/ian/capture.lock bun ...` (software GL, desktop 1280x800).
import { chromium } from '@playwright/test';
import { existsSync, writeFileSync } from 'node:fs';
import tanks from '../../../src/game/data/tanks.json';

const [base = 'http://localhost:3917', name = 'Destroyer', out = 'beam-line', stepsArg = '8'] =
  process.argv.slice(2);
const steps = Number(stepsArg);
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
try {
  const page = await (
    await browser.newContext({ viewport: { width: 1280, height: 800 } })
  ).newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(
    `${base}/?${process.env.LINE_LOOK ?? 'photoreal=1'}&depth=${process.env.LINE_DEPTH ?? 0}`,
  );
  await page.getByRole('button', { name: 'Play' }).click();
  await page.getByRole('button', { name: 'Test arena', exact: true }).click({ timeout: 90000 });
  await page.getByRole('button', { name: 'Enter tank code' }).click({ timeout: 60000 });
  await page.getByRole('textbox', { name: 'Tank code' }).fill(tank.code);
  await page.getByRole('button', { name: 'TRY IT' }).click();
  await page.addStyleTag({ content: '[data-photoreal-readout]{display:none!important}' });
  await page.waitForTimeout(60000);
  const close = page.getByRole('button', { name: 'Close secondary weapon help' });
  await close.click({ timeout: 5000 }).catch(() => undefined);
  const files: string[] = [];
  if (process.env.LINE_MOVE) await page.keyboard.down(process.env.LINE_MOVE);
  if (process.env.LINE_SPACE === '1') await page.keyboard.down('Space');
  await page.mouse.move(640, 200);
  await page.mouse.down();
  const only = process.env.LINE_ONLY?.split(',').map(Number);
  for (let i = 0; i < steps; i++) {
    if (only && !only.includes(i)) continue;
    const a = (i / steps) * Math.PI * 2;
    await page.mouse.move(640 + Math.cos(a) * 300, 400 + Math.sin(a) * 300);
    await page.waitForTimeout(700);
    const file = `${out}-${String(i).padStart(2, '0')}.png`;
    await page.screenshot({ path: file, timeout: 240000 });
    files.push(file);
    const beams = await page.evaluate(() => {
      type Fiber = { memoizedProps?: { world?: unknown }; return?: Fiber };
      const host = document.querySelector('.game-canvas');
      const key = host && Object.keys(host).find((n) => n.startsWith('__reactFiber$'));
      let fiber = key ? (host as unknown as Record<string, Fiber>)[key] : undefined;
      for (; fiber; fiber = fiber.return) {
        const world = fiber.memoizedProps?.world as
          | {
              mode?: unknown;
              bullets: {
                kind: string;
                dead: boolean;
                x: number;
                y: number;
                angle: number;
                beamLength?: number;
              }[];
            }
          | undefined;
        if (world && 'mode' in world)
          return world.bullets
            .filter((b) => b.kind === 'beam' || b.kind === 'healBeam')
            .map((b) => [
              b.kind,
              b.dead,
              Math.round(b.x),
              Math.round(b.y),
              Math.round(b.angle),
              Math.round(b.beamLength ?? -1),
            ]);
      }
      return 'no world';
    });
    console.log(i, Math.round((a * 180) / Math.PI), JSON.stringify(beams));
  }
  await page.mouse.up();
  writeFileSync(`${out}.json`, JSON.stringify(files));
} finally {
  await browser.close();
}
