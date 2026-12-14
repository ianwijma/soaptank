import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

// The icons the manifest names, as static files at stable addresses. Any other name is not found.
// They are made by `bun tools/app-icons.ts`.
const ICONS = new Set(['soaptank-192.png', 'soaptank-512.png', 'soaptank-maskable-512.png']);

export const dynamic = 'force-static';
export const dynamicParams = false;

export function generateStaticParams() {
  return [...ICONS].map((file) => ({ file }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  if (!ICONS.has(file)) return new Response('Not found', { status: 404 });
  const bytes = await readFile(join(process.cwd(), 'src/app/icons', file));
  return new Response(new Uint8Array(bytes), { headers: { 'Content-Type': 'image/png' } });
}
