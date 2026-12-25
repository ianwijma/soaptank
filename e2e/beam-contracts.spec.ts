import { expect, test } from '@playwright/test';

test(`beam samples the shell-cleared raw enemy before next-frame removal`, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:3102/?reducedMotion=1&renderTime=1000');
  await page.getByLabel('Fixture').selectOption('beam-contracts');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const status = page.locator('#status');
  await expect(status).toContainText('Ready', { timeout: 60000 });
  const proof = JSON.parse((await status.getAttribute('data-beam-contracts'))!);
  expect(
    proof.snapshots.map(
      (s: {
        first: number;
        life: number;
        contactFrames: number;
        rawCount: number;
        victimParent: boolean;
      }) => [s.first, s.life, s.contactFrames, s.rawCount, s.victimParent],
    ),
  ).toEqual([
    [27, 100, 1, 2, true],
    [77, 99, 0, 1, false],
  ]);
  for (const snapshot of proof.snapshots) {
    expect(snapshot.victimDead).toBe(true);
    expect(snapshot.victimEmpty).toBe(true);
    expect(snapshot.speed).toBe(0);
    expect(snapshot.control).toBe(0);
    // Photoreal's beam is an emitter, a light and a burst of bubbles: hundreds of pixels.
    expect(snapshot.beamPixels).toBeGreaterThan(200);
  }
  expect(proof.snapshots[0].beamLength).not.toBe(proof.snapshots[1].beamLength);
  expect(proof.carrier).toEqual({
    life: 99,
    dead: false,
    mounts: 1,
    excludedLife: 100,
    seekers: 0,
  });
  expect(errors).toEqual([]);
});
