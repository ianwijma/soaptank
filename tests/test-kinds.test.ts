import { expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import kinds from './test-kinds.json';

// Every name Bun or Playwright would pick up as a test file, in subfolders too.
const testFile = /[._](test|spec)\.[cm]?[jt]sx?$/;
const directories = { tests: import.meta.dir, e2e: `${import.meta.dir}/../e2e` };

for (const [key, path] of Object.entries(directories)) {
  const listed = (kinds as Record<string, Record<string, string>>)[key]!;
  const files = (readdirSync(path, { recursive: true }) as string[])
    .map((name) => name.replaceAll('\\', '/'))
    .filter((name) => testFile.test(name))
    .sort();

  test(`${key} test files are all marked engine or presentation`, () => {
    expect(files.filter((name) => !(name in listed))).toEqual([]);
    expect(Object.keys(listed).filter((name) => !files.includes(name))).toEqual([]);
    expect(
      Object.entries(listed).filter(([, kind]) => kind !== 'engine' && kind !== 'presentation'),
    ).toEqual([]);
  });
}
