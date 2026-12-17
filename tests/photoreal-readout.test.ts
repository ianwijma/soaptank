import { expect, test } from 'bun:test';
import { DrawCounter } from '../src/game/render/photoreal/draw-counter';
import { FrameStats, readoutText } from '../src/game/render/photoreal/readout';

test('fps counts the frames of the last second and the worst frame the last five seconds', () => {
  const stats = new FrameStats();
  for (let t = 0; t <= 6000; t += 20) stats.push(t, t === 2000 ? 90 : 20);
  expect(stats.fps(6000)).toBe(50);
  // The 90 ms frame at 2000 is 4 s old: still counted; at 7500 it is out of the window.
  expect(stats.worst(6000)).toBe(90);
  expect(stats.worst(7500)).toBe(20);
  expect(new FrameStats().fps(0)).toBe(0);
});

test('the draw counter wraps the draw calls of a context and puts them back', () => {
  const calls: string[] = [];
  const gl = {
    drawElements: () => calls.push('e'),
    drawArrays: () => calls.push('a'),
    drawElementsInstanced: () => calls.push('ei'),
    drawArraysInstanced: () => calls.push('ai'),
  };
  const original = gl.drawElements;
  const counter = new DrawCounter(gl as unknown as WebGLRenderingContext);
  gl.drawElements();
  gl.drawArrays();
  gl.drawElementsInstanced();
  gl.drawArraysInstanced();
  expect(calls).toEqual(['e', 'a', 'ei', 'ai']);
  expect(counter.take()).toBe(4);
  expect(counter.take()).toBe(0);
  counter.destroy();
  expect(gl.drawElements).toBe(original);
  expect(() => new DrawCounter(null)).not.toThrow();
});

test('the readout text names fps, worst frame, draws, bubbles, route and depth', () => {
  expect(
    readoutText({ fps: 58, worstMs: 21.04, drawCalls: 4.5, bubbles: 37, route: 'A', depth: 40 }),
  ).toBe('fps 58\nworst 21.0 ms\ndraws 4.5\nbubbles 37\nroute A\ndepth 40');
});
