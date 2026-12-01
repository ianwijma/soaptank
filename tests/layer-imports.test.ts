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

// The tank shapes come from the world's own numbers. The four members stay assignable only as a
// seam for tests and test fixtures; the shipped app and the bot playthrough never bind them.
const shapeHooks = new Set(['hitTest', 'hitPart', 'protectionRadius', 'displayWidth']);

function shapeHookAssignments(file: string, source: string): string[] {
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const problems: string[] = [];
  const report = (node: ts.Node, name: string) =>
    problems.push(
      `${file}:${sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1} assigns .${name}`,
    );
  const keyName = (name: ts.PropertyName | ts.Expression): string | undefined => {
    if (ts.isComputedPropertyName(name)) return keyName(name.expression);
    if (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) return name.text;
    return undefined;
  };
  // Every member an assignment target writes: `x.m`, `x['m']`, and the targets inside
  // `({ k: x.m } = v)` and `[x.m] = v`. A shorthand `({ m } = v)` writes a local, not a member.
  const writes = (target: ts.Node) => {
    if (ts.isParenthesizedExpression(target)) return writes(target.expression);
    if (ts.isPropertyAccessExpression(target)) {
      if (shapeHooks.has(target.name.text)) report(target, target.name.text);
    } else if (ts.isElementAccessExpression(target)) {
      const name = keyName(target.argumentExpression);
      if (name && shapeHooks.has(name)) report(target, name);
    } else if (ts.isObjectLiteralExpression(target)) {
      for (const property of target.properties) {
        if (ts.isPropertyAssignment(property)) writes(property.initializer);
        else if (ts.isSpreadAssignment(property)) writes(property.expression);
      }
    } else if (ts.isArrayLiteralExpression(target)) {
      for (const element of target.elements)
        writes(ts.isSpreadElement(element) ? element.expression : element);
    }
    // A default value (`{ k: x.m = d }`) is itself an assignment that `visit` reaches.
  };
  const visit = (node: ts.Node) => {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
    )
      writes(node.left);
    else if (
      (ts.isForOfStatement(node) || ts.isForInStatement(node)) &&
      !ts.isVariableDeclarationList(node.initializer)
    )
      writes(node.initializer);
    else if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === 'Object' &&
      node.expression.name.text === 'assign'
    )
      for (const source of node.arguments.slice(1)) {
        if (!ts.isObjectLiteralExpression(source)) continue;
        for (const property of source.properties) {
          const name = property.name && keyName(property.name);
          if (name && shapeHooks.has(name)) report(property, name);
        }
      }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return problems;
}

test('nothing under src or the playthrough assigns the world shape members', () => {
  // The guard sees an assignment; a check that finds none in a known-bad snippet proves it works.
  expect(
    shapeHookAssignments('probe.ts', 'world.hitTest = pack.hitTest; w.displayWidth ??= f;'),
  ).toHaveLength(2);
  expect(shapeHookAssignments('probe.ts', 'const hitTest = 1; w.other = 2; w.hitTest(t)')).toEqual(
    [],
  );
  const flagged = (code: string) => shapeHookAssignments('probe.ts', code).length;
  // Every write form is seen: bracket, destructuring targets and Object.assign.
  expect(flagged("w['hitTest'] = f;")).toBe(1);
  expect(flagged('w[`hitPart`] ||= f;')).toBe(1);
  expect(flagged('({ a: w.hitTest } = src);')).toBe(1);
  expect(flagged("({ a: { b: w['displayWidth'] } } = src);")).toBe(1);
  expect(flagged('({ a: w.protectionRadius = d } = src);')).toBe(1);
  expect(flagged('({ ...w.hitTest } = src);')).toBe(1);
  expect(flagged('[w.hitTest, w.hitPart] = [f, g];')).toBe(2);
  expect(flagged('[...w.displayWidth] = [f];')).toBe(1);
  expect(flagged('for (w.hitTest of fns) {}')).toBe(1);
  expect(flagged('Object.assign(w, { hitTest: f });')).toBe(1);
  expect(flagged("Object.assign(w, { 'hitPart': f }, { [`displayWidth`]: g });")).toBe(2);
  expect(flagged('Object.assign(w, { hitTest });')).toBe(1);
  // Reads, locals and unrelated members are not writes.
  expect(flagged("w['hitTest'](t); const f = w['hitPart'];")).toBe(0);
  expect(flagged("w['other'] = f; w[name] = f;")).toBe(0);
  expect(flagged('({ hitTest } = src); [hitTest] = [f]; ({ hitTest: local } = src);')).toBe(0);
  expect(flagged('({ a: w.other } = src); [w.other] = [f]; for (const hitTest of fns) {}')).toBe(0);
  expect(flagged('Object.assign(w, { other: f }); Object.assign({ hitTest: f }, w);')).toBe(0);
  expect(flagged('Other.assign(w, { hitTest: f }); const o = { hitTest: f };')).toBe(0);
  const found: string[] = [];
  for (const directory of [src, join(root, 'tools', 'playthrough')]) {
    const files = (readdirSync(directory, { recursive: true }) as string[]).filter((name) =>
      /\.tsx?$/.test(name),
    );
    expect(files.length).toBeGreaterThan(0);
    for (const name of files) {
      const file = join(directory, name);
      found.push(
        ...shapeHookAssignments(file, readFileSync(file, 'utf8')).map((m) =>
          m.replace(`${root}/`, ''),
        ),
      );
    }
  }
  expect(found).toEqual([]);
});
