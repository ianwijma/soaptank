import { expect, test, type Page } from '@playwright/test';
import { passStartScreen } from './helpers/start-screen';
import { builtInTanks } from './helpers/built-in-tanks';
import { watchForPageErrors } from './helpers/journey/app';
import { openMyTanks } from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';
import { encodeFixtureBothRoles } from './helpers/tank-code';

// Decision 183 (maintainer, 2026-12-09): a tank with both role boxes ticked is a player tank and an
// enemy tank. Its card in My tanks says both roles, the way a subscribed both-role card does; a tank
// marked for one role says that one.
const API_HOST = /^https:\/\/api-soaptank\.wijma\.cloud\//;
const PLAYER = builtInTanks.avatar_defaults[1];
const ENEMY = builtInTanks.enemy_tanks[0];
const tanks = [
  {
    ...builtInTanks.avatar_defaults[2],
    id: 'L10000001',
    name: 'Both Ways',
    author: 'Me',
    // A design holds one role (`avatar`); the marks for both live in its code.
    sourceCode: encodeFixtureBothRoles(builtInTanks.avatar_defaults[2]),
  },
  { ...PLAYER, id: 'L10000002', name: 'Player Only', author: 'Me' },
  { ...ENEMY, id: 'L10000003', name: 'Enemy Only', author: 'Me' },
];
const subscription = {
  id: 'duck',
  version: 6,
  code: encodeFixtureBothRoles(builtInTanks.avatar_defaults[3]),
  name: 'Rubber Duck',
  handle: 'bubblesmith',
  latestVersion: 6,
  seenVersion: 6,
  uses: 12100,
};

async function openLibrary(page: Page) {
  await page.route(API_HOST, (route) => route.abort('connectionrefused'));
  await page.addInitScript(
    (record) => {
      if (!localStorage.getItem('soaptank.profile.v1'))
        localStorage.setItem('soaptank.profile.v1', JSON.stringify(record));
    },
    {
      version: 10,
      creatorHelpSeen: true,
      tanks,
      achievements: [],
      progression: [],
      nextTankId: 10000100,
      settings: {},
      subscriptions: [subscription],
    },
  );
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
  await openMyTanks(page);
  await expect(page.getByTestId('workshop-card')).toHaveCount(4);
}
const card = (page: Page, name: string) =>
  page.getByTestId('workshop-card').filter({ hasText: name });
const roles = (page: Page, name: string) => card(page, name).locator('.wk-card-roles .wk-pill');

test('a card says each role the tank is marked for: both, the player, the enemy', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openLibrary(page);
  await expect(roles(page, 'Both Ways')).toHaveText(['Player', 'Enemy']);
  await expect(roles(page, 'Player Only')).toHaveText(['Player']);
  await expect(roles(page, 'Enemy Only')).toHaveText(['Enemy']);
  // A subscribed card for both roles reads the same as the player's own.
  await expect(roles(page, 'Rubber Duck')).toHaveText(['Player', 'Enemy']);
  expect(errors).toEqual([]);
});
