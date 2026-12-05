import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';

// The rules must give the same bits in every JavaScript engine. Math.sin, cos, atan2, hypot, pow and
// the like differ in the last bits between engines, so the rules use src/game/core/exact-math.ts.
// Only functions that every engine computes exactly (and constants) may be read from Math.
const root = resolve(import.meta.dir, '..');
const directories = ['simulation', 'core', 'data'].map((name) => join(root, 'src', 'game', name));
const allowed = new Set([
  'abs',
  'ceil',
  'floor',
  'round',
  'trunc',
  'sign',
  'min',
  'max',
  'sqrt',
  'fround',
  'imul',
  'clz32',
  'PI',
  'E',
  'SQRT2',
  'SQRT1_2',
  'LN2',
  'LN10',
  'LOG2E',
  'LOG10E',
]);

// Math.random is the only other member, and only inside a parameter default (`= Math.random` or
// `= (Math.random() * n) >>> 0`), where a caller can replace it. A seeded run always passes its own
// generator, so a rule never reads the engine's random numbers by itself.
const insideParameterDefault = (node: ts.Node) => {
  for (let child = node, parent = node.parent; parent; child = parent, parent = parent.parent) {
    if (ts.isParameter(parent)) return parent.initializer === child;
    if (ts.isBlock(parent) || ts.isSourceFile(parent)) return false;
  }
  return false;
};

function check(file: string, source: string): string[] {
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const problems: string[] = [];
  const report = (node: ts.Node, what: string) =>
    problems.push(
      `${file}:${sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1} ${what}`,
    );
  const visit = (node: ts.Node) => {
    // The specification lets engines approximate `**`, so a power is written as multiplication.
    if (
      ts.isBinaryExpression(node) &&
      (node.operatorToken.kind === ts.SyntaxKind.AsteriskAsteriskToken ||
        node.operatorToken.kind === ts.SyntaxKind.AsteriskAsteriskEqualsToken)
    )
      report(node.operatorToken, `uses the ${node.operatorToken.getText(sourceFile)} operator`);
    if (ts.isIdentifier(node) && node.text === 'Math') {
      const parent = node.parent;
      if (ts.isPropertyAccessExpression(parent) && parent.expression === node) {
        const name = parent.name.text;
        if (name === 'random') {
          if (!insideParameterDefault(parent))
            report(parent, 'uses Math.random outside a parameter default');
        } else if (!allowed.has(name)) report(parent, `uses Math.${name}`);
      } else if (ts.isElementAccessExpression(parent) && parent.expression === node) {
        const key = parent.argumentExpression;
        if (ts.isStringLiteralLike(key) && allowed.has(key.text)) return;
        report(parent, 'reads a Math member by a computed name');
      } else if (ts.isPropertyAccessExpression(parent) && parent.name === node) {
        report(parent, 'reaches Math through another object');
      } else if (
        (ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent)) &&
        parent.name === node
      ) {
        // A property that happens to be called Math.
      } else if (!ts.isTypeQueryNode(parent)) {
        report(node, 'aliases or passes Math itself (destructuring, assignment or argument)');
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return problems;
}

test('the rules call no engine-dependent Math function', () => {
  const found: string[] = [];
  for (const directory of directories) {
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

test('the scanner flags engine-dependent use and passes exact use', () => {
  const flagged = (code: string) => check('probe.ts', code).length;
  // Every engine-dependent function, called or only referenced.
  for (const name of [
    'sin',
    'cos',
    'tan',
    'asin',
    'acos',
    'atan',
    'atan2',
    'sinh',
    'cosh',
    'tanh',
    'asinh',
    'acosh',
    'atanh',
    'hypot',
    'pow',
    'exp',
    'expm1',
    'log',
    'log2',
    'log10',
    'log1p',
    'cbrt',
  ]) {
    expect(flagged(`const v = Math.${name}(x);`)).toBe(1);
    expect(flagged(`const f = Math.${name};`)).toBe(1);
  }
  expect(flagged('a = Math.cos(x) * Math.sin(x);')).toBe(2);
  // Aliasing, destructuring, computed names and indirect reach.
  expect(flagged('const { sin } = Math;')).toBe(1);
  expect(flagged('const { sin, cos } = Math;')).toBe(1);
  expect(flagged('const m = Math; m.sin(x);')).toBe(1);
  expect(flagged('use(Math);')).toBe(1);
  expect(flagged("Math['sin'](x);")).toBe(1);
  expect(flagged('Math[`cos`](x);')).toBe(1);
  expect(flagged('Math[name](x);')).toBe(1);
  expect(flagged('globalThis.Math.sin(x);')).toBe(1);
  expect(flagged('window.Math.hypot(x, y);')).toBe(1);
  expect(flagged('Math.sin.call(null, x);')).toBe(1);
  expect(flagged('Reflect.get(Math, "sin");')).toBe(1);
  // The exponent operators, plain and compound, with any exponent.
  expect(flagged('const a = x ** 2;')).toBe(1);
  expect(flagged('const a = distance ** 0.3;')).toBe(1);
  expect(flagged('const a = 2 ** -23;')).toBe(1);
  expect(flagged('const a = (x ** 2) + (y ** n);')).toBe(2);
  expect(flagged('x **= 2;')).toBe(1);
  expect(flagged('a.b **= c;')).toBe(1);
  expect(flagged('const a = x * x; const b = "x ** 2"; // x ** 2')).toBe(0);
  expect(flagged('const a = x * x * x; const b = `${y} ** 2`; x *= 2;')).toBe(0);
  // Math.random only as a parameter default.
  expect(flagged('class A { constructor(public r = (Math.random() * 9) >>> 0) {} }')).toBe(0);
  expect(flagged('function f(random: () => number = Math.random) {}')).toBe(0);
  expect(flagged('class B { constructor(private r: () => number = Math.random) {} }')).toBe(0);
  expect(flagged('const r = Math.random();')).toBe(1);
  expect(flagged('function f() { return Math.random; }')).toBe(1);
  expect(flagged('function f(x = 1) { return Math.random(); }')).toBe(1);
  expect(flagged('const r = (a = 1) => a + Math.random();')).toBe(1);
  expect(flagged('function f(g = () => Math.random()) {}')).toBe(0);
  // Exact functions and constants are fine, and so are words in strings and comments.
  expect(
    flagged(`
      // Math.sin is not called here, and "Math.cos" is only text.
      const a = Math.sqrt(Math.abs(x)) + Math.floor(y) + Math.round(z) + Math.trunc(w);
      const b = Math.min(1, Math.max(2, Math.ceil(q))) * Math.sign(r) + Math.fround(s);
      const c = Math.imul(a, b) + Math.clz32(a) + Math.PI + Math.E + Math.SQRT2 + Math.SQRT1_2;
      const d = Math.LN2 + Math.LN10 + Math.LOG2E + Math.LOG10E + Math["floor"](c);
      const e = "Math.sin(x)" + \`Math.hypot\`;
    `),
  ).toBe(0);
  expect(flagged('const sin = exactMath.sin(x); const hypot = (a, b) => a + b;')).toBe(0);
  expect(flagged('type T = typeof Math; const o = { Math: 1 };')).toBe(0);
});
