import { expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

// An enemy's life, speed, turn rate, reward and difficulty come from its build (`playStats` in
// `src/game/simulation/play-stats.ts`); the numbers stored on a design are never read for an
// enemy. This is a scan with types: it finds every read of `life`, `reward`, `speed` or
// `difficulty` on a value whose type is `TankDesign` (a property access, an element access with a
// literal name, or a destructuring) in `src`, and fails for any file not listed below. A listed
// file may read the stored numbers for the reason given, none of them an enemy's stats in play:
// a new file that does must go through `playStats`, or be listed here with its reason.
//
// What it does not see: a `TankDesign` cast to another type, a name built at run time, a read
// from the JSON tables directly (`tanks.json`) and a `Pick<TankDesign, ...>` that is not named
// `TankDesign`. `Tank.life`, `Tank.maxLife`, `Tank.reward` are the instance's own numbers and
// are not designs.

const STAT_NAMES = new Set(['life', 'reward', 'speed', 'difficulty']);
const ALLOWED: Record<string, string> = {
  'src/game/simulation/play-stats.ts':
    'the one place: the stored numbers of a boss, an ally and the player',
  'src/game/simulation/tank.ts':
    'the starting life and reward of the player and of an ally (an enemy reads playStats)',
  'src/game/core/tank-identity.ts':
    'the roster identity of a design, which includes its stored fields',
  'src/game/data/catalog.ts':
    '`difficulty()`: the formula for the stored `difficulty` field of a saved or decoded design',
  'src/game/core/profile-validation.ts': 'validates the stored fields of a saved design',
  'src/game/services/tank-code-encrypted.ts': 'reads and writes the stored fields of a tank code',
};

const root = join(import.meta.dir, '..');
function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

function isDesign(checker: ts.TypeChecker, node: ts.Node) {
  const type = checker.getTypeAtLocation(node);
  return [type, ...(type.isUnion() ? type.types : [])].some(
    (part) => (part.aliasSymbol ?? part.symbol)?.name === 'TankDesign',
  );
}

function storedStatReads() {
  const files = sourceFiles(join(root, 'src'));
  const config = ts.getParsedCommandLineOfConfigFile(join(root, 'tsconfig.json'), {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: () => {},
  } as never)!;
  const program = ts.createProgram(files, { ...config.options, incremental: false, noEmit: true });
  const checker = program.getTypeChecker();
  const reads: { file: string; line: number; text: string }[] = [];
  for (const sf of program.getSourceFiles()) {
    if (!files.includes(sf.fileName)) continue;
    const found = (node: ts.Node) =>
      reads.push({
        file: relative(root, sf.fileName),
        line: sf.getLineAndCharacterOfPosition(node.getStart()).line + 1,
        text: node.getText(),
      });
    const visit = (node: ts.Node) => {
      if (
        ts.isPropertyAccessExpression(node) &&
        STAT_NAMES.has(node.name.text) &&
        isDesign(checker, node.expression)
      )
        found(node);
      else if (
        ts.isElementAccessExpression(node) &&
        ts.isStringLiteralLike(node.argumentExpression) &&
        STAT_NAMES.has(node.argumentExpression.text) &&
        isDesign(checker, node.expression)
      )
        found(node);
      else if (
        ts.isVariableDeclaration(node) &&
        ts.isObjectBindingPattern(node.name) &&
        node.initializer &&
        isDesign(checker, node.initializer) &&
        node.name.elements.some((element) =>
          STAT_NAMES.has((element.propertyName ?? element.name).getText()),
        )
      )
        found(node);
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return reads;
}

test('nothing outside the listed files reads a design`s stored life, reward, speed or difficulty', () => {
  const reads = storedStatReads();
  const unlisted = reads.filter((read) => !(read.file in ALLOWED));
  expect(unlisted).toEqual([]);
  // The scan finds what it should: every listed file has a read, so a list entry that no longer
  // reads anything is removed, and the scan is proven to see through the types.
  const files = new Set(reads.map((read) => read.file));
  expect([...Object.keys(ALLOWED)].filter((file) => !files.has(file))).toEqual([]);
}, 60_000);
