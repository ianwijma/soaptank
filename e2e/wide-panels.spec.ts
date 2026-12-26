import { builtInTanks } from './helpers/built-in-tanks';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import { PROFILE_VERSION } from '../src/game/core/profile-version';
import type { TankDesign } from '../src/game/core/types';
import { stageResolution } from '../src/game/render/sharpness';
import { watchForPageErrors } from './helpers/journey/app';
import { useRealRenderer } from './helpers/photoreal';
import { expectTankInfoSettled } from './helpers/tank-info';
import {
  beginRun,
  boxOf,
  centre,
  DEVICES,
  drawSizeOf,
  expectNear,
  gameScaleOf,
  layoutOf,
  paintedHud,
  panelScaleOf,
  waitForHud,
  withWorld,
  type Device,
} from './helpers/wide-window';

// Each test is its own group, so CI's slices (cut by group) can cut inside this file.
test.describe.configure({ mode: 'parallel' });
// Where the renderer puts the canvas HUD and how big its canvas is; no pixel is read.
test.beforeEach(({ page }) => useRealRenderer(page, { unpainted: true }));

// The panels over a run (docs/v2-plan.md, section 6, workstream A): the stage is at exactly the
// draw size while a game is the screen, and the pause panel, the upgrade menu, the win panel and
// the secondary-weapon help are 550x450 layouts: they show at min(draw size, fit), centred on the
// view, under a dim that covers the whole window. The upgrade screen is the exception (H6): it
// fills the window, with its content in a centred column.
const BOX = { width: 550, height: 450 };
const starter: TankDesign = builtInTanks.avatar_defaults[0];

const sizeOf = (page: Page) => page.viewportSize()!;

/** A panel is inside the window, centred on it, at min(draw size, fit), and the dim covers it all. */
async function expectPanelFits(
  page: Page,
  panel: Locator,
  device: Pick<Device, 'width' | 'height' | 'phone'>,
  dim: string,
  label: string,
) {
  const { width, height } = sizeOf(page),
    scale = panelScaleOf({ ...device, name: '', width, height } as Device),
    box = (await panel.boundingBox())!;
  expect(box, label).not.toBeNull();
  expect(box.x, `${label} left`).toBeGreaterThanOrEqual(-0.5);
  expect(box.y, `${label} top`).toBeGreaterThanOrEqual(-0.5);
  expect(box.x + box.width, `${label} right`).toBeLessThanOrEqual(width + 0.5);
  expect(box.y + box.height, `${label} bottom`).toBeLessThanOrEqual(height + 0.5);
  expect(Math.abs(box.x + box.width / 2 - width / 2), `${label} centred across`).toBeLessThan(1.5);
  expect(Math.abs(box.y + box.height / 2 - height / 2), `${label} centred down`).toBeLessThan(1.5);
  expect(
    Math.abs(box.width - BOX.width * scale),
    `${label} width at min(draw size, fit)`,
  ).toBeLessThan(1.5);
  expect(Math.abs(box.height - BOX.height * scale), `${label} height`).toBeLessThan(1.5);
  const covers = (await page.locator(dim).first().boundingBox())!;
  expect(covers, `${label} dim`).not.toBeNull();
  expect(covers.x, `${label} dim left`).toBeLessThanOrEqual(1);
  expect(covers.y, `${label} dim top`).toBeLessThanOrEqual(1);
  expect(covers.x + covers.width, `${label} dim right`).toBeGreaterThanOrEqual(width - 1);
  expect(covers.y + covers.height, `${label} dim bottom`).toBeGreaterThanOrEqual(height - 1);
  // The game picture behind stays at the draw size, whatever the panel's scale.
  const stage = await page
    .locator('.stage-space')
    .evaluate((node) => new DOMMatrixReadOnly(getComputedStyle(node).transform).a);
  expect(stage, `${label}: the stage stays at the draw size`).toBeCloseTo(
    gameScaleOf({ ...device, name: '', width, height } as Device),
    5,
  );
}

/**
 * The pause screen: its box for the tank information is such a panel; its foam (decision 308) lies in
 * the middle of the window, every button of it whole.
 */
