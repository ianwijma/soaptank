import { expect, test, type Page } from '@playwright/test';
import { fakeCards, fakeWorkshop } from './helpers/workshop-fake';

// "Remix of <name>" on the Workshop's cards and tank page (decisions 65, 73, 74): a link to the exact
// version of a Workshop original, plain text for a built-in or a removed original. The API is a
// stand-in (`helpers/workshop-fake.ts`), which sends `remixOf` for the cards that have it.
test.describe.configure({ mode: 'parallel' });

const CARDS = fakeCards(6).map((card, i) =>
  i === 0
    ? {
        ...card,
        remixOf: { kind: 'workshop', id: 'tank-004', version: 2, name: 'Old Duck' } as const,
      }
    : i === 1
      ? {
          ...card,
          remixOf: {
            kind: 'workshop',
            id: 'tank-005',
            version: 1,
            name: 'Gone Duck',
            removed: true,
          } as const,
        }
      : i === 2
        ? { ...card, remixOf: { kind: 'builtin', id: 'A10000063' } as const }
        : card,
);
const [linked, removed, builtin, plain] = CARDS;

async function openWorkshop(page: Page, address: string) {
  await page.goto(address);
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible({ timeout: 60000 });
}
const cardOf = (page: Page, id: string) => page.locator(`[data-tank-id="${id}"]`);

test('a card links to the exact version of a Workshop original; removed and built-in are plain text', async ({
  page,
}) => {
  await fakeWorkshop(page, CARDS);
  await openWorkshop(page, '/workshop');
  await expect(cardOf(page, linked.id)).toBeVisible();
  const line = cardOf(page, linked.id).getByTestId('card-remix');
  await expect(line).toHaveText('Remix of Old Duck');
  await expect(line.getByRole('button', { name: 'Old Duck' })).toBeVisible();
  const gone = cardOf(page, removed.id).getByTestId('card-remix');
  await expect(gone).toHaveText('Remix of Gone Duck');
  await expect(gone.getByRole('button')).toHaveCount(0);
  const base = cardOf(page, builtin.id).getByTestId('card-remix');
  await expect(base).toHaveText(/^Remix of \S/);
  await expect(base.getByRole('button')).toHaveCount(0);
  await expect(cardOf(page, plain.id).getByTestId('card-remix')).toHaveCount(0);
  // The link opens that version of the original.
  await line.getByRole('button', { name: 'Old Duck' }).click();
  await expect(page).toHaveURL(/\/workshop\/tank\/tank-004\/version\/2$/);
});

test('the tank page shows the same line, a link unless the original is removed', async ({
  page,
}) => {
  await fakeWorkshop(page, CARDS);
  await openWorkshop(page, `/workshop/tank/${linked.id}`);
  const line = page.getByTestId('tank-remix');
  await expect(line).toHaveText('Remix of Old Duck');
  await line.getByRole('button', { name: 'Old Duck' }).click();
  await expect(page).toHaveURL(/\/workshop\/tank\/tank-004\/version\/2$/);
  await openWorkshop(page, `/workshop/tank/${removed.id}`);
  await expect(page.getByTestId('tank-remix')).toHaveText('Remix of Gone Duck');
  await expect(page.getByTestId('tank-remix').getByRole('button')).toHaveCount(0);
  await openWorkshop(page, `/workshop/tank/${plain.id}`);
  await expect(page.getByTestId('tank-remix')).toHaveCount(0);
});
