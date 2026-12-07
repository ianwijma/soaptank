import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

export const REPO = resolve(import.meta.dir, '..', '..');

/** Every way a source file names another module: static, re-export, dynamic and `require`. */
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)(["'`])([^"'`]+)\1/g;
/** A dynamic import or require whose path is worked out at run time cannot be followed. */
const COMPUTED = /(?:\bimport|\brequire)\s*\(\s*(?!["'`])/;

export interface ImportGraph {
  /** Every source file reached, as a path from the repository root. */
  files: Set<string>;
  /** Every package or built-in module named (not relative, not the `@/` alias). */
  packages: Set<string>;
  /** Files that import something that could not be followed. */
  unfollowable: string[];
}

function resolveRelative(from: string, specifier: string): string | undefined {
  const base = specifier.startsWith('@/')
    ? join(REPO, 'src', specifier.slice(2))
    : resolve(dirname(from), specifier);
  for (const candidate of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    join(base, 'index.ts'),
    join(base, 'index.tsx'),
  ])
    if (/\.(tsx?|json)$/.test(candidate) && existsSync(candidate)) return candidate;
  return undefined;
}

/** Everything the entry file reaches through imports, following them through the game's code too. */
export function importGraph(entry: string): ImportGraph {
  const files = new Set<string>(),
    packages = new Set<string>(),
    unfollowable: string[] = [];
  const queue = [resolve(entry)];
  while (queue.length) {
    const file = queue.pop()!;
    const name = relative(REPO, file);
    if (files.has(name)) continue;
    files.add(name);
    if (file.endsWith('.json')) continue;
    const text = readFileSync(file, 'utf8');
    if (COMPUTED.test(text)) unfollowable.push(name);
    for (const [, , specifier] of text.matchAll(SPECIFIER)) {
      if (specifier.startsWith('.') || specifier.startsWith('@/')) {
        const next = resolveRelative(file, specifier);
        if (next) queue.push(next);
        else unfollowable.push(`${name} -> ${specifier}`);
      } else packages.add(specifier);
    }
  }
  return { files, packages, unfollowable };
}