async function expectPauseFits(page: Page, paused: Locator, device: Device, label: string) {
  const { width, height } = sizeOf(page);
  await expectPanelFits(page, paused.locator('.pause-info'), device, '.dim-layer', label);
  const buttons = paused.locator('.foam-button');
  await expect(buttons.first(), label).toBeVisible();
  for (const button of await buttons.all()) {
    const box = (await button.boundingBox())!,
      name = `${label}: ${await button.textContent()}`;
    expect(box.x, name).toBeGreaterThanOrEqual(-0.5);
    expect(box.y, name).toBeGreaterThanOrEqual(-0.5);
    expect(box.x + box.width, name).toBeLessThanOrEqual(width + 0.5);
    expect(box.y + box.height, name).toBeLessThanOrEqual(height + 0.5);
  }
  const resume = (await paused.getByRole('button', { name: 'Resume' }).boundingBox())!;
  expect(Math.abs(resume.x + resume.width / 2 - width / 2), `${label} centred`).toBeLessThan(1.5);
}

/**
 * The upgrade screen is not a 550x450 layout: it fills the window (under the same dim), and its
 * content is a centred column that stays inside it.
 */
async function expectScreenFillsWindow(page: Page, screen: Locator, dim: string, label: string) {
  const { width, height } = sizeOf(page),
    box = (await screen.boundingBox())!,
    content = (await screen.locator('.upgrade-foreground').boundingBox())!,
    covers = (await page.locator(dim).first().boundingBox())!;
  expect(box, label).not.toBeNull();
  expect(Math.abs(box.x), `${label} left`).toBeLessThan(1.5);
  expect(Math.abs(box.y), `${label} top`).toBeLessThan(1.5);
  expect(Math.abs(box.width - width), `${label} width`).toBeLessThan(1.5);
  expect(Math.abs(box.height - height), `${label} height`).toBeLessThan(1.5);
  expect(content.x, `${label} content left`).toBeGreaterThanOrEqual(-0.5);
  expect(content.x + content.width, `${label} content right`).toBeLessThanOrEqual(width + 0.5);
  expect(content.y + content.height, `${label} content bottom`).toBeLessThanOrEqual(height + 0.5);
  expect(
    Math.abs(content.x + content.width / 2 - width / 2),
    `${label} content centred across`,
  ).toBeLessThan(1.5);
  expect(covers, `${label} dim`).not.toBeNull();
  expect(covers.x + covers.width, `${label} dim right`).toBeGreaterThanOrEqual(width - 1);
  expect(covers.y + covers.height, `${label} dim bottom`).toBeGreaterThanOrEqual(height - 1);
}

