import { expect, test } from 'bun:test';
import { ENEMIES } from '../src/game/data/catalog';
import { ViewerCodeFlow, viewerToolbarName } from '../src/game/core/viewer-code-flow';
import { viewerCardName } from '../src/game/core/viewer-panes';

test('code entry retains card previews through their independent deletion fade and rebuilds page one', () => {
  const flow = new ViewerCodeFlow(false),
    { panes, fades } = flow;
  panes.setup(ENEMIES.slice(4, 8));
  const previous = panes.getSnapshot().cards[0]!.instance;
  flow.open(false);
  expect(panes.getSnapshot().cards[0]!.instance).toBe(previous);
  expect(fades.state(viewerToolbarName('btnNext_mc')).mouseEnabled).toBe(true);
  fades.step();
  expect(fades.state(viewerToolbarName('btnNext_mc')).mouseEnabled).toBe(false);
  expect(fades.state(viewerCardName(0)).alpha).toBe(0.796875);
  expect(fades.state(viewerToolbarName('btnNext_mc')).alpha).toBe(0.796875);
  for (let i = 0; i < 12; i++) fades.step();
  expect(panes.getSnapshot().cards).toEqual([null, null, null, null]);
  flow.returnToView(ENEMIES);
  expect(panes.getSnapshot().cards[0]!.tank).toBe(ENEMIES[0]);
  expect(panes.getSnapshot().cards[0]!.instance).not.toBe(previous);
  expect(fades.state(viewerCardName(0)).alpha).toBe(0);
  expect(flow.sortX).toBe(616.55);
  fades.step();
  expect(fades.state(viewerCardName(0)).alpha).toBe(0.19921875);
  flow.localPosition();
  expect(flow.sortX).toBe(501.6);
});
test('avatar point-panel fade keeps the hidden-control queue deferral', () => {
  const flow = new ViewerCodeFlow(true),
    { fades } = flow;
  flow.open(false);
  fades.step();
  const points = fades.state(viewerToolbarName('btnCurrentPoints_mc'));
  expect(points.alpha).toBe(0.796875);
  fades.step();
  expect(points.alpha).toBe(0.796875);
  expect(fades.state(viewerToolbarName('btnNext_mc')).alpha).toBe(0.59375);
});
test('detail entry uses its own delete queue and omits the hidden Create control', () => {
  const flow = new ViewerCodeFlow(true),
    { panes, fades } = flow;
  panes.setup(ENEMIES.slice(0, 4));
  panes.detail(0);
  for (let i = 0; i < 15; i++) fades.step();
  flow.open(true);
  fades.step();
  expect(fades.state('detail').alpha).toBe(0.796875);
  expect(fades.state(viewerToolbarName('btnCurrentPoints_mc')).alpha).toBe(1);
  for (let i = 0; i < 15; i++) fades.step();
  expect(panes.getSnapshot().detail).toBeNull();
  flow.returnToView(ENEMIES);
  expect(panes.getSnapshot().detail).toBeNull();
  expect(panes.getSnapshot().cards.filter(Boolean)).toHaveLength(4);
});
test('asynchronous read/cancel releases old pending previews before rebuilding, so stale disposal cannot erase the queue', () => {
  const flow = new ViewerCodeFlow(false),
    { panes, fades } = flow;
  panes.setup(ENEMIES.slice(4, 8));
  flow.open(false);
  fades.step();
  flow.returnAfterRead(ENEMIES);
  const rebuilt = panes.getSnapshot().cards[0]!.instance;
  for (let i = 0; i < 20; i++) fades.step();
  expect(panes.getSnapshot().cards.filter(Boolean)).toHaveLength(4);
  expect(panes.getSnapshot().cards[0]!.instance).toBe(rebuilt);
  expect(panes.getSnapshot().cards[0]!.tank).toBe(ENEMIES[0]);
});
test('direct Back intentionally deletes on requeue during an unfinished outgoing fade', () => {
  const flow = new ViewerCodeFlow(false);
  flow.panes.setup(ENEMIES.slice(4, 8));
  flow.open(false);
  flow.fades.step();
  flow.returnToView(ENEMIES);
  expect(flow.panes.getSnapshot().cards).toEqual([null, null, null, null]);
  flow.fades.step();
  expect(flow.panes.getSnapshot().cards).toEqual([null, null, null, null]);
});

test('asynchronous code return preserves imported provenance while releasing stale pane ownership', () => {
  const flow = new ViewerCodeFlow(false);
  flow.panes.setup(ENEMIES.slice(0, 4));
  flow.open(false);
  flow.fades.step();
  flow.returnAfterRead(ENEMIES.slice(4, 5), false);
  const imported = flow.panes.getSnapshot().cards[0]!;
  expect(imported.local).toBe(false);
  for (let frame = 0; frame < 20; frame++) flow.fades.step();
  expect(flow.panes.getSnapshot().cards[0]).toBe(imported);
  flow.open(false);
  for (let frame = 0; frame < 20; frame++) flow.fades.step();
  flow.returnToView(ENEMIES.slice(4, 5), false);
  expect(flow.panes.getSnapshot().cards[0]!.local).toBe(false);
  flow.open(false);
  flow.fades.step();
  flow.returnAfterRead(ENEMIES.slice(0, 4));
  expect(flow.panes.getSnapshot().cards.filter(Boolean)).toHaveLength(4);
  expect(flow.panes.getSnapshot().cards.every((pane) => pane?.local)).toBe(true);
});
