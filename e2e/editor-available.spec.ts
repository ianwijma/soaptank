import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { builtInTanks } from './helpers/built-in-tanks';
import type { TankDesign } from '../src/game/core/types';
import { watchForPageErrors } from './helpers/journey/app';
import { openMyTanks, readEditorParts } from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';

const parts: { id: number; name: string; gp: number; bp: number }[] = JSON.parse(
  readFileSync('src/game/data/parts.json', 'utf8'),
);
const starter: TankDesign = builtInTanks.avatar_defaults[0];

/**
 * The editor's own address; Play on the start screen: a new tank. A brand-new tank starts with both
 * role boxes ticked (decision 169), which makes it a player tank; these tests are about an enemy
 * tank's parts, so the player box is unticked first.
 */
async function openNewEditor(page: Page) {
  await page.goto('/editor');
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible();
  const byPlayer = page
    .getByTestId('editor-roles')
    .getByRole('checkbox', { name: 'by the player' });
  if (await byPlayer.isChecked()) await byPlayer.uncheck();
}

/** A player tank in the new editor: imported to the library, then edited from there. */
async function openPlayerTank(page: Page) {
  await openNewEditor(page);
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  await page.getByLabel('Import tank design').setInputFiles({
    name: 'player.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...starter, id: 'player-1', sourceCode: undefined })),
  });
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.locator('.editor-canvas')).toBeVisible();
}

const placed = (page: Page) => page.locator('.editor-count');
const card = (page: Page, id: number) => page.locator(`.editor-card[data-part="${id}"]`);
const pill = (page: Page, name: string) =>
  page.locator('.editor-pills').getByRole('button', { name, exact: true });
/** A point on the canvas, away from the tank's mirror axis, the given pixels from its middle. */
async function onCanvas(page: Page, dx: number, dy: number) {
  const box = (await page.locator('.editor-canvas-draw').boundingBox())!;
  return { x: box.width / 2 + dx, y: box.height / 2 + dy };
}

test('a part icon out of sight in its list is not asked for until it comes near', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await page.setViewportSize({ width: 1200, height: 600 });
  await openNewEditor(page);
  await pill(page, 'Weapons').click();
  const icons = page.locator('.editor-cards canvas.editor-part-icon');
  await expect(icons.first()).toHaveAttribute('data-picture', 'ready');
  await expect(icons.last()).toHaveAttribute('data-picture', 'loading');
  await page.waitForTimeout(500);
  await expect(icons.last()).toHaveAttribute('data-picture', 'loading');
  await icons.last().scrollIntoViewIfNeeded();
  await expect(icons.last()).toHaveAttribute('data-picture', 'ready');
  // A finished icon stays when it leaves.
  await icons.first().scrollIntoViewIfNeeded();
  await expect(icons.last()).toHaveAttribute('data-picture', 'ready');
  expect(errors).toEqual([]);
});

