import { expect, test } from '@playwright/test';

test(`pickups move into visible tank artwork before the following collection phase`, async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:3102/?look=classic');
  await page.getByLabel('Fixture').selectOption('pickups');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const status = page.getByRole('status');
  await expect(status).toContainText('Ready', { timeout: 60000 });
  const { edge, snapshots } = JSON.parse((await status.getAttribute('data-pickups'))!);
  expect(edge).toBeGreaterThan(6);
  expect(snapshots.map((snapshot: { life: number }) => snapshot.life)).toEqual([1, 1, 6]);
  expect(snapshots.map((snapshot: { count: number }) => snapshot.count)).toEqual([1, 1, 0]);
  expect(snapshots[0].contact).toBe(false);
  expect(snapshots[1].contact).toBe(true);
  expect(snapshots[1].x).toBeCloseTo(snapshots[0].x - 14);
  expect(errors).toEqual([]);
});
