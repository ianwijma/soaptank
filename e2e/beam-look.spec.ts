import { expect, test } from '@playwright/test';

type Shown = {
  look: string;
  light: number;
  beams: number;
  contact: boolean;
  beamView: { beams: number; ropes: number; splash: boolean } | null;
};

/** The beam look fixture's proof (the JSON in the status dataset). */
async function shown(page: import('@playwright/test').Page, query: string) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`http://127.0.0.1:3102/?fixture=beam-look&${query}`);
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const status = page.getByRole('status');
  await expect(status).toContainText('Ready', { timeout: 60000 });
  const proof = JSON.parse((await status.getAttribute('data-beam-look'))!) as Shown;
  expect(errors).toEqual([]);
  return proof;
}

for (const [name, query, look, light] of [
  ['classic', 'look=classic', 'classic', undefined],
  ['new look in light water', 'look=new&light=1', 'new', 1],
  ['new look in dark water', 'look=new&light=0', 'new', 0],
] as const)
  test(`beam look scene has three beams and a damage beam in contact: ${name}`, async ({
    page,
  }) => {
    const proof = await shown(page, query);
    expect(proof.look).toBe(look);
    if (light !== undefined) expect(proof.light).toBe(light);
    expect(proof.beams).toBe(3);
    expect(proof.contact).toBe(true);
    if (look === 'new') {
      expect(proof.beamView?.beams).toBe(3);
      expect(proof.beamView?.ropes).toBeGreaterThanOrEqual(12);
      expect(proof.beamView?.splash).toBe(true);
    } else expect(proof.beamView?.beams ?? 0).toBe(0);
  });
