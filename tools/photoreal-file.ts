/** Serves `public/photoreal/` to the development tools' own pages (Bun side). */
import { resolve, sep } from 'node:path';

const PHOTOREAL = resolve(import.meta.dir, '../public/photoreal');

/** A file of `public/photoreal/` (the loader's query is ignored); nothing outside the folder. */
export async function photorealFile(path: string, root = PHOTOREAL): Promise<Response> {
  let full: string;
  try {
    full = resolve(root, decodeURIComponent(path.slice('/photoreal/'.length)));
  } catch {
    return new Response('Not found', { status: 404 });
  }
  const file = Bun.file(full);
  if (!full.startsWith(resolve(root) + sep) || !(await file.exists()))
    return new Response('Not found', { status: 404 });
  const type = full.endsWith('.glb') ? 'model/gltf-binary' : file.type;
  return new Response(file, { headers: { 'content-type': type } });
}
