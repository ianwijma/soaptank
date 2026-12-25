import { expect, test } from '@playwright/test';
import { writeFileSync } from 'node:fs';
test(`Healer beams retain homes while dead patients lose their paint`, async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:3102/?reducedMotion=1&renderTime=1000');
  await page.getByLabel('Fixture').selectOption('healer-lifecycle');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const status = page.locator('#status');
  await expect(status).toContainText('Ready', { timeout: 60000 });
  const proof = JSON.parse((await status.getAttribute('data-healer-lifecycle'))!);
  writeFileSync(testInfo.outputPath('healer-lifecycle.json'), JSON.stringify(proof, null, 2));
  expect(proof.owners.map((owner: { mode: string }) => owner.mode)).toEqual([
    'healthy',
    'killed',
    'jammed',
  ]);
  for (const owner of proof.owners) {
    expect(owner.patientLife).toBe(51);
    expect(owner.ownerDead).toBe(owner.mode === 'killed');
    expect(owner.ownerParented).toBe(true);
    expect(owner.beamRetained).toBe(true);
    expect(owner.directHome).toBe(true);
    expect(owner.beamCounter).toBe(0);
    expect(owner.control).toBe(0);
    // Photoreal's beam is an emitter, a light and a burst of bubbles: hundreds of pixels.
    expect(owner.beamPixels).toBeGreaterThan(200);
    if (owner.mode === 'killed') {
      expect(owner.detachedNext).toBe(true);
      expect(owner.beamRemovedNext).toBe(true);
    }
  }
  expect(proof.patientDeath).toMatchObject({
    dead: true,
    life: 0,
    dataActive: false,
    parented: true,
    children: 0,
    painted: false,
    counter: 10,
    laterBulletAge: 1,
    avatarAge: 1,
    callbacks: 1,
  });
  expect(proof.removal).toEqual({
    parented: false,
    beamRetained: false,
    laterBulletAge: 1,
    avatarAge: 2,
    callbacks: 2,
  });
  expect(proof.recovered).toEqual({ laterBulletAge: 2, avatarAge: 3, callbacks: 3 });
  const gallery = page.locator('#stage > canvas');
  await expect.poll(async () => (await gallery.boundingBox())?.height).toBe(675);
  expect(errors).toEqual([]);
});
