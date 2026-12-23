import { expect, test, type Page } from '@playwright/test';
import { openMyTanks } from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';
import { withBothRoleMarks } from './helpers/tank-code';
import { fakeCards, fakeWorkshop } from './helpers/workshop-fake';

// The workshop's tank page (step 9, row G6): a live drawing between the editor's docks, the actions
// the role marks allow, the versions with their change notes, Report with four reasons. The API is
// a stand-in (`helpers/workshop-fake.ts`). Each test is its own group, so CI's slices can cut here.
test.describe.configure({ mode: 'parallel' });

const CARDS = fakeCards(40);
const playerOnly = CARDS.find((c) => c.usableByPlayer && !c.usableAsEnemy && c.version > 1)!;
const enemyOnly = CARDS.find((c) => !c.usableByPlayer && c.usableAsEnemy)!;
const deleted = CARDS.find((c) => c.publisher.id === null)!;

const path = (page: Page) => new URL(page.url()).pathname + new URL(page.url()).search;

async function openTank(page: Page, address: string) {
  await page.goto(address);
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible({ timeout: 60000 });
}
const action = (page: Page, id: string) => page.locator(`.wk-action[data-action="${id}"]`);

test('the page shows the tank drawn live, its uses, its numbers and its versions', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await fakeWorkshop(page, CARDS);
  await openTank(page, `/workshop/tank/${playerOnly.id}`);
  await expect(page.getByRole('heading', { name: playerOnly.name })).toBeVisible();
  await expect(page.locator('.wk-tank-head .editor-version')).toHaveText(
    `v${playerOnly.version} · latest`,
  );
  await expect(page.locator('.wk-drawing canvas.tank-preview')).toHaveAttribute(
    'data-picture',
    'ready',
  );
  await expect(page.getByTestId('tank-uses-total')).toHaveText(/^[\d.,]+k?$/);
  // The part count and both point costs are among the numbers (decision 105).
  const facts = page.getByTestId('tank-facts');
  for (const label of ['Parts', 'GP', 'BP', 'Tier', 'Health', 'Speed', 'Turn rate', 'Reward'])
    await expect(facts.getByText(label, { exact: true })).toBeVisible();
  // Every version is a row with its date and note; the latest is marked.
  await expect(page.locator('.wk-version')).toHaveCount(playerOnly.version);
  await expect(page.locator('.wk-version').first()).toContainText('Latest');
  await expect(page.locator('.wk-version').first()).toContainText('a better gun');
  await expect(page.locator('.wk-version').last()).toContainText('No change note');
  expect(errors).toEqual([]);
});

test('the actions follow the role marks: a player tank is tried, an enemy tank is fought', async ({
  page,
}) => {
  await fakeWorkshop(page, CARDS);
  await openTank(page, `/workshop/tank/${playerOnly.id}`);
  await expect(action(page, 'try')).toBeVisible();
  await expect(action(page, 'fight')).toHaveCount(0);
  await openTank(page, `/workshop/tank/${enemyOnly.id}`);
  await expect(action(page, 'fight')).toBeVisible();
  await expect(action(page, 'try')).toHaveCount(0);
  // Both always have these.
  for (const id of ['subscribe', 'copy', 'share']) await expect(action(page, id)).toBeVisible();
});

test('Subscribe becomes Subscribed, and pressing it again asks before it unsubscribes', async ({
  page,
}) => {
  await fakeWorkshop(page, CARDS);
  await openTank(page, `/workshop/tank/${playerOnly.id}`);
  await expect(action(page, 'subscribe')).toContainText('Subscribe');
  await action(page, 'subscribe').click();
  await expect(action(page, 'subscribe')).toContainText('Subscribed');
  await expect(page.getByTestId('workshop-said')).toContainText('in your library');
  await action(page, 'subscribe').click();
  const ask = page.getByRole('dialog', { name: 'Remove from your library?' });
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Keep it' }).click();
  await expect(action(page, 'subscribe')).toContainText('Subscribed');
  await action(page, 'subscribe').click();
  await ask.getByRole('button', { name: 'Unsubscribe' }).click();
  await expect(action(page, 'subscribe')).toContainText('Subscribe');
  await expect(action(page, 'subscribe')).not.toContainText('Subscribed');
});

