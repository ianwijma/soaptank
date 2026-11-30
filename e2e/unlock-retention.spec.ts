import { expect, test } from '@playwright/test';
import { readCreatorDesign, dropPreview, saveCreator } from './helpers/creator';
import { encodeFixtureTank } from './helpers/tank-code';
const design = readCreatorDesign;
test(`unlocked Radar survives real downgrades through creator and viewer, then resets in a fresh session`, async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://127.0.0.1:3102');
  await page.getByLabel('Fixture').selectOption('unlock-retention');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('#status')).toContainText('Ready', { timeout: 60000 });
  const proof = page.locator('#unlock-retention-controls');
  await expect(proof).toHaveAttribute('data-unlock-level', '1');
  await expect(proof).toHaveAttribute('data-radar-unlocked', 'true');
  await page.getByRole('button', { name: 'Passive', exact: true }).click();
  await expect(page.getByRole('button', { name: /^(?:Place )?Radar(?:,|$)/ })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Place Radar', exact: true })).toBeEnabled();
  await page.getByLabel('Symmetric Mode').uncheck();
  await page.getByRole('button', { name: 'Place Radar', exact: true }).click();
  await dropPreview(page, 20, 20);
  const placed = await design(page);
  expect(placed.parts.filter((p) => p.type === 5001)).toHaveLength(1);
  await expect(page.getByRole('button', { name: 'SAVE', exact: true })).toBeEnabled();
  await saveCreator(page, { name: 'Retained Radar', exit: false });
  await expect(proof).toHaveAttribute('data-saved-radar', 'true');
  await page
    .getByRole('dialog', { name: 'Tank saved', exact: true })
    .getByRole('button', { name: 'Return to editing', exact: true })
    .click();
  await page.locator('#stage').screenshot();
  const tankCode = encodeFixtureTank({
    ...placed,
    id: 'L-retained-radar',
    name: 'Retained Radar',
    sourceCode: undefined,
  });
  const advance = () =>
    page.getByRole('button', { name: 'Unlock viewer advance 20 frames', exact: true }).click();
  const importRadar = async () => {
    await page.getByRole('button', { name: 'Load a Tank...', exact: true }).click();
    await advance();
    await expect(page.locator('.tank-viewer')).toHaveAttribute('data-viewer-ready', 'true');
    await page.getByRole('button', { name: 'View tank from code', exact: true }).click();
    await advance();
    const code = page.getByRole('dialog', { name: 'Enter tank code' });
    await code.getByRole('textbox', { name: 'Tank code' }).fill(tankCode);
    await code.getByRole('button', { name: 'Submit tank code', exact: true }).click();
    await expect(page.locator('.tank-viewer')).toContainText('Page: 1 out of: 1');
    await advance();
    await page.getByRole('button', { name: 'Load Retained Radar', exact: true }).click();
  };
  await importRadar();
  const confirm = page.getByRole('dialog', { name: 'Load Retained Radar?', exact: true });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Yes', exact: true }).click();
  await expect(page.locator('.creator')).toBeVisible();
  expect((await design(page)).parts.filter((p) => p.type === 5001)).toHaveLength(1);
  await page.getByRole('button', { name: 'Passive', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Place Radar', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Place Radar', exact: true })).toHaveAttribute(
    'aria-description',
    'Not enough Gun Points.',
  );
  await page.getByRole('button', { name: 'Start fresh unlock session', exact: true }).click();
  await expect(proof).toHaveAttribute('data-unlock-level', '1');
  await expect(proof).toHaveAttribute('data-radar-unlocked', 'false');
  await page.getByRole('button', { name: 'Passive', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Radar, unlocks at level 3', exact: true }),
  ).toBeDisabled();
  await page.locator('#stage').screenshot();
  await importRadar();
  await expect(
    page.getByRole('status', {
      name: 'You Cannot Select This Tank: Do not have all the parts for this tank',
      exact: true,
    }),
  ).toBeVisible();
  await expect(confirm).toHaveCount(0);
  expect(errors).toEqual([]);
});
