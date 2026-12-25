import { expect, test } from '@playwright/test';

test(`crossing renders both live field populations and retains the destination`, async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:3102/?reducedMotion=1&renderTime=1000');
  await page.getByLabel('Fixture').selectOption('crossing-combat');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const status = page.locator('#status');
  await expect(status).toContainText('Ready', { timeout: 60000 });
  const proof = JSON.parse((await status.getAttribute('data-crossing'))!);
  expect(proof.retained).toBe(true);
  expect(proof.abandoned).toBe(true);
  expect(proof.detachedRuntimeRetained).toBe(true);
  expect(proof.snapshots.map((s: { mode: string }) => s.mode)).toEqual([
    'transit',
    'transit',
    'transit',
    'playing',
  ]);
  for (const [index, snapshot] of proof.snapshots.entries()) {
    expect(snapshot.bullets).toHaveLength(index === 3 ? 1 : 2);
    if (index < 3)
      expect(snapshot.bullets.map((b: { age: number }) => b.age)).toEqual([index * 10, index * 10]);
    for (const actor of snapshot.actors)
      expect(snapshot.renderedTanks).toContainEqual({ x: actor.x, y: actor.y });
  }
  expect(errors).toEqual([]);
});

test(`replaced next wrapper keeps its stage pose and artwork without combat Run`, async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:3102/?reducedMotion=1&renderTime=1000');
  await page.getByLabel('Fixture').selectOption('crossing-nested');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const status = page.locator('#status');
  await expect(status).toContainText('Ready', { timeout: 60000 });
  const proof = JSON.parse((await status.getAttribute('data-crossing'))!);
  expect(proof.logicalPosition).toEqual({ col: 2, row: 0 });
  expect(proof.abandonedIsCurrent).toBe(false);
  expect(proof.abandonedIsNext).toBe(false);
  expect(proof.snapshots.map((s: { age: number }) => s.age)).toEqual([0, 0]);
  expect(proof.snapshots[1].artAge - proof.snapshots[0].artAge).toBe(3);
  expect(proof.snapshots[1].expected).toEqual(proof.snapshots[0].expected);
  for (const snapshot of proof.snapshots) {
    expect(snapshot).toMatchObject({ onStage: true, attached: 3, active: 2 });
    expect(snapshot.rendered).toHaveLength(2);
    expect(
      snapshot.rendered.some(
        (point: { x: number; y: number }) =>
          Math.abs(point.x - snapshot.expected.x) < 0.001 &&
          Math.abs(point.y - snapshot.expected.y) < 0.001,
      ),
    ).toBe(true);
    expect(snapshot.control).toBe(0);
    // A photoreal bubble 45 px across.
    expect(snapshot.bodyPixels).toBeGreaterThan(500);
  }
  await expect(page.locator('#stage > canvas')).toBeVisible();
  expect(errors).toEqual([]);
});
