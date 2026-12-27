import { expect, test } from './helpers/frame-paced-test';
import { photorealFiles } from './helpers/photoreal-files';

test(`win shows the live view at birth, shares stopped World frames and releases its lifetime`, async ({
  page,
}) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const fetched = photorealFiles(page);
  await page.goto('http://127.0.0.1:3102/');
  await page.getByLabel('Fixture').selectOption('win-screen');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  // The fixture's own output: while the run starts, the loading screen has a status region too.
  await expect(page.locator('#status')).toContainText('Ready', { timeout: 60000 });
  const host = page.locator('#stage');
  const next = (count: number) =>
    page.getByRole('button', { name: `Win advance ${count}`, exact: true }).click();
  const complete = () =>
    page.getByRole('button', { name: 'Complete boss field', exact: true }).click();
  await expect(host).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  expect(fetched()).toBeGreaterThan(0);
  await complete();
  const state = page.locator('[data-win-age]');
  await expect(state).toHaveAttribute('data-win-age', '0');
  expect(JSON.parse((await host.getAttribute('data-birth'))!)).toEqual({
    cleared: false,
    completed: false,
    editEnabled: false,
    forced: false,
    playerAge: 0,
  });
  // Main's fresh red flash is painted on its own canvas above the live view and the dim.
  await expect
    .poll(() =>
      host.locator('.main-flashes').evaluate((node) => {
        const [red] = (node as HTMLCanvasElement).getContext('2d')!.getImageData(45, 45, 1, 1).data;
        return red;
      }),
    )
    .toBeGreaterThan(150);
  await host.screenshot();
  const age = Number(await host.getAttribute('data-player-age'));
  const art = Number(await host.getAttribute('data-art-age'));
  const backgrounds = await host.getAttribute('data-background-ages');
  await expect(host).toHaveAttribute('data-hit-timer', '9');
  await next(5);
  await expect(state).toHaveAttribute('data-win-age', '5');
  await expect(host).toHaveAttribute('data-player-age', String(age));
  await expect(host).toHaveAttribute('data-art-age', String(art + 5));
  await expect(host).toHaveAttribute('data-hit-timer', '4');
  await expect(host).toHaveAttribute('data-background-ages', backgrounds!);
  for (let i = 0; i < 6; i++) await next(5);
  for (let i = 0; i < 4; i++) await next(1);
  await expect(state).toHaveAttribute('data-win-age', '39');
  await expect(state).toHaveAttribute('data-dim-progress', '39');
  await expect(state).toHaveAttribute('data-foreground-raised', 'false');
  await next(1);
  await expect(state).toHaveAttribute('data-content-frame', '2');
  await expect(state).toHaveAttribute('data-foreground-raised', 'true');
  await expect(page.locator('.win-foreground')).toHaveCSS('opacity', '0');
  await next(1);
  await expect(state).toHaveAttribute('data-content-frame', '3');
  await expect(page.locator('.win-foreground')).toHaveCSS('opacity', '0.0859375');
  await next(20);
  await next(1);
  await expect(state).toHaveAttribute('data-content-frame', '24');
  await expect(page.locator('.win-foreground')).toHaveCSS('opacity', '1');
  await next(1);
  await expect(state).toHaveAttribute('data-content-frame', '25');
  await host.screenshot();
  await page.getByRole('button', { name: 'Win save stopped return', exact: true }).click();
  await page.getByRole('button', { name: 'Continue Your Game', exact: true }).click();
  await expect(state).toHaveCount(0);
  await expect(host).toHaveAttribute('data-disposed-age', '63');
  await expect(host).toHaveAttribute('data-world-mode', 'stopped');
  await expect(host).toHaveAttribute('data-same-world', 'true');
  await expect(host).toHaveAttribute('data-boss-defeated', 'true');
  await expect(page.locator('.game-canvas')).toBeFocused();
  await next(1);
  expect(JSON.parse((await host.getAttribute('data-background-ages'))!)).toEqual(
    JSON.parse(backgrounds!).map((value: number) => value + 1),
  );
  await page.getByRole('button', { name: 'Win new game', exact: true }).click();
  await expect(host).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  await expect(host).toHaveAttribute('data-same-world', 'false');
  await complete();
  await next(20);
  await next(20);
  await next(1);
  // Not before it can be seen.
  await expect(page.locator('.win-foam')).toHaveAttribute('inert', '');
  await next(20);
  await page.getByRole('button', { name: 'Main Menu', exact: true }).click();
  await expect(state).toHaveCount(0);
  await expect(page.locator('.game-canvas')).toHaveCount(0);
  await expect(host).toHaveAttribute('data-world-mode', 'menu');
  const oldArt = await host.getAttribute('data-art-age');
  await next(5);
  await expect(host).toHaveAttribute('data-art-age', oldArt!);
  await page.getByRole('button', { name: 'Win new game', exact: true }).click();
  await expect(host).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  await expect(host).toHaveAttribute('data-same-world', 'false');
  await expect(host).toHaveAttribute('data-boss-defeated', 'false');
  await expect(host).toHaveAttribute('data-player-age', '0');
  expect(errors).toEqual([]);
});
