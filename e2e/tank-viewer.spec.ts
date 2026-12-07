import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { waitForMainMenu } from './helpers/main-menu';
import { readCreatorDesign, dropPreview } from './helpers/creator';
import { encodeFixtureTank } from './helpers/tank-code';
import type { TankDesign } from '../src/game/core/types';
const data = JSON.parse(readFileSync(resolve('src/game/data/tanks.json'), 'utf8'));
const enemy: TankDesign =
  data.enemy_tanks.find(
    (t: TankDesign) => t.classId === 1 && t.parts.some((p) => p.type === 1002),
  ) ?? data.enemy_tanks[0];
const snapshot = readCreatorDesign;
test(`creator load uses the local viewer, animated cards, code view and fresh editor routing`, async ({
  page,
  context,
}) => {
  const errors: string[] = [],
    outbound: string[] = [];
  const custom = { ...enemy, id: 'L10000099', name: 'AAA Local Tank' };
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(
    (tank) =>
      localStorage.setItem(
        'soaptank.profile.v1',
        JSON.stringify({
          version: 1,
          tankViewerHelpSeen: true,
          creatorHelpSeen: true,
          tanks: [tank],
          achievements: [],
          progression: [],
          nextTankId: 10000100,
          settings: {},
        }),
      ),
    custom,
  );
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (!/^(http:\/\/(localhost|127\.0\.0\.1):|data:|blob:)/.test(r.url())) outbound.push(r.url());
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Enemy tank creator', exact: true }).click();
  await dropPreview(page, 40, 0);
  expect((await snapshot(page)).parts.length).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Load a Tank...', exact: true }).click();
  const viewer = page.locator('.tank-viewer');
  await expect(viewer).toHaveAttribute('data-viewer-ready', 'true');
  await expect(page.locator('.creator')).toHaveCount(0);
  await expect(viewer.locator('.viewer-select-tank')).toHaveCount(4);
  await expect(viewer).toContainText(
    `Page: 1 out of: ${Math.ceil((data.enemy_tanks.length + 1) / 4)}`,
  );
  await expect(page.getByRole('button', { name: 'Previous page', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Next page', exact: true }).click();
  await expect(viewer).toContainText('Page: 2 out of:');
  await page.getByRole('button', { name: 'First page', exact: true }).click();
  await expect(viewer.locator('.viewer-sort-motion')).toHaveAttribute('data-icon-frame', '5');
  await page.getByRole('button', { name: 'Sort tanks', exact: true }).click();
  await page.getByRole('button', { name: 'Sort by name', exact: true }).click();
  expect(
    await page
      .locator('.stage-frame,.stage-space,.tank-viewer')
      .evaluateAll((nodes) => nodes.map((n) => ({ x: n.scrollLeft, y: n.scrollTop }))),
  ).toEqual([
    { x: 0, y: 0 },
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ]);
  // Oversized retained artwork must not turn either fixed stage container into a scrollport.
  const scroll = await page.locator('.stage-frame,.stage-space').evaluateAll((nodes) =>
    nodes.map((node) => {
      const probe = document.createElement('div');
      probe.style.cssText = 'position:absolute;left:200%;top:200%;width:1px;height:1px';
      node.append(probe);
      node.scrollLeft = 11;
      node.scrollTop = 13;
      const result = { x: node.scrollLeft, y: node.scrollTop };
      probe.remove();
      node.scrollLeft = node.scrollTop = 0;
      return result;
    }),
  );
  expect(scroll).toEqual([
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ]);
  expect(
    await viewer
      .locator('.viewer-card')
      .first()
      .evaluate((node) => {
        const r = node.getBoundingClientRect(),
          stage = document.querySelector('.tank-viewer')!.getBoundingClientRect();
        return (r.x - stage.x) / (stage.width / 550);
      }),
  ).toBeCloseTo(114.75, 1);
  const expected = [...data.enemy_tanks, custom]
    .sort((a, b) =>
      a.name.toLowerCase() < b.name.toLowerCase()
        ? -1
        : a.name.toLowerCase() > b.name.toLowerCase()
          ? 1
          : 0,
    )
    .slice(0, 4);
  expect(
    await viewer
      .locator('.viewer-select-tank')
      .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('aria-label'))),
  ).toEqual(expected.map((t) => `Load ${t.name}`));
  await viewer.screenshot();
  const copy = page.getByRole('button', { name: 'Copy code for AAA Local Tank', exact: true });
  await copy.click();
  await expect(copy).toBeDisabled();
  const localCode = await page.evaluate(() => navigator.clipboard.readText());
  expect(localCode).toMatch(/^ST2\.[A-Za-z0-9_-]+$/);
  // The copied code is read at once. The slow, dismissable read below is the old code's: it is
  // decrypted by the browser and keeps the tank's name.
  const oldCode = encodeFixtureTank(custom);
  await page.getByRole('button', { name: 'Delete AAA Local Tank', exact: true }).click();
  const remove = page.getByRole('dialog', { name: 'Delete AAA Local Tank?', exact: true });
  await remove.getByRole('button', { name: 'No', exact: true }).click();
  await page.getByRole('button', { name: 'Delete AAA Local Tank', exact: true }).click();
  await remove.getByRole('button', { name: 'Yes', exact: true }).click();
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!).tanks),
  ).toHaveLength(0);
  await page.getByRole('button', { name: 'View tank from code', exact: true }).click();
  const code = page.getByRole('dialog', { name: 'Enter tank code', exact: true });
  await code.getByRole('textbox', { name: 'Tank code', exact: true }).fill(oldCode);
  // Browser crypto is asynchronous; a dismissed read must keep the preceding queue.
  await page.evaluate(() => {
    const state = window as unknown as {
      releaseTankCodeRead?: () => void;
      tankCodeReadFinished?: boolean;
    };
    const decrypt = crypto.subtle.decrypt.bind(crypto.subtle);
    let first = true;
    crypto.subtle.decrypt = async (...args: Parameters<SubtleCrypto['decrypt']>) => {
      if (first) {
        first = false;
        await new Promise<void>((resolve) => {
          state.releaseTankCodeRead = () => {
            crypto.subtle.decrypt = decrypt;
            resolve();
          };
        });
        try {
          return await decrypt(...args);
        } finally {
          state.tankCodeReadFinished = true;
        }
      }
      return decrypt(...args);
    };
  });
  await code.getByRole('button', { name: 'Submit tank code', exact: true }).click();
  await expect(code.getByRole('button', { name: 'Submit tank code', exact: true })).toBeDisabled();
  // After a rendering update the browser has moved focus off the disabled button.
  // The dialog must hold it, or Escape would go to BODY.
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await expect(code).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(code).toHaveCount(0);
  await page.waitForFunction(
    () => !!(window as unknown as { releaseTankCodeRead?: () => void }).releaseTankCodeRead,
  );
  await page.evaluate(() =>
    (window as unknown as { releaseTankCodeRead: () => void }).releaseTankCodeRead(),
  );
  await page.waitForFunction(
    () => (window as unknown as { tankCodeReadFinished?: boolean }).tankCodeReadFinished,
  );
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await expect(viewer.locator('.viewer-select-tank')).toHaveCount(4);
  await page.getByRole('button', { name: 'View tank from code', exact: true }).click();
  await code.getByRole('textbox', { name: 'Tank code', exact: true }).fill(oldCode);
  await code.getByRole('button', { name: 'Submit tank code', exact: true }).click();
  await expect(viewer.locator('.viewer-select-tank')).toHaveCount(1);
  await expect(viewer).toContainText('Page: 1 out of: 1');
  await page.getByRole('button', { name: `Save locally ${custom.name}`, exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!).tanks.length),
    )
    .toBe(1);
  await page.getByRole('button', { name: `Details for ${custom.name}`, exact: true }).click();
  // The detail screen shows the health the parts calculate (`playStats`), not the stored one:
  // this enemy (Silent Killer's build) stores 24 and calculates 25.
  expect(enemy.life).toBe(24);
  await expect(viewer).toContainText('Health: 25');
  await expect(
    page.getByRole('button', { name: 'Tank equipment details', exact: true }),
  ).toBeVisible();
  await viewer.screenshot();
  const statistics = viewer.locator('.viewer-statistics-window');
  await expect(statistics).toHaveAttribute('data-statistics-frame', '0');
  const closedHeight = (await statistics.boundingBox())!.height;
  await page.getByRole('button', { name: 'Tank equipment details', exact: true }).hover();
  await expect(statistics).toHaveAttribute('data-statistics-frame', '10');
  // DOM layout quantizes fractional sizes before the matrix is applied.
  expect(
    Math.abs((await statistics.boundingBox())!.height - closedHeight * (149.4 / 14.65)),
  ).toBeLessThan(0.5);
  await viewer.screenshot();
  const box = (await viewer.boundingBox())!;
  await page.mouse.move(box.x + 10, box.y + 10);
  await expect(statistics).toHaveAttribute('data-statistics-frame', '0');
  await page.getByRole('button', { name: 'Return to small view', exact: true }).click();
  const canvas = viewer.locator('.viewer-tank-art').first();
  await expect
    .poll(() =>
      canvas.evaluate((c: HTMLCanvasElement) =>
        c
          .getContext('2d')!
          .getImageData(0, 0, c.width, c.height)
          .data.some((value, index) => index % 4 === 3 && value > 0),
      ),
    )
    .toBe(true);
  const first = await canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  await expect.poll(() => canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL())).not.toBe(first);
  await page.getByRole('button', { name: `Load ${custom.name}`, exact: true }).click();
  const confirm = page.getByRole('dialog', { name: `Load ${custom.name}?`, exact: true });
  await expect(confirm).toBeVisible();
  await viewer.screenshot();
  await confirm.getByRole('button', { name: 'No', exact: true }).click();
  await expect(confirm).toHaveCount(0);
  await page.getByRole('button', { name: `Load ${custom.name}`, exact: true }).click();
  await confirm.getByRole('button', { name: 'Yes', exact: true }).click();
  await expect(viewer).toHaveCount(0);
  expect((await snapshot(page)).parts).toEqual(enemy.parts);
  await page.getByRole('button', { name: 'Load a Tank...', exact: true }).click();
  await expect(viewer).toHaveAttribute('data-viewer-ready', 'true');
  await page.getByRole('button', { name: 'Search for tanks online', exact: true }).click();
  const message = page.getByRole('dialog', { name: 'Tank viewer message', exact: true });
  await expect(message).toContainText('Community tank search is not connected.');
  await message.getByRole('button', { name: 'Dismiss message', exact: true }).click();
  await page.getByRole('button', { name: 'Return to Tank Creator', exact: true }).click();
  expect((await snapshot(page)).parts).toHaveLength(0);
  expect(errors).toEqual([]);
  expect(outbound).toEqual([]);
});
