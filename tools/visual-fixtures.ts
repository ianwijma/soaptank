/** Development-only visual QA server. No fixture routes or hooks enter the Next.js build. */
import { resolve, sep } from 'node:path';

const build = await Bun.build({
  entrypoints: ['tools/fixtures/browser.ts'],
  target: 'browser',
  minify: true,
});
if (!build.success) throw new AggregateError(build.logs, 'Could not build visual fixtures');
const bundle = await build.outputs[0].text();
// The page's own styles, and those of the UI kit (whose parts never stop growing without them).
const cssBuild = await Bun.build({
  entrypoints: [
    'src/app/globals.css',
    'src/components/kit/kit.css',
    'src/components/settings-screen.css',
  ],
  target: 'browser',
  minify: true,
});
if (!cssBuild.success)
  throw new AggregateError(cssBuild.logs, 'Could not build shared game styles');
const css = (await Promise.all(cssBuild.outputs.map((file) => file.text()))).join('\n');
// The empty icon stops the browser asking for /favicon.ico: the 404 reached the console of whichever
// fixture test came first in a browser, and failed it.
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Soap Tank visual fixtures</title><link rel="icon" href="data:,">
<link rel="stylesheet" href="/game.css">
<style>body{margin:30px;background:#0b2029;color:#d5f3fa;font:14px Arial}main{width:550px;margin:auto}h1{font-size:20px}main>label{display:block;margin:12px 0}main>button,main>label select,#pause-flow-controls button{font:inherit;padding:6px;background:#234553;color:white;border:1px solid #7096a4}#stage{width:550px;height:450px;margin:20px 0;background:#0b3c5a}canvas{width:550px;height:450px}output{display:block;line-height:1.6}main>p{color:#a2c5d2}#stage{position:relative}.modal-scrim{position:absolute;inset:0;backdrop-filter:blur(3px)}.stage-dialog{position:absolute;inset:0;width:550px;height:450px;overflow:hidden}.dialog-heading,.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}.win-screen img{max-width:none}.win-screen-button:focus-visible{outline:1px solid white}.main-stage{position:relative;width:550px;height:450px}.main-flashes{position:absolute;left:-40px;top:-40px;width:630px;height:530px;z-index:30;pointer-events:none}.game-canvas{position:absolute;inset:0;outline:0;touch-action:none}.game-canvas canvas{display:block;width:550px!important;height:450px!important}</style>
<main><h1>Soap Tank visual fixtures</h1><p>Deterministic simulation snapshots.</p>
<button id="start">Start</button><label>Fixture <select id="fixture"><option value="svg-masks">SVG mask geometry</option><option value="hotkey-input">Hotkey input</option><option value="main-menu">Main menu intro and transitions</option><option value="world-light">Main background at a world light</option><option value="pause-flow">Retained pause and Info transition</option><option value="playthrough">Complete control-only playthrough</option><option value="server-stats">Tank stats as the backend calculates them</option><option value="recorded-run">Stored run replayed in this browser</option><option value="recorded-run-tampered">Stored run with one changed fingerprint</option><option value="homing-projectiles">Homing projectile motion and contact</option><option value="orbital-width">Live orbital width and status poses</option><option value="aim-contracts">Aim flags and Spike contacts</option><option value="weapon-targets">Mounted weapon targeting</option><option value="healer-targets">Healer targeting and error frames</option><option value="audio-windows">Sound sample windows</option><option value="actor-artwork">Retained actor artwork clocks</option><option value="lower-effect-paint">Lower effect mask paint</option><option value="under-avatar-paint">Under-avatar paint controls</option><option value="actor-render-ownership">Actor renderer ownership</option><option value="npc-deactivation">NPC final callbacks and boundary sounds</option><option value="healer-lifecycle">Healer data and beam lifetimes</option><option value="actor-behaviors">Live actor behaviors</option><option value="phasing-clock">Phasing behavior clock</option><option value="healing" selected>Healing beam</option><option value="win-screen">Win screen</option><option value="shape-contact">Geometric contact and attached artwork</option><option value="degradation">Body damage and healing</option><option value="beam-contracts">Beam raw candidates and contact</option><option value="beam-look">Beam look: core, sheath, splash</option><option value="hit-effect">Hit effect: contact, squash, blow-off, pop ring</option><option value="crossing-nested">Retained nested crossing</option><option value="crossing-combat">Active crossing populations</option><option value="pickup-ownership">Pickup display ownership</option><option value="pickups">Pickup collision and collection</option><option value="dewdrop-atlas">Dewdrop atlas against the mock</option><option value="dewdrop-tanks">Tanks in the Dewdrop look at three lights</option><option value="projectiles">Normal shots in the Dewdrop look</option><option value="heavy-shot">Heavy shot: wobble, trail, burst per cause</option><option value="perf-tanks">Ten tier 8 tanks live, for the bench</option><option value="seeker-mines">Seeker-mine contact and clocks</option><option value="projectile-order">Projectile contact order</option><option value="glows">Authored glow filters and color transforms</option><option value="field-disc">Field disc against its picture</option><option value="collapse">Apocalypse collapse and isolated erase</option><option value="main-effects">Main shake and flash controller</option><option value="screen-effects">Ink and collapse screen effects</option><option value="turret-protection">Turret protection lifecycle</option><option value="shield-ownership">Independent shield mounts</option><option value="forcefield-order">Forcefield child order and retained shield film</option><option value="forcefield-lifecycle">Forcefield cleanup and reconstruction</option><option value="mounted-art">Mounted Massive Cannon charges</option><option value="tank-art">Tank art clocks and protection sizing</option><option value="bubble-buster">Bubble Buster and deflected walls</option><option value="body-motion">All20 animated body parts</option><option value="part-motion">All31 animated weapon and behavior references</option><option value="parts">Gun and behavior silhouettes and layouts</option><option value="artwork">Weapon colors, projectile sizes and shoot-down contact</option><option value="projectile-clocks">Whip, Grow and Flak clocks</option><option value="special-projectiles">Starburst, Spinner, Repulsor, Sapper and Converter</option><option value="effect-ownership">Physical effect ownership</option><option value="combat-effects">Combat effects and rocket trails</option><option value="player-clocks">Player input and timer clocks</option><option value="tactical-hud">Radar, enemy health and ally health rings</option><option value="hud-layout">HUD layout in any view size</option><option value="hud-glass">Pixi HUD glass capsules at a world light</option></select></label><div id="stage"></div><output id="status" aria-live="polite">Not started</output></main><script type="module" src="/fixture.js"></script></html>`;
const PHOTOREAL = resolve(import.meta.dir, '../public/photoreal');
/** A file of `public/photoreal/` (the loader's query is ignored); nothing outside the folder. */
async function photorealFile(path: string): Promise<Response> {
  let full: string;
  try {
    full = resolve(PHOTOREAL, decodeURIComponent(path.slice('/photoreal/'.length)));
  } catch {
    return new Response('Not found', { status: 404 });
  }
  const file = Bun.file(full);
  if (!full.startsWith(PHOTOREAL + sep) || !(await file.exists()))
    return new Response('Not found', { status: 404 });
  const type = full.endsWith('.glb') ? 'model/gltf-binary' : file.type;
  return new Response(file, { headers: { 'content-type': type } });
}
/** Serves the built fixtures; `tools/look-compare.ts` starts it the same way (port 0 picks a free one). */
export function startFixtureServer(port = 3102) {
  return Bun.serve({
    hostname: '127.0.0.1',
    port,
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === '/') return new Response(html, { headers: { 'content-type': 'text/html' } });
      if (path === '/game.css')
        return new Response(css, { headers: { 'content-type': 'text/css' } });
      if (path === '/fixture.js')
        return new Response(bundle, { headers: { 'content-type': 'application/javascript' } });
      if (path.startsWith('/photoreal/')) return photorealFile(path);
      // The committed recordings themselves, byte for byte, for the page that replays one.
      const recording = /^\/recordings\/([a-z0-9-]+\.run\.txt)$/.exec(path);
      if (recording) {
        const file = Bun.file(`recordings/${recording[1]}`);
        return new Response(file, {
          headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
        });
      }
      return new Response('Not found', { status: 404 });
    },
  });
}
if (import.meta.main) {
  startFixtureServer(3102);
  console.log('Visual fixtures ready at http://127.0.0.1:3102');
}
