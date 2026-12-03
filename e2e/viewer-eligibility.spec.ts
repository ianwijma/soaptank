import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { encodeFixtureTank } from './helpers/tank-code';
import type { TankDesign } from '../src/game/core/types';
const avatars: TankDesign[] = JSON.parse(
  readFileSync('src/game/data/tanks.json', 'utf8'),
).avatar_defaults;
test(`viewer accepts a candidate class budget and reports specific capacity/unlock failures`, async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://127.0.0.1:3102');
  await page.getByLabel('Fixture').selectOption('viewer-flow-eligibility');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('#status')).toContainText('Ready', { timeout: 60000 });
  const advance = () =>
    page.getByRole('button', { name: 'Viewer advance 20 frames', exact: true }).click();
  await advance();
  const viewer = page.locator('.tank-viewer'),
    code = page.getByRole('dialog', { name: 'Enter tank code' });
  const loadCode = async (tank: TankDesign) => {
    await page.getByRole('button', { name: 'View tank from code', exact: true }).click();
    await advance();
    await code
      .getByRole('textbox', { name: 'Tank code' })
      .fill(tank.sourceCode ?? encodeFixtureTank(tank));
    await code.getByRole('button', { name: 'Submit tank code', exact: true }).click();
    await expect(viewer).toContainText('Page: 1 out of: 1');
    await advance();
    await page.getByRole('button', { name: `Load ${tank.name}`, exact: true }).click();
  };
  // Class2 at level2 allows4 GP; the preceding Class1 editor/readout only has3 GP.
  const tripod = avatars.find((t) => t.name === 'Tripod')!;
  await loadCode(tripod);
  const confirmation = page.getByRole('dialog', { name: 'Load Tripod?', exact: true });
  await expect(confirmation).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Tank viewer message' })).toHaveCount(0);
  await advance();
  await viewer.screenshot();
  await confirmation.getByRole('button', { name: 'No', exact: true }).click();
  await advance();
  const starter = avatars[0],
    radar = {
      ...starter,
      id: 'L-eligibility-radar',
      name: 'Locked Radar',
      sourceCode: undefined,
      parts: [{ ...starter.parts[0] }, { ...starter.parts[1], type: 5001 }],
    };
  // Over the class only: the bubbles of a real class 4 tank (the class is the one the build
  // calculates, whatever a code declares), no weapons, so no gun points either.
  const class4 = avatars.find((t) => t.classId === 4)!;
  const classOnly = {
    ...class4,
    id: 'L-eligibility-class',
    name: 'Class Only',
    sourceCode: undefined,
    parts: class4.parts.filter((part) => part.type >= 1000 && part.type < 2000),
  };
  for (const [tank, expected] of [
    [avatars.find((t) => t.name === 'Super Nimble')!, 'Exceeds your Gun Points'],
    [radar, 'Do not have all the parts for this tank'],
    [classOnly, 'Exceeds your Class'],
  ] as const) {
    await loadCode(tank);
    const message = page.getByRole('status', {
      name: `You Cannot Select This Tank: ${expected}`,
      exact: true,
    });
    await expect(message).toContainText(expected);
    await expect(page.getByRole('dialog', { name: `Load ${tank.name}?`, exact: true })).toHaveCount(
      0,
    );
    await expect(page.getByRole('dialog', { name: 'Tank viewer message' })).toHaveCount(0);
    for (let i = 0; i < 5; i++) await advance();
    await expect(message).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});
