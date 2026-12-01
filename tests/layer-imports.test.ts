import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize, resolve, sep } from 'node:path';
import ts from 'typescript';

// The rules may not import from the layers that draw them or talk to the browser.
// The guard parses each file (no type-check) and resolves every module specifier to a path.
const root = resolve(import.meta.dir, '..');
const src = join(root, 'src');
const rules = ['simulation', 'core'].map((name) => join(src, 'game', name));
const forbidden = [
  join(src, 'game', 'assets'),
  join(src, 'game', 'render'),
  join(src, 'game', 'services'),
  join(src, 'components'),
];

// The project's path alias, from tsconfig.json (`@/*` -> `./src/*`).
const tsconfig = ts.parseConfigFileTextToJson(
  'tsconfig.json',
  readFileSync(join(root, 'tsconfig.json'), 'utf8'),
).config as { compilerOptions?: { paths?: Record<string, string[]> } };
const aliases = Object.entries(tsconfig.compilerOptions?.paths ?? {}).flatMap(
  ([pattern, targets]) =>
    pattern.endsWith('*') && targets[0]?.endsWith('*')
      ? [{ prefix: pattern.slice(0, -1), target: targets[0].slice(0, -1) }]
      : [],
);

function resolveSpecifier(specifier: string, folder: string): string | undefined {
  if (specifier.startsWith('.')) return normalize(resolve(folder, specifier));
  const alias = aliases.find(({ prefix }) => specifier.startsWith(prefix));
  if (alias) return normalize(resolve(root, alias.target + specifier.slice(alias.prefix.length)));
  return undefined;
}

const isForbidden = (path: string) =>
  forbidden.some((area) => path === area || path.startsWith(area + sep));

function check(file: string, source: string): string[] {
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const problems: string[] = [];
  const where = (node: ts.Node) =>
    `${file}:${sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1}`;
  const test = (node: ts.Node, specifier: string) => {
    const path = resolveSpecifier(specifier, dirname(file));
    if (path && isForbidden(path)) problems.push(`${where(node)} imports ${specifier}`);
  };
  const visit = (node: ts.Node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteralLike(node.moduleSpecifier)
    ) {
      test(node, node.moduleSpecifier.text);
    } else if (ts.isImportEqualsDeclaration(node)) {
      const reference = node.moduleReference;
      if (ts.isExternalModuleReference(reference) && ts.isStringLiteralLike(reference.expression))
        test(node, reference.expression.text);
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
    ) {
      const argument = node.arguments[0];
      if (argument && ts.isStringLiteralLike(argument)) test(node, argument.text);
      else problems.push(`${where(node)} has a dynamic import or require that is not a string`);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return problems;
}

test('simulation and core import nothing from drawing or browser layers', () => {
  const found: string[] = [];
  for (const directory of rules) {
    const files = (readdirSync(directory, { recursive: true }) as string[]).filter((name) =>
      /\.tsx?$/.test(name),
    );
    expect(files.length).toBeGreaterThan(0);
    for (const name of files) {
      const file = join(directory, name);
      found.push(...check(file, readFileSync(file, 'utf8')).map((m) => m.replace(`${root}/`, '')));
    }
  }
  expect(found).toEqual([]);
});