test('Copy to library puts an own copy in the library, once for each press', async ({ page }) => {
  await fakeWorkshop(page, CARDS);
  await openTank(page, `/workshop/tank/${playerOnly.id}`);
  await action(page, 'copy').click();
  await expect(page.getByTestId('workshop-said')).toContainText('A copy is in your library');
  await page.getByRole('button', { name: 'Menu' }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  await expect(
    page.locator('.saved-tanks article').filter({ hasText: playerOnly.name }),
  ).toHaveCount(1);
});

test('Share gives a link to this tank', async ({ page }) => {
  await fakeWorkshop(page, CARDS);
  await openTank(page, `/workshop/tank/${playerOnly.id}`);
  await action(page, 'share').click();
  const dialog = page.getByRole('dialog', { name: 'Share this tank' });
  await expect(dialog.getByLabel('Tank link')).toHaveValue(
    new RegExp(`/workshop/tank/${playerOnly.id}$`),
  );
});

test('Report has four reasons and no text, and tells the player when a login is needed', async ({
  page,
}) => {
  const fake = await fakeWorkshop(page, CARDS);
  fake.reportStatus = 401;
  await openTank(page, `/workshop/tank/${playerOnly.id}`);
  await page.getByRole('button', { name: 'Report', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Report this tank' });
  await expect(dialog.getByRole('radio')).toHaveText([
    'Offensive name or note',
    'Offensive drawing',
    'Broken or unfair tank',
    'Spam or copy',
  ]);
  await expect(dialog.locator('textarea, input[type="text"]')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Send report' })).toBeDisabled();
  await dialog.getByRole('radio', { name: 'Offensive drawing' }).click();
  await dialog.getByRole('button', { name: 'Send report' }).click();
  await expect(dialog.getByTestId('report-outcome')).toHaveAttribute('data-outcome', 'login');
  expect(fake.reports).toEqual([{ tankId: playerOnly.id, reason: 'offensive_drawing' }]);
  // With a login the same press files it.
  fake.reportStatus = 201;
  await dialog.getByRole('button', { name: 'Send report' }).click();
  await expect(dialog.getByTestId('report-outcome')).toHaveAttribute('data-outcome', 'sent');
  await expect(dialog.getByRole('button', { name: 'Send report' })).toHaveCount(0);
});

test('a version has an address of its own, and says when it is not the latest', async ({
  page,
}) => {
  await fakeWorkshop(page, CARDS);
  await openTank(page, `/workshop/tank/${playerOnly.id}`);
  await page.locator('.wk-version[data-version="1"]').click();
  await expect.poll(() => path(page)).toBe(`/workshop/tank/${playerOnly.id}/version/1`);
  await expect(page.getByTestId('workshop-older')).toContainText('version 1');
  await expect(page.locator('.wk-tank-head .editor-version')).toHaveText('v1');
  await page.getByRole('button', { name: 'Go to the latest' }).click();
  await expect.poll(() => path(page)).toBe(`/workshop/tank/${playerOnly.id}`);
  // Back returns to the version page, as Back does anywhere.
  await page.goBack();
  await expect.poll(() => path(page)).toBe(`/workshop/tank/${playerOnly.id}/version/1`);
});

test('a removed tank says so and leads back to the workshop', async ({ page }) => {
  const fake = await fakeWorkshop(page, CARDS);
  fake.gone.add(playerOnly.id);
  await openTank(page, `/workshop/tank/${playerOnly.id}`);
  await expect(page.getByTestId('workshop-gone')).toContainText('This tank was removed');
  await page.getByRole('button', { name: 'Go to the Workshop' }).click();
  await expect.poll(() => path(page)).toBe('/workshop');
});

test('a tank of a deleted account says "deleted user" and links to no page', async ({ page }) => {
  await fakeWorkshop(page, CARDS);
  await openTank(page, `/workshop/tank/${deleted.id}`);
  await expect(page.locator('.wk-tank-by')).toContainText('deleted user');
  await expect(page.locator('.wk-tank-by button')).toHaveCount(0);
});

test('an unreachable workshop is said in words and the page can try again', async ({ page }) => {
  const fake = await fakeWorkshop(page, CARDS);
  fake.reachable(false);
  await openTank(page, `/workshop/tank/${playerOnly.id}`);
  await expect(page.getByTestId('workshop-failed')).toContainText("can't be reached");
  fake.reachable(true);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: playerOnly.name })).toBeVisible();
});

test('Try it opens the test arena on the tank, and Back returns to its page', async ({ page }) => {
  await fakeWorkshop(page, CARDS);
  await openTank(page, `/workshop/tank/${playerOnly.id}`);
  await action(page, 'try').click();
  await expect.poll(() => path(page)).toContain('/arena?tank=');
  await page.goBack();
  await expect.poll(() => path(page)).toBe(`/workshop/tank/${playerOnly.id}`);
  await expect(page.getByRole('heading', { name: playerOnly.name })).toBeVisible();
});

test('Try it and Fight it name the version the page shows, so the arena opens that one', async ({
  page,
}) => {
  await fakeWorkshop(page, CARDS);
  // An older version: the address says which.
  await openTank(page, `/workshop/tank/${playerOnly.id}/version/1`);
  await action(page, 'try').click();
  await expect.poll(() => path(page)).toContain(`/arena?tank=${playerOnly.id}&version=1`);
  // The latest version is named too, so that a held older one is not what opens.
  await page.goBack();
  await openTank(page, `/workshop/tank/${playerOnly.id}`);
  await action(page, 'try').click();
  await expect
    .poll(() => path(page))
    .toContain(`/arena?tank=${playerOnly.id}&version=${playerOnly.version}`);
});

test('Fight it on a tank marked for both roles stands it in the field as the opponent', async ({
  page,
}) => {
  const both = CARDS.find((c) => c.usableByPlayer && c.usableAsEnemy)!;
  // The workshop takes a tank's marks from its code (`server/src/tank-submission.ts`): this card's
  // code marks both roles, as its card says. (Decision 188: the arena refuses a link that names a
  // tank in the wrong role, by the marks of its code.)
  await fakeWorkshop(
    page,
    CARDS.map((card) => (card === both ? { ...card, code: withBothRoleMarks(card.code) } : card)),
  );
  await openTank(page, `/workshop/tank/${both.id}`);
  await action(page, 'fight').click();
  // "Fight it" names the tank as the opponent (`enemy=`, decision 3), not as the tank to drive.
  await expect.poll(() => path(page)).toBe(`/arena?enemy=${both.id}&enemy-version=${both.version}`);
  await expect(
    page.getByRole('region', { name: 'Test arena' }).getByRole('combobox'),
  ).toContainText(both.name);
});

test('on a phone held upright the page scrolls, nothing runs off the side, the actions are there', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fakeWorkshop(page, CARDS);
  await openTank(page, `/workshop/tank/${playerOnly.id}`);
  await expect(page.locator('.wk-drawing canvas.tank-preview')).toHaveAttribute(
    'data-picture',
    'ready',
  );
  const fit = await page.evaluate(() => {
    const tank = document.querySelector('.wk-tank')!;
    return {
      page: document.documentElement.scrollWidth <= window.innerWidth,
      tank: tank.scrollWidth <= tank.clientWidth,
      scrolls: tank.scrollHeight > tank.clientHeight,
    };
  });
  expect(fit).toEqual({ page: true, tank: true, scrolls: true });
  await action(page, 'share').scrollIntoViewIfNeeded();
  await expect(action(page, 'share')).toBeVisible();
});

