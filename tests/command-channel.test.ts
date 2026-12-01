import { expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import ts from 'typescript';

// The browser changes rule state through World.command only, so that a step's record is whole.
// The guard parses each file (no type-check), so it cannot tell which object a receiver is:
// it refuses these names on every receiver, and the allow-list below names the exceptions.
const source = `${import.meta.dir}/../src`;
const folders = ['components', 'game/services'];

// Methods that a World has and that are now commands (`World.command`).
const mutators = new Set([
  'pause',
  'resume',
  'cycleMap',
  'cycleLock',
  'stopPrimaryFire',
  'getOffers',
  'placeUpgrade',
  'selectUpgrade',
  'editPlayer',
  'finishUpgrade',
  'closeSecondaryHelp',
  'continueAfterWin',
]);
// State a rule reads, which only commands may write.
const guarded = new Set(['offers', 'avatarLibrary', 'secondaryHelpSeen']);
// Array and object methods that change their receiver.
const mutating = new Set([
  'push',
  'pop',
  'shift',
  'unshift',
  'splice',
  'sort',
  'reverse',
  'fill',
  'copyWithin',
  'set',
  'add',
  'delete',
  'clear',
]);

/** Receivers that are not a World, by file and the receiver's text. */
const allowed: { file: string; receiver: string; why: string }[] = [
  {
    file: 'components/game-viewport.tsx',
    receiver: 'stage.background',
    why: 'the menu background animation (StageRuntime), not the World',
  },
  {
    file: 'components/settings-panel.tsx',
    receiver: 'SETTINGS_SCREEN',
    why: 'layout data for the pause screen, whose key happens to be named pause',
  },
  ...['audio', 'this.music', 'channel', 'a'].map((receiver) => ({
    file: 'game/services/audio.ts',
    receiver,
    why: 'HTMLAudioElement.pause, not the World',
  })),
];

/** The name a member access reads, if it is a plain one (`x.name`, `x['name']`). */
const memberName = (node: ts.Node): string | undefined => {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression))
    return node.argumentExpression.text;
  return undefined;
};

/** The member names along an expression (`a.offers[0].parts` gives parts, offers), not a call. */
const names = (node: ts.Expression): string[] => {
  const found: string[] = [];
  let current: ts.Expression = node;
  for (;;) {
    const name = memberName(current);
    if (name) found.push(name);
    if (ts.isPropertyAccessExpression(current) || ts.isElementAccessExpression(current))
      current = current.expression;
    else if (
      ts.isParenthesizedExpression(current) ||
      ts.isNonNullExpression(current) ||
      ts.isAsExpression(current) ||
      ts.isSatisfiesExpression(current) ||
      ts.isTypeAssertionExpression(current)
    )
      current = current.expression;
    else return found;
  }
};

/** Everything an assignment writes to: the targets of `=`, compound forms and destructuring. */
function targetsOf(node: ts.Expression): ts.Expression[] {
  if (ts.isObjectLiteralExpression(node))
    return node.properties.flatMap((property) =>
      ts.isPropertyAssignment(property)
        ? targetsOf(property.initializer)
        : ts.isShorthandPropertyAssignment(property)
          ? [property.name]
          : ts.isSpreadAssignment(property)
            ? targetsOf(property.expression)
            : [],
    );
  if (ts.isArrayLiteralExpression(node))
    return node.elements.flatMap((element) =>
      ts.isSpreadElement(element) ? targetsOf(element.expression) : targetsOf(element),
    );
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken)
    return targetsOf(node.left);
  return [node];
}

