// Prints the HUD layout of a window as JSON: `bun e2e/helpers/layout-cli.ts <width> <height> <drawSize> <desktop|phone> [panelHeight]`.
// The specs run under Node, which cannot import the layout's JSON data; Bun can.
import { hudLayout } from '../../src/game/core/hud-layout';
import { windowView } from '../../src/game/core/view-geometry';

const [width, height, drawSize, kind, panelHeight = '0'] = process.argv.slice(2);
const layout = hudLayout(
  windowView({ width: Number(width), height: Number(height), drawSize: Number(drawSize) }),
  kind === 'phone' ? 'phone' : 'desktop',
  Number(panelHeight),
);
console.log(JSON.stringify(layout));
