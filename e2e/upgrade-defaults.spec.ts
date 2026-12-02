import { readFileSync } from 'node:fs';
import { expect, test } from './helpers/frame-paced-test';
import { waitForMainMenu } from './helpers/main-menu';
import { visitAdjacentFieldAndReturn } from './helpers/field-travel';
import { saveCreator } from './helpers/creator';
import type { TankDesign } from '../src/game/core/types';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';

const avatars: TankDesign[] = JSON.parse(
  readFileSync('src/game/data/tanks.json', 'utf8'),
).avatar_defaults;

test(`exact upgrade defaults use newest saved avatars independently of enemy sources`, async ({
  page,
}) => {
  test.setTimeout(120000);
  const starter = avatars[0];
  const guard = {
    ...starter,
    id: 'fixture-guard',
    parts: [...starter.parts, { ...starter.parts[1], key: 'forcefield', type: 5005, x: 0, y: 0 }],
  };
  const first = {
    ...avatars.find((tank) => tank.name === 'Assassin')!,
    sourceCode: undefined,
    id: 'L10000001',
    name: 'Earlier saved avatar',
  };
  const newest = { ...first, id: 'L10000002', name: 'Latest saved avatar' };
  // Explicit restored-history setup, not evidence of earning six ordinary upgrades.
  await page.addInitScript(
    (profile) => localStorage.setItem('soaptank.profile.v1', JSON.stringify(profile)),
    {
      version: 1,
      creatorHelpSeen: true,
      tankViewerHelpSeen: true,
      secondaryHelpSeen: true,
      settings: DEFAULT_SETTINGS,
      achievements: [],
      nextTankId: 10000003,
      tanks: [first, newest],
      progression: [starter, ...Array(6).fill(guard)],
    },
  );
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Actual size', exact: true }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: /My enemy tanks/ })).toBeDisabled();
  await page.getByRole('checkbox', { name: 'Use saved avatars from previous game' }).check();
  await page
    .getByRole('dialog', { name: 'Choose your tanks' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  await page.locator('.game-canvas').focus();
  await visitAdjacentFieldAndReturn(page);
  const edit = page.getByRole('button', { name: 'Edit your tank', exact: true });
  await expect(edit).toBeEnabled();
  // An edit keeps growth and the health number; the maximum becomes the new build's (capped).
  const readHealth = async () => {
    const text = (await page.getByLabel('Tank health').textContent()) ?? '';
    const match = /: (\d+) of (\d+) health\. Growth (\d+) of/.exec(text);
    if (!match) throw new Error(`unreadable health label: ${text}`);
    return { life: Number(match[1]), max: Number(match[2]), growth: Number(match[3]) };
  };
  const expectKept = async (before: Awaited<ReturnType<typeof readHealth>>) => {
    await expect
      .poll(async () => {
        const after = await readHealth();
        return [after.life, after.growth];
      })
      .toEqual([Math.min(before.life, (await readHealth()).max), before.growth]);
  };
  const start = await readHealth();
  await edit.click();
  await page
    .getByRole('dialog', { name: 'Edit your tank?', exact: true })
    .getByRole('button', { name: 'YES', exact: true })
    .click();
  const menu = page.getByRole('dialog', { name: 'Upgrade your tank', exact: true });
  await expect(menu.locator('.upgrade-pick')).toHaveCount(2);
  await expect(menu.locator('canvas[data-upgrade-ready="true"]')).toHaveCount(2);
  expect(
    await menu
      .locator('.upgrade-pick')
      .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label'))),
  ).toEqual(['Choose Latest saved avatar', 'Choose The Harbinger']);
  await expect(
    menu.getByRole('button', { name: 'Choose Earlier saved avatar', exact: true }),
  ).toHaveCount(0);
  await menu.screenshot();
  await menu
    .getByRole('button', { name: 'Choose Latest saved avatar', exact: true })
    .click({ position: { x: 88, y: 190 } });
  await expect(page.getByLabel('Tank health')).toContainText('Latest saved avatar:');
  await expectKept(start);
  const second = await readHealth();
  await edit.click();
  await page
    .getByRole('dialog', { name: 'Edit your tank?', exact: true })
    .getByRole('button', { name: 'YES', exact: true })
    .click();
  await menu.getByRole('button', { name: 'Edit Latest saved avatar', exact: true }).click();
  await saveCreator(page, { name: 'Saved during this run' });
  await expect(page.getByLabel('Tank health')).toContainText('Saved during this run');
  await expectKept(second);
  const third = await readHealth();
  await edit.click();
  await page
    .getByRole('dialog', { name: 'Edit your tank?', exact: true })
    .getByRole('button', { name: 'YES', exact: true })
    .click();
  await expect(menu.locator('.upgrade-pick').first()).toHaveAttribute(
    'aria-label',
    'Choose Saved during this run',
  );
  await menu.getByRole('button', { name: 'Choose Saved during this run', exact: true }).click();
  await expect(page.getByLabel('Tank health')).toContainText('Saved during this run:');
  await expectKept(third);
  expect(errors).toEqual([]);
});