test('the available tab lists the parts of the role with their costs, and search narrows them', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openNewEditor(page);
  await expect(page.getByRole('tab', { name: 'Available' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  // An enemy tank: Body, Weapons and Behavior, and the Boss pill locked until step 12.
  const labels = await page.locator('.editor-pills button').allInnerTexts();
  expect(labels.map((text) => text.trim())).toEqual(['Body', 'Weapons', 'Behavior', 'Boss']);
  await expect(page.getByRole('button', { name: 'Boss, locked' })).toBeDisabled();
  await expect(page.locator('.editor-available-count')).toHaveText(/^\d+ of \d+ unlocked$/);

  // Every Body card prints the costs of the catalog.
  await expect(pill(page, 'Body')).toHaveAttribute('aria-pressed', 'true');
  const body = parts.filter((part) => Math.floor(part.id / 1000) === 1);
  await expect(page.locator('.editor-card')).toHaveCount(body.length);
  for (const part of body)
    await expect(card(page, part.id)).toContainText(`${part.gp} GP · ${part.bp} BP`);
  await expect(card(page, 1001)).toContainText('Small Bubble');

  // The cards of another category replace them; a search narrows the category.
  await pill(page, 'Weapons').click();
  await expect(card(page, 4001)).toBeVisible();
  await expect(card(page, 1001)).toHaveCount(0);
  await page.getByLabel('Search parts').fill('spread');
  await expect(card(page, 4004)).toBeVisible();
  await expect(card(page, 4001)).toHaveCount(0);
  await page.getByLabel('Search parts').fill('zzzz');
  await expect(page.locator('.editor-card')).toHaveCount(0);
  await expect(page.locator('.editor-cards-empty')).toContainText('No part here matches');
  expect(errors).toEqual([]);
});

test('a part is placed by picking it and clicking the canvas, and again by dragging its card', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openNewEditor(page);
  const before = Number(await placed(page).innerText());
  const canvas = page.locator('.editor-canvas-draw');

  // Nothing is armed: a click on the canvas places nothing, and the footer asks for a pick.
  await expect(page.locator('.editor-available-foot')).toContainText('Pick a part to place');
  await canvas.click({ position: await onCanvas(page, 90, 60) });
  await expect(placed(page)).toHaveText(String(before));

  // Pick Small Bubble: the footer says what it adds; a click places it and its mirror copy.
  await card(page, 1001).click();
  await expect(card(page, 1001)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.editor-available-foot')).toContainText(
    'Small Bubble adds 0 GP · 1 BP',
  );
  await canvas.click({ position: await onCanvas(page, 90, 60) });
  await expect(placed(page)).toHaveText(String(before + 2));
  await expect(page.locator('.editor-canvas')).toHaveAttribute('data-parts', String(before + 2));
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled();

  // A press that moves is a pan, not a placing.
  const at = await onCanvas(page, -80, 40);
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + at.x, box.y + at.y);
  await page.mouse.down();
  await page.mouse.move(box.x + at.x + 40, box.y + at.y + 10, { steps: 4 });
  await page.mouse.up();
  await expect(placed(page)).toHaveText(String(before + 2));

  // Dragging a card onto the canvas places that part where it is dropped.
  await pill(page, 'Weapons').click();
  await card(page, 4001).dragTo(canvas, { targetPosition: await onCanvas(page, -100, -70) });
  await expect(placed(page)).toHaveText(String(before + 4));
  await expect(page.locator('.editor-available-foot')).toContainText('Basic Cannon adds');

  // The zoom pill over the canvas takes no drop; the canvas with focus places on Enter.
  await card(page, 4001).dragTo(page.locator('.editor-zoom'));
  await expect(placed(page)).toHaveText(String(before + 4));
  await canvas.focus();
  await page.keyboard.press('Enter');
  await expect.poll(async () => Number(await placed(page).innerText())).toBeGreaterThan(before + 4);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(placed(page)).toHaveText(String(before + 4));

  // Undo takes the last placing away, copy and all; the card still armed places again.
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(placed(page)).toHaveText(String(before + 2));
  // Picking the armed card again lets it go.
  await card(page, 4001).click();
  await expect(card(page, 4001)).toHaveAttribute('aria-pressed', 'false');
  await canvas.click({ position: await onCanvas(page, 50, 120) });
  await expect(placed(page)).toHaveText(String(before + 2));
  expect(errors).toEqual([]);
});

test('placing follows the mirror dock: one part with it off, four with the four-way mode', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openNewEditor(page);
  const before = Number(await placed(page).innerText());
  const canvas = page.locator('.editor-canvas-draw');
  const mirror = (name: string) =>
    page.getByRole('group', { name: 'Mirror' }).getByRole('button', { name, exact: true });
  await card(page, 1001).click();
  // Off: the footer prices the part alone and one part is placed.
  await mirror('No mirror').click();
  await expect(page.locator('.editor-available-foot')).not.toContainText('each');
  await canvas.click({ position: await onCanvas(page, 90, 60) });
  await expect(placed(page)).toHaveText(String(before + 1));
  // Four-way: a part off both axes comes with three copies; the footer says "each".
  await mirror('Four-way mirror').click();
  await expect(page.locator('.editor-available-foot')).toContainText('each');
  await canvas.click({ position: await onCanvas(page, -90, -60) });
  await expect(placed(page)).toHaveText(String(before + 5));
  expect(errors).toEqual([]);
});

test('with a card armed a click places; with none a click selects, and arming lets the selection go', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openNewEditor(page);
  const canvas = page.locator('.editor-canvas-draw');
  const selected = page.locator('.editor-canvas');
  const spot = await onCanvas(page, 120, 90);
  // A Small Bubble, put down with the mirror off so one part stands where the click was.
  await page
    .getByRole('group', { name: 'Mirror' })
    .getByRole('button', { name: 'No mirror', exact: true })
    .click();
  await card(page, 1001).click();
  await canvas.click({ position: spot });
  await expect(placed(page)).toHaveText('1');
  // The card let go: the same click selects the part it just put down and places nothing.
  await card(page, 1001).click();
  await expect(card(page, 1001)).toHaveAttribute('aria-pressed', 'false');
  await canvas.click({ position: spot });
  await expect(selected).toHaveAttribute('data-selected', '1');
  await expect(placed(page)).toHaveText('1');
  // Picking a card again lets the selection go, and the next click places.
  await card(page, 1001).click();
  await expect(selected).toHaveAttribute('data-selected', '0');
  await canvas.click({ position: await onCanvas(page, -120, 90) });
  await expect(placed(page)).toHaveText('2');
  expect(errors).toEqual([]);
});

