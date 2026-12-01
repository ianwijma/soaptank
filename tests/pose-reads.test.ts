import { expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import ts from 'typescript';

// The simulation creates and advances every pose; drawing, the browser services and the React
// components only read them. The guard parses each file (no type-check), so it cannot tell which
// object a receiver is: a method with a name no other object has is refused on every receiver,
// and the generic ones (`create`, `exit`, ...) only on a receiver named `poses`, as `world.poses`
// and the `poses` that components receive are.
const source = `${import.meta.dir}/../src`;
const folders = ['game/render', 'game/assets', 'components', 'game/services'];

/** The PoseStore methods that create, advance or drop poses. The reads are `partClip`, `phase`,
 * `statusClip`, `infectionClip`, `forcefieldRadius`, `forcefieldPartClip` and `size`. */
const unique = new Set([
  'advanceAttachments',
  'startForcefield',
  'startStatus',
  'startInfection',
  'releaseAllBut',
]);
const generic = new Set(['create', 'enter', 'exit', 'release', 'dispose']);

function member(node: ts.Node): string | undefined {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression))
    return node.argumentExpression.text;
  return undefined;
}
const isPoses = (text: string) => /(^|[.?!])poses$/.test(text.replace(/\s/g, ''));

export function poseWrites(file: string, text: string): string[] {
  const sourceFile = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const problems: string[] = [];
  const visit = (node: ts.Node) => {
    const report = (what: string) =>
      problems.push(
        `${file}:${sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1}: ${what}`,
      );
    const name = member(node);
    if (name && (unique.has(name) || generic.has(name))) {
      const receiver = (
        node as ts.PropertyAccessExpression | ts.ElementAccessExpression
      ).expression.getText(sourceFile);
      if (unique.has(name) || isPoses(receiver))
        report(`\`${receiver}.${name}\` changes the poses; only the simulation does`);
    }
    // Destructuring takes the method out of its object, so no receiver is left to check.
    if (ts.isBindingElement(node)) {
      const key = node.propertyName ?? node.name;
      const keyName = ts.isComputedPropertyName(key)
        ? ts.isStringLiteralLike(key.expression)
          ? key.expression.text
          : undefined
        : ts.isIdentifier(key) || ts.isStringLiteralLike(key)
          ? key.text
          : undefined;
      const declaration = node.parent.parent;
      const from =
        ts.isVariableDeclaration(declaration) && declaration.initializer
          ? declaration.initializer.getText(sourceFile)
          : '';
      if (keyName && (unique.has(keyName) || (generic.has(keyName) && isPoses(from))))
        report(`\`${node.getText(sourceFile)}\` takes a pose method out of its store`);
    }
    // A renderer or service that builds its own store would hold poses of its own.
    if (ts.isNewExpression(node) && node.expression.getText(sourceFile) === 'PoseStore')
      report('`new PoseStore`; the world owns the store');
    if (ts.isImportDeclaration(node) && node.importClause) {
      const clause = node.importClause;
      const named = clause.namedBindings;
      if (
        !clause.isTypeOnly &&
        named &&
        ts.isNamedImports(named) &&
        named.elements.some(
          (element) =>
            !element.isTypeOnly && (element.propertyName ?? element.name).text === 'PoseStore',
        )
      )
        report('`PoseStore` imported as a value; import the type');
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return problems;
}

test('the guard finds every way to create, advance or drop a pose', () => {
  for (const line of [
    'world.poses.create(tank);',
    'this.poses.exit(tank, 3);',
    'poses.enter(tank, 1);',
    "poses['create'](tank);",
    'world.poses.release(tank);',
    'poses?.dispose();',
    'world.poses.advanceAttachments(tank);',
    'anything.startForcefield(tank);',
    'const { create } = world.poses;',
    "const { ['exit']: leave } = poses;",
    'const { advanceAttachments } = world;',
    'const store = new PoseStore(art);',
    "import { PoseStore } from '../core/art/pose-store';",
    "import { type PoseStore, PoseStore as Store } from '../core/art/pose-store';",
  ])
    expect(poseWrites('components/x.tsx', line).length).toBeGreaterThan(0);
  for (const line of [
    'view.updatePose(poses.partClip(tank, part));',
    'const radius = world.poses.forcefieldRadius(tank);',
    'const frame = poses.phase(tank)?.frame;',
    'const count = world.poses.size;',
    'Object.create(null);',
    'process.exit(1);',
    'resource.release();',
    'const { partClip } = poses;',
    "import type { PoseStore } from '../core/art/pose-store';",
    "import { type PoseStore } from '../core/art/pose-store';",
  ])
    expect(poseWrites('components/x.tsx', line)).toEqual([]);
});

test('drawing, services and components only read the poses', () => {
  const found = folders.flatMap((folder) =>
    (readdirSync(`${source}/${folder}`, { recursive: true }) as string[])
      .filter((name) => /\.tsx?$/.test(name))
      .flatMap((name) =>
        poseWrites(`${folder}/${name}`, readFileSync(`${source}/${folder}/${name}`, 'utf8')),
      ),
  );
  expect(found).toEqual([]);
});
