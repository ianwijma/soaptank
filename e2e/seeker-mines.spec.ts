import { expect, test } from '@playwright/test';
test(`seeker mines use rectangle contact and animate through paused simulation`, async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://127.0.0.1:3102/?reducedMotion=1&renderTime=1000');
  await page.getByLabel('Fixture').selectOption('seeker-mines');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const status = page.locator('#status');
  await expect(status).toContainText('Ready', { timeout: 60000 });
  const proof = JSON.parse((await status.getAttribute('data-seeker-mines'))!);
  expect(proof.contact).toEqual({
    rectangleContact: true,
    pixelContacts: [false, false, false],
    mineAlive: false,
    incomingAlive: true,
    effects: [1834, 1723],
  });
  expect(proof.animation.pausedFrame).not.toBe(proof.animation.firstFrame);
  expect(proof.animation).toMatchObject({ endFrame: 55, heldFrame: 55, age: 0, x: 140, y: 20 });
  expect(proof.mineBounds.width).toBeGreaterThan(0);
  expect(proof.mineBounds.height).toBeGreaterThan(0);
  expect(
    proof.galleryInk.every((ink: number) => ink > 20),
    JSON.stringify(proof),
  ).toBe(true);
  expect(proof.controls).toEqual([0, 0, 0]);
  // The seeker mine by itself: the panels above hold other shots too.
  expect(proof.mineInk).toBeGreaterThan(200);
  // The ally mine is always in the picture, and in one place, also while its art is empty (decision
  // 301): it still goes off then when a tank touches it.
  type Loop = { frame: number; emptyBounds: boolean; box: number[] };
  const loop = proof.allyLoop as Loop[],
    note = JSON.stringify(loop);
  expect(loop.map(({ frame }) => frame)).toEqual(Array.from({ length: 14 }, (_, i) => i + 2));
  expect(loop.map(({ emptyBounds }) => emptyBounds)).toEqual(loop.map(({ frame }) => frame >= 7));
  const [left, top, right, bottom] = loop[0].box;
  expect(right - left, note).toBeGreaterThan(20);
  expect(bottom - top, note).toBeGreaterThan(20);
  for (const { frame, box } of loop) expect(box, `frame ${frame}: ${note}`).toEqual(loop[0].box);
  expect(errors).toEqual([]);
});
