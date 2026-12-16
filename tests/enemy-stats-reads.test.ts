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
  'src/game/simulation/checkpoint.ts': 'copies the stored fields of a design into a checkpoint',
  'src/game/core/feedback-checkpoint.ts':
    'copies the stored fields of a design into the diagnostics file (an allowlist, no author)',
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

const compilerOptions = () => {
  const config = ts.getParsedCommandLineOfConfigFile(join(root, 'tsconfig.json'), {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: () => {},
  } as never)!;
  return { ...config.options, incremental: false, noEmit: true };
};

function storedStatReads() {
  const files = sourceFiles(join(root, 'src'));
  return readsIn(ts.createProgram(files, compilerOptions()), new Set(files));
}

/** The reads in the listed files of a program, found through its type checker. */
function readsIn(program: ts.Program, files: ReadonlySet<string>) {
  const checker = program.getTypeChecker();
  const reads: { file: string; line: number; text: string }[] = [];
  for (const sf of program.getSourceFiles()) {
    if (!files.has(sf.fileName)) continue;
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
        // Every object destructuring pattern, wherever it is: a variable, a typed or untyped
        // parameter (function, arrow, method, callback), or nested inside another pattern. The
        // type of the pattern is the type of the value it takes apart.
        ts.isObjectBindingPattern(node) &&
        node.elements.some(
          (element) =>
            !element.dotDotDotToken &&
            STAT_NAMES.has((element.propertyName ?? element.name).getText().replace(/['"]/g, '')),
        ) &&
        isDesign(checker, node)
      )
        found(node);
      else if (
        // `({ reward } = design)`: a destructuring assignment.
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isObjectLiteralExpression(node.left) &&
        node.left.properties.some(
          (property) =>
            (ts.isShorthandPropertyAssignment(property) || ts.isPropertyAssignment(property)) &&
            STAT_NAMES.has(property.name.getText().replace(/['"]/g, '')),
        ) &&
        isDesign(checker, node.right)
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

test('the scan sees destructuring of stored numbers: variables, parameters, nested, assigned', () => {
  // A virtual file in `src`, checked with the same type checker. Each line says what it is; the
  // reads must be found on exactly the lines marked READ, and nowhere else.
  const probe = join(root, 'src', '__stored_stat_probe__.ts');
  const source = [
    "import type { TankDesign } from './game/core/types';",
    'declare const design: TankDesign;',
    'declare const designs: TankDesign[];',
    'export function payout({ reward }: TankDesign) { return reward; } // READ typed parameter',
    'export const speedOf = ({ speed }: TankDesign) => speed; // READ typed arrow parameter',
    'export const lives = designs.map(({ life }) => life); // READ untyped callback parameter',
    'export const renamed = designs.map(({ reward: r }) => r); // READ renamed in a parameter',
    'export function nested({ design: { difficulty } }: { design: TankDesign }) { return difficulty; } // READ nested pattern',
    'export const deep = ({ a: { b: { life } } }: { a: { b: TankDesign } }) => life; // READ deeply nested',
    "export const quoted = ({ 'speed': s }: TankDesign) => s; // READ quoted key",
    'export const { life: variableLife } = design; // READ variable',
    'export let assigned = 0;',
    '({ reward: assigned } = design); // READ destructuring assignment',
    "({ 'reward': assigned } = design); // READ destructuring assignment with a quoted key",
    'export class Holder { method({ difficulty }: TankDesign) { return difficulty; } } // READ method parameter',
    'export function fine({ name, parts }: TankDesign) { return [name, parts]; } // fine: no stored number',
    'export function other({ reward, life }: { reward: number; life: number }) { return reward + life; } // fine: not a design',
    'export function rest({ ...everything }: TankDesign) { return everything; } // fine: no named stat',
  ];
  const options = compilerOptions();
  const host = ts.createCompilerHost(options);
  const original = host.getSourceFile.bind(host);
  host.getSourceFile = (name, languageVersion, ...rest) =>
    name === probe
      ? ts.createSourceFile(name, source.join('\n'), languageVersion, true)
      : original(name, languageVersion, ...rest);
  const reads = readsIn(ts.createProgram([probe], options, host), new Set([probe]));
  const marked = source.flatMap((line, index) => (line.includes('// READ') ? [index + 1] : []));
  expect(marked).toHaveLength(11);
  expect(reads.map((read) => read.line).sort((a, b) => a - b)).toEqual(marked);
}, 60_000);
