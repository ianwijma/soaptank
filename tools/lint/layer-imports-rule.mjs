// ESLint rule: imports between the layers in docs/architecture.md ("Three layers").
// It resolves every module specifier to a path first, so `./../render/x` and
// `../services/../core/types` are judged by where they really point, not by their text.
//
// Option: { rows: [{ from: [folder, ...], forbidFolders: [folder, ...], forbidPackages: [name, ...] }] }
// Folders are repo-relative, e.g. `src/game/render`. The `@/` alias maps to `src/`.
import { isAbsolute, relative, resolve, sep } from 'node:path';

const toPosix = (path) => path.split(sep).join('/');
const inFolder = (path, folder) => path === folder || path.startsWith(`${folder}/`);

// The string a node imports from, or undefined when it is not a plain string.
function literalText(node) {
  if (!node) return undefined;
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (
    node.type === 'TemplateLiteral' &&
    node.expressions.length === 0 &&
    node.quasis.length === 1
  ) {
    return node.quasis[0].value.cooked ?? undefined;
  }
  return undefined;
}

export const layerImportsRule = {
  meta: {
    type: 'problem',
    schema: [{ type: 'object' }],
    messages: {
      folder:
        'A file in {{from}} must not import {{to}} ("{{specifier}}"): see "Three layers" in docs/architecture.md.',
      computed:
        'A file in {{from}} must import by a fixed path, so the layer rule can check it: see "Three layers" in docs/architecture.md.',
      pkg: 'A file in {{from}} must not import the package {{to}} ("{{specifier}}"): see "Three layers" in docs/architecture.md.',
    },
  },
  create(context) {
    const root = context.cwd;
    const file = toPosix(relative(root, context.filename));
    const rows = (context.options[0]?.rows ?? []).filter((row) =>
      row.from.some((folder) => inFolder(file, folder)),
    );
    if (rows.length === 0) return {};
    const from = rows[0].from.find((folder) => inFolder(file, folder)) ?? file;

    const check = (node, specifier) => {
      if (specifier === undefined) return;
      let target;
      if (specifier.startsWith('.')) {
        target = toPosix(relative(root, resolve(root, file, '..', specifier)));
      } else if (specifier.startsWith('@/')) {
        // `@//x` still means `src/x` to TypeScript, so extra slashes are dropped.
        target = toPosix(
          relative(root, resolve(root, 'src', specifier.slice(2).replace(/^\/+/, ''))),
        );
      } else if (isAbsolute(specifier)) {
        target = toPosix(relative(root, specifier));
      }
      for (const row of rows) {
        if (target !== undefined) {
          const hit = row.forbidFolders?.find((folder) => inFolder(target, folder));
          if (hit) {
            context.report({ node, messageId: 'folder', data: { from, to: hit, specifier } });
          }
        } else {
          const hit = row.forbidPackages?.find(
            (name) => specifier === name || specifier.startsWith(`${name}/`),
          );
          if (hit) context.report({ node, messageId: 'pkg', data: { from, to: hit, specifier } });
        }
      }
    };

    // A load whose path is worked out at run time cannot be judged, so it is not allowed here.
    const checkLoad = (node, argument) => {
      const specifier = literalText(argument);
      if (specifier === undefined) context.report({ node, messageId: 'computed', data: { from } });
      else check(node, specifier);
    };

    return {
      ImportDeclaration: (node) => check(node.source, literalText(node.source)),
      ExportNamedDeclaration: (node) => node.source && check(node.source, literalText(node.source)),
      ExportAllDeclaration: (node) => check(node.source, literalText(node.source)),
      ImportExpression: (node) => checkLoad(node, node.source),
      CallExpression: (node) => {
        if (node.callee.type === 'Identifier' && node.callee.name === 'require') {
          checkLoad(node, node.arguments[0]);
        }
      },
      // `import x = require('y')`
      TSImportEqualsDeclaration: (node) => {
        if (node.moduleReference.type === 'TSExternalModuleReference') {
          check(node, literalText(node.moduleReference.expression));
        }
      },
      // `typeof import('x')` and `import('x').T`: the parser's shape differs by version.
      TSImportType: (node) => {
        const arg = node.source ?? node.argument;
        const inner = arg?.type === 'TSLiteralType' ? arg.literal : arg;
        check(node, literalText(inner));
      },
    };
  },
};

export default { rules: { 'layer-imports': layerImportsRule } };