function check(file: string, text: string, exceptions = allowed): string[] {
  const sourceFile = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const problems: string[] = [];
  const report = (node: ts.Node, what: string) =>
    problems.push(
      `${file}:${sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1}: ${what}`,
    );
  const writes = (target: ts.Expression, node: ts.Node, how: string) => {
    for (const name of names(target))
      if (guarded.has(name)) report(node, `${how} \`${name}\`; send a command instead`);
  };
  const visit = (node: ts.Node) => {
    // A mutator named on any receiver: a call, a reference handed on, or a destructured name.
    const name = memberName(node);
    if (name && mutators.has(name)) {
      const receiver = (node as ts.PropertyAccessExpression).expression.getText(sourceFile);
      if (!exceptions.some((entry) => entry.file === file && entry.receiver === receiver))
        report(node, `\`${receiver}.${name}\` changes the World; send a command instead`);
    }
    if (ts.isBindingElement(node)) {
      const key = node.propertyName ?? node.name;
      if (ts.isIdentifier(key) && mutators.has(key.text))
        report(node, `\`${node.getText(sourceFile)}\` takes a World mutator out of its object`);
    }
    // Writes to the guarded properties, whatever the receiver.
    if (ts.isBinaryExpression(node)) {
      const kind = node.operatorToken.kind;
      if (kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment)
        for (const target of targetsOf(node.left)) writes(target, node, 'assigns to');
    } else if (
      (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
      (node.operator === ts.SyntaxKind.PlusPlusToken ||
        node.operator === ts.SyntaxKind.MinusMinusToken)
    )
      writes(node.operand, node, 'changes');
    else if (ts.isDeleteExpression(node)) writes(node.expression, node, 'deletes');
    else if (
      (ts.isForOfStatement(node) || ts.isForInStatement(node)) &&
      ts.isExpression(node.initializer)
    )
      for (const target of targetsOf(node.initializer)) writes(target, node, 'assigns to');
    else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const method = memberName(callee);
      if (method && mutating.has(method))
        writes((callee as ts.PropertyAccessExpression).expression, node, `calls ${method} on`);
      // Object.assign(target, ...) and friends write to their first argument.
      if (
        ts.isPropertyAccessExpression(callee) &&
        ts.isIdentifier(callee.expression) &&
        callee.expression.text === 'Object' &&
        /^(assign|defineProperty|defineProperties|setPrototypeOf)$/.test(callee.name.text) &&
        node.arguments[0]
      )
        writes(node.arguments[0], node, `calls Object.${callee.name.text} on`);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return problems;
}

test('the scan recognizes a bypass', () => {
  for (const line of [
    'world.pause();',
    'context.world?.resume();',
    'w.pause();',
    "world['pause']();",
    "w?.['resume']();",
    'this.props.game.cycleMap();',
    'target.finishUpgrade();',
    'const stop = world.stopPrimaryFire;',
    'const { pause } = world;',
    'world.offers = [];',
    'world.offers.push(design);',
    'world.offers.splice(0, 1);',
    'world.offers.length = 0;',
    'world.offers[0] = design;',
    'world.offers[0].parts.push(part);',
    "world['offers'] = [];",
    'world.avatarLibrary = [];',
    'world.avatarLibrary.sort();',
    'next.secondaryHelpSeen = true;',
    'next.secondaryHelpSeen ||= true;',
    '[world.offers] = [[]];',
    '({ offers: world.offers } = other);',
    'delete world.offers;',
    'Object.assign(world.offers[0], { name: "x" });',
    'for (world.offers of lists) {}',
  ])
    expect(check('components/x.tsx', line)).not.toEqual([]);
  for (const line of [
    "world.command({ type: 'pause' });",
    'stage.background.stop();',
    'menu.setupOffers(classId, world.offers);',
    'const offers = world.offers.map((tank) => tank.id);',
    'const first = world.offers[0];',
    'const own = [...world.avatarLibrary];',
    'if (world.secondaryHelpSeen) return;',
    'const loaded = { ...profile, secondaryHelpSeen: true, offers: [] };',
    'audio.playEvents(world.drainEvents());',
  ])
    expect(check('components/x.tsx', line)).toEqual([]);
});

test('the scan allows only the listed receivers', () => {
  expect(check('components/game-viewport.tsx', 'stage.background.resume();')).toEqual([]);
  expect(check('components/game-shell.tsx', 'stage.background.resume();')).not.toEqual([]);
  expect(check('components/game-viewport.tsx', 'world.resume();')).not.toEqual([]);
});

test('components and services reach the World through commands', () => {
  const found = folders.flatMap((folder) =>
    (readdirSync(`${source}/${folder}`, { recursive: true }) as string[])
      .filter((name) => /\.tsx?$/.test(name))
      .flatMap((name) =>
        check(`${folder}/${name}`, readFileSync(`${source}/${folder}/${name}`, 'utf8')),
      ),
  );
  expect(found).toEqual([]);
});

// The artwork-only frame is part of the record, so the World's artwork pass is reached only
// through `World.artworkFrame` (tests may still call `advanceArtwork` on a World directly).
// Only the simulation passes the pass on, and only these (file, receiver expression) pairs do:
// the World to its own parts, and the actor playback loop to each registered playback.
const passes: { file: string; receiver: string }[] = [
  { file: 'game/simulation/world.ts', receiver: 'this' },
  { file: 'game/simulation/world.ts', receiver: 'this.pickupDisplays' },
  { file: 'game/simulation/world.ts', receiver: 'this.fieldDisplays' },
  { file: 'game/simulation/world.ts', receiver: 'this.effectEngine' },
  { file: 'game/simulation/world.ts', receiver: 'this.actorArtwork' },
  { file: 'game/core/actor-artwork.ts', receiver: 'playback' },
  { file: 'game/core/art/part-playback.ts', receiver: 'this' },
];

function artworkCalls(file: string, text: string): string[] {
  const sourceFile = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const problems: string[] = [];
  const visit = (node: ts.Node) => {
    const line = () => sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
    if (memberName(node) === 'advanceArtwork') {
      const receiver = (node as ts.PropertyAccessExpression).expression.getText(sourceFile);
      if (!passes.some((entry) => entry.file === file && entry.receiver === receiver))
        problems.push(`${file}:${line()}: \`${receiver}.advanceArtwork\`; use World.artworkFrame`);
    }
    // Destructuring takes the pass out of its object, so no receiver is left to check.
    if (ts.isBindingElement(node)) {
      const key = node.propertyName ?? node.name;
      const text = ts.isComputedPropertyName(key) ? key.expression : key;
      if (ts.isIdentifier(text) || ts.isStringLiteralLike(text))
        if (text.text === 'advanceArtwork')
          problems.push(
            `${file}:${line()}: \`${node.getText(sourceFile)}\` takes the artwork pass out`,
          );
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return problems;
}

test('nothing under src runs the World artwork pass except as an artwork frame', () => {
  for (const line of [
    'world.advanceArtwork();',
    "w['advanceArtwork']();",
    'this.world.advanceArtwork();',
    'const pass = world?.advanceArtwork;',
    'this.game.advanceArtwork();',
    'const { advanceArtwork } = world;',
    'const { advanceArtwork: pass } = this.game;',
    "const { ['advanceArtwork']: pass } = world;",
  ])
    expect(artworkCalls('components/x.tsx', line).length).toBe(1);
  // The allow-list is by file: the same receiver elsewhere is a violation.
  expect(artworkCalls('components/x.tsx', 'this.actorArtwork.advanceArtwork();').length).toBe(1);
  expect(artworkCalls('game/simulation/world.ts', 'this.game.advanceArtwork();').length).toBe(1);
  expect(artworkCalls('game/simulation/world.ts', 'this.actorArtwork.advanceArtwork();')).toEqual(
    [],
  );
  for (const entry of passes)
    expect(readFileSync(`${source}/${entry.file}`, 'utf8')).toContain(
      `${entry.receiver}.advanceArtwork`,
    );
  const found = (readdirSync(source, { recursive: true }) as string[])
    .filter((name) => /\.tsx?$/.test(name))
    .flatMap((name) => artworkCalls(name, readFileSync(`${source}/${name}`, 'utf8')));
  expect(found).toEqual([]);
});

test('every allow-list entry is still used', () => {
  for (const entry of allowed) {
    const text = readFileSync(`${source}/${entry.file}`, 'utf8');
    // Without the allow-list the scan reports it; an entry nothing needs is removed.
    const reported = check(entry.file, text, []).filter((problem) =>
      problem.includes(`\`${entry.receiver}.`),
    );
    expect(reported).not.toEqual([]);
    expect(entry.why.length).toBeGreaterThan(0);
  }
});
