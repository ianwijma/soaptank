import { appIcon, type IconShape } from '../../app-icon';

// The icons the manifest names, as static files at stable addresses. Any other name is not found.
const ICONS: Record<string, { size: number; shape: IconShape }> = {
  'icon-192.png': { size: 192, shape: 'rounded' },
  'icon-512.png': { size: 512, shape: 'rounded' },
  'maskable-512.png': { size: 512, shape: 'maskable' },
};

export const dynamic = 'force-static';
export const dynamicParams = false;

export function generateStaticParams() {
  return Object.keys(ICONS).map((file) => ({ file }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { size, shape } = ICONS[(await params).file];
  return appIcon(size, shape);
}