for (const device of DEVICES) {
  const { width, height } = device;
  test.describe(device.name, () => {
    test.use({
      viewport: { width, height },
      isMobile: device.phone,
      hasTouch: device.phone,
      deviceScaleFactor: device.phone ? 2 : 1,
    });

    test('the pause, upgrade, win and help panels fit the window, centred, and their buttons work', async ({
      page,
    }) => {
      test.setTimeout(180000);
      const errors = watchForPageErrors(page);
      await beginRun(page);
      await waitForHud(page);

      // Pause: from the drawn pause button, as a player does.
      const pauseButton = await boxOf(page, '.pause-hit');
      await page.mouse.click(...centre(pauseButton));
      const paused = page.getByRole('dialog', { name: 'Paused', exact: true });
      await expect(paused).toBeVisible();
      await expectPauseFits(page, paused, device, 'pause panel');
      // The tank information is part of the panel: its pieces come to rest at their authored
      // places inside the scaled panel, with nothing cut off, and BACK returns to the pause.
      await paused.getByRole('button', { name: 'My tank', exact: true }).click();
      const info = page.getByRole('dialog', { name: 'Tank information', exact: true });
      await expect(info).toBeVisible();
      await expectTankInfoSettled(page, info, 'tank information', sizeOf(page));
      await info.getByRole('button', { name: 'BACK', exact: true }).click();
      await expect(info).toHaveCount(0);
      await expect(paused).toBeVisible();
      await expectPauseFits(page, paused, device, 'pause panel after the info');
      // A click on a button lands: Resume resumes.
      await paused.getByRole('button', { name: 'Resume', exact: true }).click();
      await expect(paused).toHaveCount(0);
      expect(await withWorld(page, (world) => world.mode)).toBe('playing');

      // The upgrade menu: a full growth bar at the next step of the rules.
      await withWorld(page, (world) => {
        world.growth = world.growthLength;
      });
      const upgrade = page.getByRole('dialog', { name: 'Upgrade your tank', exact: true });
      await expect(upgrade).toBeVisible({ timeout: 30000 });
      await expectScreenFillsWindow(page, upgrade, '.dim-layer.upgrade-dim', 'upgrade screen');
      const choice = upgrade.getByRole('button', { name: /^Choose / }).first();
      await choice.click();
      await expect(upgrade).toHaveCount(0);

      // The secondary-weapon help, over the run: a view-sized layer scaled about its centre.
      await withWorld(page, (world) => {
        world.flow.openSecondaryHelp();
        world.revision++;
      });
      const help = page.getByRole('dialog', { name: 'Secondary weapon help', exact: true });
      await expect(help).toBeVisible();
      const copy = await boxOf(page, '.secondary-help-copy'),
        scale = panelScaleOf(device);
      expect(copy.x).toBeGreaterThanOrEqual(-0.5);
      expect(copy.x + copy.width).toBeLessThanOrEqual(width + 0.5);
      expect(copy.y).toBeGreaterThanOrEqual(-0.5);
      expect(copy.y + copy.height).toBeLessThanOrEqual(height + 0.5);
      // The text box is 20 layout pixels above the 550x450 layout's centre.
      expect(Math.abs(copy.x + copy.width / 2 - width / 2)).toBeLessThan(1.5);
      expect(Math.abs(copy.y + copy.height / 2 - (height / 2 - 20 * scale))).toBeLessThan(1.5);
      expect(Math.abs(copy.width - 253.95 * scale)).toBeLessThan(1.5);
      await page.getByRole('button', { name: 'Close secondary weapon help' }).click();
      await expect(help).toHaveCount(0);

      // The win panel.
      await withWorld(page, (world) => {
        world.flow.openWin();
        world.onWinScreenOpen();
        world.revision++;
      });
      const won = page.getByRole('dialog', {
        name: "You've Proven Yourself The Greatest!",
        exact: true,
      });
      await expect(won).toBeVisible();
      await expectPanelFits(page, won, device, '.dim-layer', 'win panel');
      const keepPlaying = won.getByRole('button', { name: 'Continue Your Game', exact: true });
      await expect(keepPlaying).toBeEnabled({ timeout: 30000 });
      await keepPlaying.click();
      await expect(won).toHaveCount(0);
      expect(errors).toEqual([]);
    });
  });
}

// A chosen draw size (the profile's setting, as the settings screen saves it) changes how much of
// the field is visible: the window's width over the draw size, and the canvas follows.
test.describe('1920x1080: the chosen draw size', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });
  for (const drawSize of [0.5, 1, 1.5, 3]) {
    test(`draw size ${drawSize} shows ${1920 / drawSize}x${1080 / drawSize} game pixels`, async ({
      page,
    }) => {
      test.setTimeout(120000);
      const errors = watchForPageErrors(page);
      await page.addInitScript(
        (profile) => {
          if (!localStorage.getItem('soaptank.profile.v1'))
            localStorage.setItem('soaptank.profile.v1', JSON.stringify(profile));
        },
        {
          version: PROFILE_VERSION,
          creatorHelpSeen: true,
          tankViewerHelpSeen: true,
          secondaryHelpSeen: true,
          tanks: [],
          achievements: [],
          nextTankId: 10000001,
          settings: { ...DEFAULT_SETTINGS, drawSize },
          progression: [starter],
        },
      );
      await beginRun(page);
      const area = await withWorld(page, (world) => world.viewArea);
      expect(Math.abs(area.width - 1920 / drawSize)).toBeLessThan(0.01);
      expect(Math.abs(area.height - 1080 / drawSize)).toBeLessThan(0.01);
      expect(
        await page
          .locator('.stage-space')
          .evaluate((node) => new DOMMatrixReadOnly(getComputedStyle(node).transform).a),
      ).toBeCloseTo(drawSize, 5);
      const canvas = page.locator('.game-canvas canvas');
      const resolution = stageResolution({
        cssScale: drawSize,
        devicePixelRatio: 1,
        stageWidth: area.width,
        stageHeight: area.height,
        efficient: false,
      });
      await expect
        .poll(() => canvas.evaluate((node) => (node as HTMLCanvasElement).width), {
          timeout: 30000,
        })
        .toBe(Math.round(area.width * resolution));
      const shown = (await canvas.boundingBox())!;
      [shown.x, shown.y, shown.width - 1920, shown.height - 1080].forEach((n) =>
        expect(Math.abs(n)).toBeLessThan(0.05),
      );
      expect(errors).toEqual([]);
    });
  }
});