test('a part picked in the tray shows its details in the right dock before it is placed', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openNewEditor(page);
  const dock = page.locator('.editor-right-dock');
  await expect(dock).toContainText('Select a part to see it here.');

  // Picking a Body card: its name and cost, that it is not placed yet, and what it adds.
  await card(page, 1001).click();
  await expect(dock.locator('strong')).toHaveText('Small Bubble');
  await expect(dock).toContainText('Picked, not placed yet');
  const details = dock.getByRole('region', { name: 'Small Bubble details' });
  await expect(details).toContainText('ComplexityAdds 1 BP');
  await expect(details).toContainText("Small Bubble knows he's small");
  // No X or Y yet: it is not on the tank.
  await expect(page.getByLabel('X', { exact: true })).toHaveCount(0);

  // Another card (a weapon) replaces it, with its damage line from the data.
  await pill(page, 'Weapons').click();
  await card(page, 4001).click();
  await expect(dock.locator('strong')).toHaveText('Basic Cannon');
  const cannon = dock.getByRole('region', { name: 'Basic Cannon details' });
  await expect(cannon).toContainText('Damage1');
  await expect(cannon).toContainText('ComplexityAdds 2 BP');
  await expect(cannon).toContainText('Your standard enemy weapon.');

  // Let go of the card: the dock is empty again.
  await card(page, 4001).click();
  await expect(dock).toContainText('Select a part to see it here.');
  await expect(dock.getByRole('region')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('select all lets go of a card armed for placing: the dock shows the selection', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openNewEditor(page);
  const dock = page.locator('.editor-right-dock');
  await card(page, 1001).click();
  await expect(dock).toContainText('Picked, not placed yet');
  await page.locator('.editor-canvas-draw').focus();
  await page.keyboard.press('Control+A');
  await expect(dock).not.toContainText('Picked, not placed yet');
  await expect(dock.getByRole('region', { name: 'Small Bubble details' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a part the build cannot take is refused with the old editor message', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openNewEditor(page);
  const canvas = page.locator('.editor-canvas-draw');
  await pill(page, 'Behavior').click();
  const behaviors = parts.filter((part) => Math.floor(part.id / 1000) === 6).map((p) => p.id);
  await card(page, behaviors[0]).click();
  await canvas.click({ position: await onCanvas(page, 90, 60) });
  const count = Number(await placed(page).innerText());
  // A second behavior type is refused: nothing is added and the dock says why.
  await card(page, behaviors[1]).click();
  await canvas.click({ position: await onCanvas(page, -90, 60) });
  await expect(page.getByRole('alert').filter({ hasText: 'one type of Behavior' })).toBeVisible();
  await expect(placed(page)).toHaveText(String(count));
  // Picking another card clears the message.
  await card(page, behaviors[0]).click();
  await expect(page.locator('.editor-available-message')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a player tank lists Body, Primary, Secondary and Passive; a part that does not fit cannot be armed', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openPlayerTank(page);
  const labels = await page.locator('.editor-pills button').allInnerTexts();
  expect(labels.map((text) => text.trim())).toEqual([
    'Body',
    'Primary',
    'Secondary',
    'Passive',
    'Boss',
  ]);
  // (From the old creator's `creator-palette-tabs`: each tab lists its own parts.)
  await pill(page, 'Secondary').click();
  await expect(page.locator('.editor-card-name', { hasText: /^Sticky Burst$/ })).toHaveCount(1);
  await pill(page, 'Passive').click();
  await expect(page.locator('.editor-card-name', { hasText: /^Radar$/ })).toHaveCount(1);
  await pill(page, 'Primary').click();
  // The starter tank has too few gun points for some primary weapons: they are dimmed with a note.
  const dimmed = page.locator('.editor-card[aria-disabled="true"]').first();
  await expect(dimmed).toBeVisible();
  await expect(dimmed.locator('.editor-card-note')).toHaveText(/needs|over|unlocks/);
  const before = Number(await placed(page).innerText());
  // (aria-disabled, not disabled, keeps the card readable by keyboard and screen reader.)
  await dimmed.click({ force: true });
  await expect(dimmed).toHaveAttribute('aria-pressed', 'false');
  await page.locator('.editor-canvas-draw').click({ position: await onCanvas(page, 90, 60) });
  await expect(placed(page)).toHaveText(String(before));
  // An affordable one arms and places.
  const fits = page.locator('.editor-card:not([aria-disabled="true"])').first();
  await fits.click();
  await expect(fits).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

// Replaces the old creator's `creator-details-art` check that a part's picture is drawn (step 9,
// row E22): every card draws a picture (more than a few stray pixels of ink) and the picture fits
// its place: the outermost ring of pixels of an icon stays clear (row E23f; 19 cards drew to the
// edge before: 1105, 1501 to 1505, 4004, 4007, 4011, 4016, 4018, 4020, 4021, 4025, 4026, 4032,
// 6001 to 6003).
// On a screen of one device pixel to a CSS pixel and of two (a whole ratio keeps the ring exact).
for (const ratio of [1, 2])
  test.describe(`at ${ratio} device pixel${ratio > 1 ? 's' : ''} to a CSS pixel`, () => {
    test.use({ deviceScaleFactor: ratio });
    test('every part card draws a picture in its icon, inside its edge', async ({ page }) => {
      const errors = watchForPageErrors(page);
      await openNewEditor(page);
      const bad: string[] = [];
      for (const name of ['Body', 'Weapons', 'Behavior']) {
        await pill(page, name).click();
        await expect(page.locator('.editor-card').first()).toBeVisible();
        // The pictures come from the shared maker, each once its card is near: bring every card into
        // view.
        for (const icon of await page.locator('.editor-card canvas.editor-part-icon').all()) {
          await icon.scrollIntoViewIfNeeded();
          await expect(icon).toHaveAttribute('data-picture', 'ready');
        }
        bad.push(
          ...(await page.locator('.editor-card').evaluateAll((cards) =>
            cards.flatMap((card) => {
              const canvas = card.querySelector(
                'canvas.editor-part-icon',
              ) as HTMLCanvasElement | null;
              if (!canvas) return [`${card.getAttribute('data-part')}: no icon`];
              const { width, height } = canvas,
                data = canvas.getContext('2d')!.getImageData(0, 0, width, height).data;
              let ink = 0,
                edge = 0;
              for (let i = 3; i < data.length; i += 4) {
                if (data[i] === 0) continue;
                ink++;
                const px = (i - 3) / 4,
                  x = px % width,
                  y = Math.floor(px / width);
                // The outermost ring of the icon, as many device pixels as one CSS pixel.
                const ring = Math.ceil(width / 44);
                if (x < ring || y < ring || x >= width - ring || y >= height - ring) edge++;
              }
              const id = card.getAttribute('data-part');
              return [
                ...(ink < 100 ? [`${id}: ${ink} ink`] : []),
                ...(edge > 0 ? [`${id}: ${edge} pixels on the edge`] : []),
              ];
            }),
          )),
        );
      }
      expect(bad).toEqual([]);
      expect(errors).toEqual([]);
    });
  });

// Replaces the old creator's pointercancel checks (an aborted drop, a drag put back; step 9, row E22).
test.describe('a touch the browser cancels', () => {
  test.use({ hasTouch: true });
  test('places nothing, and puts a drag back, where a lift places and ends', async ({ page }) => {
    const errors = watchForPageErrors(page);
    await openNewEditor(page);
    const before = Number(await placed(page).innerText());
    await card(page, 1001).click();
    await expect(card(page, 1001)).toHaveAttribute('aria-pressed', 'true');
    const box = (await page.locator('.editor-canvas-draw').boundingBox())!,
      at = { x: box.x + box.width / 2 + 90, y: box.y + box.height / 2 + 60 },
      session = await page.context().newCDPSession(page),
      touch = (type: 'touchStart' | 'touchEnd' | 'touchCancel') =>
        session.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: type === 'touchStart' ? [at] : [],
        });
    await touch('touchStart');
    await touch('touchCancel');
    await page.waitForTimeout(300);
    await expect(placed(page)).toHaveText(String(before));
    await touch('touchStart');
    await touch('touchEnd');
    await expect(placed(page)).toHaveText(String(before + 2));
    // A cancelled drag of a part puts the parts back and leaves no undo step (decision 155).
    await card(page, 1001).click();
    await expect(card(page, 1001)).toHaveAttribute('aria-pressed', 'false');
    const start = await readEditorParts(page);
    await touch('touchStart');
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: at.x + 40, y: at.y }],
    });
    await touch('touchCancel');
    await page.waitForTimeout(300);
    expect(await readEditorParts(page)).toEqual(start);
    // The one undo takes the placed pair away: the cancelled drag left no step of its own.
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(placed(page)).toHaveText(String(before));
    expect(errors).toEqual([]);
  });
});