// Remix lineage (decisions 71, 80, 81): the server's `remixOf` on the page and on the browse card.
const LINEAGE = CARDS.map((card) =>
  card.id === playerOnly.id
    ? {
        ...card,
        remixOf: { kind: 'workshop' as const, id: 'tank-002', version: 2, name: 'Origin Tank' },
      }
    : card.id === enemyOnly.id
      ? {
          ...card,
          remixOf: {
            kind: 'workshop' as const,
            id: 'tank-003',
            version: 1,
            name: 'Gone Tank',
            removed: true as const,
          },
        }
      : card,
);

test('a remix says "Remix of" with a link to the exact version of the original', async ({
  page,
}) => {
  await fakeWorkshop(page, LINEAGE, 40);
  await openTank(page, `/workshop/tank/${playerOnly.id}`);
  const line = page.getByTestId('tank-remix');
  await expect(line).toContainText('Remix of Origin Tank');
  await line.getByRole('button', { name: 'Origin Tank' }).click();
  await expect.poll(() => path(page)).toBe('/workshop/tank/tank-002/version/2');
  // The card in Browse says the same and leads to the same version.
  await openTank(page, '/workshop');
  const card = page.locator(`[data-testid="workshop-card"][data-tank-id="${playerOnly.id}"]`);
  await expect(card.getByTestId('card-remix')).toContainText('Remix of Origin Tank');
  await card.getByTestId('card-remix').getByRole('button', { name: 'Origin Tank' }).click();
  await expect.poll(() => path(page)).toBe('/workshop/tank/tank-002/version/2');
});

test('a remix of a removed original is plain text, on the page and on the card', async ({
  page,
}) => {
  await fakeWorkshop(page, LINEAGE, 40);
  await openTank(page, `/workshop/tank/${enemyOnly.id}`);
  const line = page.getByTestId('tank-remix');
  await expect(line).toContainText('Remix of Gone Tank');
  await expect(line.getByRole('button')).toHaveCount(0);
  await openTank(page, '/workshop');
  const card = page.locator(`[data-testid="workshop-card"][data-tank-id="${enemyOnly.id}"]`);
  await expect(card.getByTestId('card-remix')).toContainText('Remix of Gone Tank');
  await expect(card.getByTestId('card-remix').getByRole('button')).toHaveCount(0);
});
