import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';

// The rules may not import from the layers that draw them or talk to the browser.
const rules = ['simulation', 'core'].map((name) => `${import.meta.dir}/../src/game/${name}`);
const outside = /(^|\/)(assets|render|services|components)(\/|$)/;

test('simulation and core import nothing from drawing or browser layers', () => {
  const transpiler = new Bun.Transpiler({ loader: 'ts' });
  const found: string[] = [];
  for (const directory of rules) {
    const files = (readdirSync(directory, { recursive: true }) as string[]).filter((name) =>
      name.endsWith('.ts'),
    );
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = readFileSync(`${directory}/${file}`, 'utf8');
      // The transpiler drops type-only imports, so match every module specifier in the text.
      const specifiers = [...source.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g)].map(
        (match) => match[1]!,
      );
      for (const specifier of [...specifiers, ...transpiler.scanImports(source).map((i) => i.path)])
        if (outside.test(specifier)) found.push(`${file}: ${specifier}`);
    }
  }
  expect(found).toEqual([]);
});