// A window that changes shape during a run, or while it is paused: the picture is built again for
// the new view (the held picture too), the HUD lays out again, and nothing is stretched.
test.describe('the window changes during a run', () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  async function expectFits(page: Page, device: Device, label: string) {
    const { width, height } = device,
      scale = gameScaleOf(device),
      canvas = page.locator('.game-canvas canvas');
    // The canvas is the window, and nothing is stretched: the backing store takes the window's
    // shape (a frame after the layout, so it is polled).
    await expect
      .poll(
        async () =>
          canvas.evaluate(
            (node, shape) => {
              const el = node as HTMLCanvasElement,
                rect = el.getBoundingClientRect();
              return [
                Math.round(rect.width),
                Math.round(rect.height),
                Math.abs(el.width / el.height - shape.width / shape.height) < 0.02,
              ];
            },
            { width, height },
          ),
        { timeout: 30000, message: `${label}: the canvas takes the new window` },
      )
      .toEqual([width, height, true]);
    // The world is told the new visible area (the view service learns of a resize a frame later).
    await expect
      .poll(
        async () => {
          const area = await withWorld(page, (world) => world.viewArea);
          return Math.abs(area.width - width / scale) + Math.abs(area.height - height / scale);
        },
        { timeout: 30000, message: `${label}: visible area` },
      )
      .toBeLessThan(0.02);
    // The HUD has laid out again for the new view.
    const expected = layoutOf(device).rects;
    await expect
      .poll(
        async () => {
          const hud = await paintedHud(page);
          return hud.bars ? Math.round(hud.bars.y * 10) : -1;
        },
        { timeout: 30000, message: `${label}: the bars have moved to the new bottom` },
      )
      .toBe(Math.round(expected.bars.y * 10));
    const hud = await paintedHud(page);
    expectNear(hud.bars, expected.bars, `${label}: bars`);
    expect(Math.abs(hud.weapons!.x - expected.weapons.x), `${label}: weapons`).toBeLessThan(1.5);
    const pause = await boxOf(page, '.pause-hit');
    expect(Math.abs(pause.x - expected.pause.x * scale), `${label}: pause button`).toBeLessThan(
      1.1,
    );
  }

  test('a resize during a run and during a pause', async ({ page }) => {
    test.setTimeout(180000);
    const errors = watchForPageErrors(page);
    const shape = (width: number, height: number): Device => ({
      name: `${width}x${height}`,
      width,
      height,
      phone: false,
    });
    await beginRun(page);
    await waitForHud(page);
    await expectFits(page, shape(1366, 768), 'start');
    // During a run.
    await page.setViewportSize({ width: 1920, height: 1080 });
    await expectFits(page, shape(1920, 1080), 'run, 1920x1080');
    await page.setViewportSize({ width: 1000, height: 700 });
    await expectFits(page, shape(1000, 700), 'run, 1000x700');
    // During a pause: the held picture is built again for the new view, the panel fits again.
    await page.mouse.click(...centre(await boxOf(page, '.pause-hit')));
    const paused = page.getByRole('dialog', { name: 'Paused', exact: true });
    await expect(paused).toBeVisible();
    for (const [w, h] of [
      [1280, 720],
      [900, 500],
      [2000, 900],
    ]) {
      await page.setViewportSize({ width: w, height: h });
      await expectFits(page, shape(w, h), `pause, ${w}x${h}`);
      await expectPauseFits(page, paused, shape(w, h), `pause panel at ${w}x${h}`);
    }
    await paused.getByRole('button', { name: 'Resume', exact: true }).click();
    await expect(paused).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('a phone turned on its side during a run and during a pause', async ({ browser }) => {
    test.setTimeout(180000);
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      screen: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
      baseURL: 'http://localhost:3101',
    });
    const page = await context.newPage();
    await useRealRenderer(page, { unpainted: true });
    const errors = watchForPageErrors(page);
    const phone = (width: number, height: number): Device => ({
      name: `phone ${width}x${height}`,
      width,
      height,
      phone: true,
    });
    await beginRun(page);
    await waitForHud(page);
    await expectFits(page, phone(390, 844), 'upright');
    await page.setViewportSize({ width: 844, height: 390 });
    await expectFits(page, phone(844, 390), 'on its side');
    expect(layoutOf(phone(844, 390)).slide).toBe('top');
    await page.mouse.click(...centre(await boxOf(page, '.pause-hit')));
    const paused = page.getByRole('dialog', { name: 'Paused', exact: true });
    await expect(paused).toBeVisible();
    await expectPauseFits(page, paused, phone(844, 390), 'pause panel on its side');
    await page.setViewportSize({ width: 390, height: 844 });
    await expectFits(page, phone(390, 844), 'upright again, paused');
    await expectPauseFits(page, paused, phone(390, 844), 'pause panel upright');
    expect(drawSizeOf(phone(390, 844))).toBe(1);
    expect(errors).toEqual([]);
    await context.close();
  });
});

