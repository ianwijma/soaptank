import { expect, test, type Page } from '@playwright/test';
import { homeLayout, homeSeats } from '../src/game/render/menu-foam';
import { watchForPageErrors } from './helpers/journey/app';
import { waitForMainMenu } from './helpers/main-menu';
import { passStartScreen } from './helpers/start-screen';

// The buttons of home as foam (decision 293): keyboard, focus, the guards of the fade and the shared
// walls. How the foam looks is in `shipped/menu-foam.spec.ts`; the intro countdown and the frame
// count of the guard are in `main-menu.spec.ts`, on the fixture.
test.describe.configure({ mode: 'parallel' });
const WIDTH = 1280,
  HEIGHT = 800;
test.use({ viewport: { width: WIDTH, height: HEIGHT } });

async function openHome(page: Page) {
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page, { creatorGuide: 'keep' });
  await expect(button(page, 'Enemy sources')).toBeEnabled();
  await expect(page.locator('.foam-face:visible')).toHaveCount(7);
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings', exact: true });

test('the keyboard walks from Play to Settings, with a ring, and Enter opens it once', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openHome(page);
  await button(page, 'Play').focus();
  const walked: string[] = [];
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    walked.push(
      await page.evaluate(() => document.activeElement?.getAttribute('data-menu-control') ?? ''),
    );
  }
  expect(walked).toEqual([
    'partsPacks_btn',
    'enemyCreator_btn',
    'sources_btn',
    'arena_btn',
    'workshop_btn',
    'settings_btn',
  ]);
  await expect(button(page, 'Settings')).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Enter');
  await expect(settings(page)).toBeVisible();
  // The menu is out of reach under it, and the focus goes into the dialog.
  await expect(page.locator('.main-menu-controls')).toHaveAttribute('inert', '');
  await expect
    .poll(() => settings(page).evaluate((dialog) => dialog.contains(document.activeElement)))
    .toBe(true);
  await expect(page.locator('.foam-face:visible')).toHaveCount(0);
  await page.getByRole('button', { name: 'DONE' }).click();
  await expect(settings(page)).toHaveCount(0);
  await expect(page.locator('.foam-face:visible')).toHaveCount(7);
  expect(errors).toEqual([]);
});

test('every button is there the moment the menu is, before its bubble has grown', async ({
  page,
}) => {
  // How many buttons a player can reach in the very step that lets the menu in.
  await page.addInitScript(() => {
    new MutationObserver(() => {
      const menu = document.querySelector<HTMLElement>('.foam-menu[data-menu-parked="false"]');
      if (!menu || 'reachable' in window) return;
      queueMicrotask(() => {
        (window as any).reachable ??= [...menu.querySelectorAll('.foam-button')].filter(
          (node) => getComputedStyle(node).visibility === 'visible' && !node.closest('[inert]'),
        ).length;
      });
    }).observe(document, { subtree: true, childList: true, attributes: true });
  });
  await openHome(page);
  expect(await page.evaluate(() => (window as any).reachable)).toBe(7);
});

test('the name is there for a screen reader, bursts where it is pressed and comes back', async ({
  page,
}) => {
  await openHome(page);
  await expect(page.getByRole('heading', { name: 'soap tank', level: 1 })).toBeAttached();
  const canvas = page.locator('.foam-title canvas'),
    // The largest bubble of the "k" (`foam-title.ts`), in the picture's own box of 940 by 270.
    at = { x: (843 + 20) / 940, y: (128 + 20) / 270 };
  /** How opaque the picture is there: suds, or only what is left of the shade. */
  const cover = () =>
    canvas.evaluate((node: HTMLCanvasElement, at) => {
      const [x, y] = [Math.round(at.x * node.width), Math.round(at.y * node.height)];
      return node.getContext('2d')!.getImageData(x, y, 1, 1).data[3]!;
    }, at);
  await expect.poll(cover).toBe(255);
  const box = (await canvas.boundingBox())!;
  await page.mouse.click(box.x + at.x * box.width, box.y + at.y * box.height);
  // At once: it starts to come back only after 2 seconds.
  await expect.poll(cover, { intervals: [50], timeout: 1500 }).toBeLessThan(200);
  await expect.poll(cover, { timeout: 15000 }).toBe(255);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a second press while the menu fades does nothing', async ({ page }) => {
  await openHome(page);
  await page.evaluate(() => {
    const press = (id: string) =>
      document.querySelector<HTMLElement>(`[data-menu-control="${id}"]`)!.click();
    press('settings_btn');
    press('sources_btn');
    press('partsPacks_btn');
  });
  await expect(settings(page)).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  expect(new URL(page.url()).pathname).toBe('/');
});

test('at a shared wall the press is for the bubble on that side', async ({ page }) => {
  await openHome(page);
  const { x, y, scale } = homeLayout(WIDTH, HEIGHT),
    seat = (id: string) => homeSeats(false).find((one) => one.id === id)!,
    play = seat('play_btn'),
    tanks = seat('partsPacks_btn'),
    // The wall between Play and My tanks: as far from Play's middle as the two circles cut.
    apart = play.x - tanks.x,
    wall = (apart ** 2 + play.r ** 2 - tanks.r ** 2) / (2 * apart);
  // 8 pixels on Play's side the round button of My tanks still lies on top; Play it is.
  const at = { x: x - wall * scale + 8, y: y + tanks.y * scale };
  expect(Math.hypot(at.x - (x + tanks.x * scale), at.y - (y + tanks.y * scale))).toBeLessThan(
    tanks.r * scale,
  );
  await page.mouse.click(at.x, at.y);
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 30000 });
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toHaveCount(0);
});
