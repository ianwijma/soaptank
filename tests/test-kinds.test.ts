import { expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import kinds from './test-kinds.json';

const directories = {
  tests: { path: import.meta.dir, suffix: '.test.ts' },
  e2e: { path: `${import.meta.dir}/../e2e`, suffix: '.spec.ts' },
};

for (const [key, { path, suffix }] of Object.entries(directories)) {
  const listed = (kinds as Record<string, Record<string, string>>)[key]!;
  const files = readdirSync(path)
    .filter((name) => name.endsWith(suffix))
    .sort();

  test(`${key} test files are all marked engine or presentation`, () => {
    expect(files.filter((name) => !(name in listed))).toEqual([]);
    expect(Object.keys(listed).filter((name) => !files.includes(name))).toEqual([]);
    expect(
      Object.entries(listed).filter(([, kind]) => kind !== 'engine' && kind !== 'presentation'),
    ).toEqual([]);
  });
}