// The editor opens over a run from the upgrade menu. It is a window-filling screen: the stage keeps
// one scale while it is open, and the run behind it is drawn for that scale.
test.describe('1366x768: the editor opened over a run', () => {
  test.use({ viewport: { width: 1366, height: 768 } });
  test('fills the window, with the run kept behind it', async ({ page }) => {
    test.setTimeout(180000);
    const errors = watchForPageErrors(page);
    const device: Device = { name: '1366x768', width: 1366, height: 768, phone: false };
    await beginRun(page);
    await withWorld(page, (world) => {
      world.growth = world.growthLength;
    });
    const upgrade = page.getByRole('dialog', { name: 'Upgrade your tank', exact: true });
    await expect(upgrade).toBeVisible({ timeout: 30000 });
    // The upgrade screen fills the window, and so does the editor over it (E21: the new editor is a
    // window-filling screen, not a 550x450 layout).
    await expectScreenFillsWindow(page, upgrade, '.dim-layer.upgrade-dim', 'upgrade screen');
    await upgrade
      .getByRole('button', { name: /^Edit / })
      .first()
      .click();
    const creator = page.locator('.editor-screen');
    await expect(creator).toBeVisible({ timeout: 30000 });
    const editor = (await creator.boundingBox())!;
    expect(Math.abs(editor.x)).toBeLessThan(1);
    expect(Math.abs(editor.y)).toBeLessThan(1);
    expect(Math.abs(editor.width - 1366)).toBeLessThan(1);
    expect(Math.abs(editor.height - 768)).toBeLessThan(1);
    // The run behind it is drawn for the stage scale the stage has (no frame at another one): its
    // visible area is the window over that scale, and the canvas still covers the window.
    const scale = await page
      .locator('.stage-space')
      .evaluate((node) => new DOMMatrixReadOnly(getComputedStyle(node).transform).a);
    // Over the editor the stage is at the fit (a window of 1366x768 fits 1.7067 of the draw size 2).
    expect(scale).toBeLessThan(2);
    expect(await page.locator('.site-shell').getAttribute('data-stage-scale')).toBe('fit');
    const area = await withWorld(page, (world) => world.viewArea);
    expect(Math.abs(area.width - 1366 / scale)).toBeLessThan(0.01);
    const canvas = (await page.locator('.game-canvas canvas').boundingBox())!;
    // (At a fit scale such as 1.7067 the window in stage pixels is not whole: a hair of rounding.)
    [canvas.x, canvas.y, canvas.width - 1366, canvas.height - 768].forEach((n) =>
      expect(Math.abs(n)).toBeLessThan(0.05),
    );
    // A click at the drawn place of its Back button lands.
    const leave = page.getByLabel('Editor tools').getByRole('button', {
      name: 'Upgrade',
      exact: true,
    });
    await expect(leave).toBeVisible();
    const exit = (await leave.boundingBox())!;
    expect(exit.x + exit.width).toBeLessThanOrEqual(1366.5);
    await page.mouse.click(exit.x + exit.width / 2, exit.y + exit.height / 2);
    // Back in the run the stage is at the draw size again, and the upgrade screen fills the window.
    await expect
      .poll(() =>
        page
          .locator('.stage-space')
          .evaluate((node) => new DOMMatrixReadOnly(getComputedStyle(node).transform).a),
      )
      .toBeCloseTo(2, 5);
    await expect(
      page.getByRole('dialog', { name: 'Upgrade your tank', exact: true }),
    ).toBeVisible();
    await expectScreenFillsWindow(page, upgrade, '.dim-layer.upgrade-dim', 'upgrade screen again');
    expect(device.width).toBe(1366);
    expect(errors).toEqual([]);
  });
});
