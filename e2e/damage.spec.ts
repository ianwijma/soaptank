import { expect, test } from '@playwright/test';

test(`body damage hides enemy artwork while attached geometry still hits`, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:3102/?reducedMotion=1&renderTime=1000');
  await page.getByLabel('Fixture').selectOption('degradation');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const status = page.locator('#status');
  await expect(status).toContainText('Ready', { timeout: 60000 });
  const proof = JSON.parse((await status.getAttribute('data-degradation'))!);
  expect(proof.hidden).toEqual([[], ['body2'], [], []]);
  expect(proof.hits).toEqual([true, true, true, true]);
  expect(proof.hashes[0]).not.toBe(proof.empty);
  expect(proof.hashes[1]).not.toBe(proof.hashes[0]);
  expect(proof.hashes[2]).toBe(proof.hashes[0]);
  // The film paints each side in its own colour, so the damaged player is compared with itself.
  expect(proof.playerFull).not.toBe(proof.hashes[0]);
  expect(proof.hashes[3]).toBe(proof.playerFull);
  expect([proof.playerLife, proof.enemyLife]).toEqual([40, 50]);
  expect(errors).toEqual([]);
});
