// Builds the prototype into out/site (add --serve to look at it on port 3188):
//   bun design/menu-lab/build.ts
import { cpSync, mkdirSync, readdirSync } from 'node:fs';

const here = import.meta.dir,
  site = `${here}/out/site`,
  photoreal = `${here}/../../public/photoreal`;
mkdirSync(`${site}/photoreal`, { recursive: true });
const built = await Bun.build({
  entrypoints: [`${here}/main.ts`],
  outdir: site,
  target: 'browser',
  minify: true,
});
if (!built.success) throw new Error(built.logs.join('\n'));
for (const file of ['index.html', 'style.css']) cpSync(`${here}/${file}`, `${site}/${file}`);
for (const file of readdirSync(photoreal))
  if (/^(reef-piece|arena-film)/.test(file))
    cpSync(`${photoreal}/${file}`, `${site}/photoreal/${file}`);
console.log('built', site);
if (process.argv.includes('--serve'))
  Bun.serve({
    port: 3188,
    fetch(request) {
      const path = new URL(request.url).pathname;
      return new Response(Bun.file(site + (path === '/' ? '/index.html' : path)));
    },
  });
