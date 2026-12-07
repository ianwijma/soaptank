import { expect, test, type Page } from '@playwright/test';
import { builtInTanks } from './helpers/built-in-tanks';
import type { TankDesign, TankPart } from '../src/game/core/types';
import { openMyTanks } from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';

// Untracked helper for the E23b images: not committed.
const OUT = process.env.E23_OUT ?? '/tmp',
  SIDE = process.env.E23_SIDE ?? 'after';
const starter: TankDesign = builtInTanks.avatar_defaults[0];
const part = (key: string, over: Partial<TankPart>): TankPart => ({
  key,
  type: 1001,
  twin: '',
  x: 0,
  y: 0,
  rotation: 0,
  scale: 1,
  radius: 7,
  ...over,
});
const tank: TankDesign = {
  ...starter,
  id: 'vis23b',
  name: 'Visual Tank',
  avatar: false,
  sourceCode: undefined,
  parts: [
    part('pair', { x: 50, y: 30, twin: 'pair-twin' }),
    part('pair-twin', { x: 50, y: -30, twin: 'pair' }),
    part('solo', { type: 4001, x: -60, y: 10 }),
  ],
};

async function openTank(page: Page) {
  await page.goto('/editor');
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  await page.getByLabel('Import tank design').setInputFiles({
    name: 'v.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(tank)),
  });
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.locator('.editor-canvas')).toHaveAttribute('data-parts', '3');
  await page.waitForTimeout(1500);
}

async function menuShot(page: Page, name: string, phone: boolean) {
  await openTank(page);
  const more = page.getByRole('button', { name: 'More' });
  if (await more.count()) await more.click();
  const box = await page.locator('.editor-top').boundingBox();
  const height = phone ? 330 : 330;
  await page.screenshot({
    path: `${OUT}/${name}`,
    clip: { x: 0, y: 0, width: page.viewportSize()!.width, height: Math.round(box!.y + height) },
  });
}

test('E23b desktop', async ({ page }) => {
  await menuShot(page, `e23b-${SIDE}-desktop.png`, false);
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('E23b phone', async ({ page }) => {
    await menuShot(page, `e23b-${SIDE}-phone.png`, true);
  });
});
