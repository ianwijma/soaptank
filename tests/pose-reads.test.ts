import { expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import ts from 'typescript';
import type { ArtClipView } from '../src/game/core/art/art-clip';
import type { PoseReader } from '../src/game/core/art/pose-store';
import type { Tank, TankPart } from '../src/game/core/types';

// The simulation creates and advances every pose; drawing, the browser services and the React
// components only read them. Two things guarantee that, and neither covers everything.
//
// 1. The types. `World.poses` and the parameters of the renderer and the components are a
//    `PoseReader`, whose clips are an `ArtClipView`: neither has a call that creates, advances or
//    drops a pose, so such a call does not type-check there (`bun run check` runs tsc). The
//    `@ts-expect-error` lines below fail the type check if that ever stops being true. Types
//    do not stop a cast, `World.poseStore` (the writable store, for the simulation) or a
//    `new PoseStore`.
// 2. A syntax scan of `render`, `assets`, `components` and `services`. It parses each file (no
//    type-check), so it cannot tell which object a receiver is: a method with a name no other
//    object has is refused on every receiver, and the generic ones (`create`, `exit`, ...) only
//    on a receiver named `poses` or `poseStore`, or a variable assigned from one. Any use of
//    `poseStore`, a call that advances a clip the poses returned (`poses.partClip(..).advance(..)`,
//    or through a variable) and `new PoseStore` are refused. It does not follow a store through
//    a function's return value, a parameter or a property of another object.
const source = `${import.meta.dir}/../src`;
const folders = ['game/render', 'game/assets', 'components', 'game/services'];

/** Compile-time checks only: the function is never called, tsc is the test. */
export function readOnlyTypes(poses: PoseReader, tank: Tank, part: TankPart, clip: ArtClipView) {
  // @ts-expect-error a reader cannot create poses
  poses.create(tank);
  // @ts-expect-error a reader cannot advance poses
  poses.exit(tank, 1);
  // @ts-expect-error a reader cannot start a forcefield
  poses.startForcefield(tank);
  // @ts-expect-error a reader cannot drop poses
  poses.release(tank);
  // @ts-expect-error a clip a reader gets cannot advance
  poses.partClip(tank, part).advance(10);
  // @ts-expect-error nor a clip it already holds
  clip.advance(10);
  // @ts-expect-error nor go to a frame
  poses.statusClip(tank, 0).gotoAndPlay(3);
  // @ts-expect-error nor one of a clip's children
  poses.infectionClip(tank).children.get(1)?.clip.advance(1);
}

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
/** The reads that return a clip, and the calls on a clip that move it. */
const clipReads = new Set(['partClip', 'statusClip', 'infectionClip', 'forcefieldPartClip']);
const clipWrites = new Set([
  'advance',
  'start',
  'construct',
  'enterFrame',
  'runFrameScripts',
  'gotoAndPlay',
  'gotoAndStop',
  'play',
  'invalidate',
]);

function member(node: ts.Node): string | undefined {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression))
    return node.argumentExpression.text;
  return undefined;
}
const isPosesName = (text: string) => /(^|[.?!])(poses|poseStore)$/.test(text.replace(/\s/g, ''));

export function poseWrites(file: string, text: string): string[] {
  const sourceFile = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const problems: string[] = [];
  // Variables assigned from the store (`const store = world.poses`) and from one of its clips
  // (`const clip = poses.partClip(t, p)`), anywhere in the file.
  const stores = new Set<string>();
  const clips = new Set<string>();
  const isPoses = (text: string) => isPosesName(text) || stores.has(text.replace(/\s/g, ''));
  const isClip = (node: ts.Node): boolean => {
    if (ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node))
      return isClip(node.expression);
    if (ts.isIdentifier(node)) return clips.has(node.text);
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      return (
        ts.isPropertyAccessExpression(callee) &&
        clipReads.has(callee.name.text) &&
        isPoses(callee.expression.getText(sourceFile))
      );
    }
    return false;
  };
  const collect = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      // Two passes would catch an alias of an alias; one pass in source order is enough here.
      if (isPoses(node.initializer.getText(sourceFile))) stores.add(node.name.text);
      else if (isClip(node.initializer)) clips.add(node.name.text);
    }
    ts.forEachChild(node, collect);
  };
  collect(sourceFile);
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
    if (name === 'poseStore') report("`poseStore` is the simulation's; readers use `poses`");
    if (name && clipWrites.has(name)) {
      const receiver = (node as ts.PropertyAccessExpression | ts.ElementAccessExpression)
        .expression;
      if (isClip(receiver))
        report(`\`${receiver.getText(sourceFile)}.${name}\` moves a clip of the poses`);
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
      if (keyName === 'poseStore') report("`poseStore` is the simulation's; readers use `poses`");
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
    // The bypasses the second review found, and the same through the writable store.
    'const store = world.poses; store.create(tank);',
    'const store = world.poses;\nstore.exit(tank, 2);',
    'poses.partClip(tank, part).advance(10);',
    'world.poses?.statusClip(tank, 0)?.gotoAndPlay(2);',
    'const clip = poses.partClip(tank, part);\nclip.advance(10);',
    'const clip = world.poses.infectionClip(tank); clip.gotoAndStop(1);',
    'world.poseStore.create(tank);',
    'const store = world.poseStore;',
    'const { poseStore } = world;',
    'world.poseStore.partClip(tank, part);',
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
    'const store = world.poses; store.partClip(tank, part);',
    'const clip = poses.partClip(tank, part);\nview.updatePose(clip);\nconst age = clip.age;',
    'const clip = new ArtClip(1, source); clip.advance(3);', // A clip of its own, not the poses'.
    'other.advance(10);',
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
