import { expect, test, type Page } from '@playwright/test';

type Point = { x: number; y: number };
type Shot = { kind: 'beam' | 'healBeam'; start: Point; end: Point; touching: boolean };
type Shown = {
  light: number;
  beams: number;
  contact: boolean;
  shots: Shot[];
  paint: {
    kind: Shot['kind'];
    along: number[];
    last: number;
    control: number;
    rgb: number[];
  }[];
  contacts: Record<Shot['kind'], Point>;
};

/** The beam look fixture's proof (the JSON in the status dataset). */
async function shown(page: Page, query: string) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`http://127.0.0.1:3102/?fixture=beam-look&${query}`);
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const status = page.locator('#status');
  await expect(status).toContainText('Ready', { timeout: 60000 });
  const proof = JSON.parse((await status.getAttribute('data-beam-look'))!) as Shown;
  expect(errors).toEqual([]);
  return proof;
}

for (const light of [1, 0])
  test(`a beam reaches its contact and no further, heal told from damage: ${
    light ? 'light' : 'dark'
  } water`, async ({ page }) => {
    const proof = await shown(page, `reducedMotion=1&light=${light}`);
    expect(proof.light).toBe(light);
    expect(proof.beams).toBe(3);
    expect(proof.contact).toBe(true);
    for (const shot of proof.shots.filter((s) => s.touching)) {
      // The beam ends on the tank it touches (a body of 22.5 px).
      const contact = proof.contacts[shot.kind];
      expect(Math.hypot(shot.end.x - contact.x, shot.end.y - contact.y)).toBeLessThan(22.5);
    }
    expect(proof.paint).toHaveLength(3);
    for (const [index, beam] of proof.paint.entries()) {
      const note = JSON.stringify(beam);
      // Painted all along its length (the wall beam's far half is off the screen) ...
      expect(beam.along.length, note).toBeGreaterThanOrEqual(proof.shots[index].touching ? 4 : 2);
      for (const across of beam.along) expect(across, note).toBeGreaterThanOrEqual(3);
      expect(beam.control, note).toBe(0);
      if (!proof.shots[index].touching) continue;
      // ... and ending in its burst, which reaches 17 to 22 px past the end, by its pulse: less is a
      // beam that stops short, more is one that runs on.
      expect(beam.last, note).toBeGreaterThanOrEqual(16);
      expect(beam.last, note).toBeLessThanOrEqual(23);
    }
    const damage = proof.paint.find((p, i) => p.kind === 'beam' && proof.shots[i].touching)!,
      heal = proof.paint.find((p) => p.kind === 'healBeam')!;
    const note = `heal ${heal.rgb} damage ${damage.rgb}`;
    // The heal beam is green; the player's damage beam is the side's blue, not the enemy's pink (which
    // has more blue than green too, but the most red).
    expect(heal.rgb[1], note).toBeGreaterThan(heal.rgb[0] + 30);
    expect(heal.rgb[1], note).toBeGreaterThan(heal.rgb[2] + 15);
    expect(damage.rgb[2], note).toBeGreaterThan(damage.rgb[1] + 25);
    expect(damage.rgb[2], note).toBeGreaterThan(damage.rgb[0] + 50);
  });
