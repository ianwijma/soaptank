import { expect, test } from 'bun:test';
import type { FilmAtlas } from '../src/game/render/photoreal/film-atlas';
import { createPictureMaker, type MakerParts } from '../src/game/render/photoreal/thumbnail';

// Never a third context: a maker that is given up leaves none behind, at once, whatever it waits
// for. A fake canvas, atlas and renderer: no GPU.

/** A promise that the test settles. */
function held<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

function fixture({ atlasThrows = false, webGLVersion = 2 } = {}) {
  const seen = { canvases: 0, contexts: 0, lost: 0, atlasFreed: 0, renderersFreed: 0 };
  // One context per canvas: asked again it is the same one, lost or not.
  let context: object | null = null;
  const canvas = {
    getContext: (): object | null => {
      if (!context) {
        seen.contexts++;
        let lost = false;
        context = {
          getExtension: () => ({
            loseContext: () => {
              if (!lost) seen.lost++;
              lost = true;
            },
          }),
        };
      }
      return context;
    },
  };
  const atlas = held<FilmAtlas>(),
    started = held<unknown>();
  const parts = {
    canvas: () => {
      seen.canvases++;
      return canvas;
    },
    atlas: () => atlas.promise,
    renderer: () => started.promise,
  } as unknown as MakerParts;
  const arrive = () =>
    atlas.resolve({
      destroy() {
        seen.atlasFreed++;
        if (atlasThrows) throw new Error('atlas');
      },
    } as FilmAtlas);
  /** The renderer is there: Pixi has taken the canvas's context. */
  const start = () => {
    canvas.getContext();
    started.resolve({
      context: { webGLVersion },
      gl: {},
      destroy: () => void seen.renderersFreed++,
    });
  };
  return { seen, parts, arrive, start, canvas };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test('given up before it started: nothing is loaded and no context is made', async () => {
  const f = fixture();
  await expect(createPictureMaker(AbortSignal.abort(), f.parts)).rejects.toThrow();
  expect([f.seen.canvases, f.seen.contexts]).toEqual([0, 0]);
});

test('given up while the atlas is on its way: no context, and the atlas is freed', async () => {
  const f = fixture(),
    load = new AbortController();
  const made = createPictureMaker(load.signal, f.parts);
  load.abort();
  f.arrive();
  await expect(made).rejects.toThrow();
  expect([f.seen.canvases, f.seen.contexts, f.seen.atlasFreed]).toEqual([0, 0, 1]);
});

test('given up while the renderer starts: the context is lost in the same step', async () => {
  const f = fixture(),
    load = new AbortController();
  const made = createPictureMaker(load.signal, f.parts);
  f.arrive();
  await tick();
  expect([f.seen.canvases, f.seen.contexts]).toEqual([1, 0]);
  load.abort();
  // Made and lost at once.
  expect([f.seen.contexts, f.seen.lost]).toEqual([1, 1]);
  // A renderer that asks later gets none, so its start fails: given the lost one, it never ends.
  expect(f.canvas.getContext()).toBeNull();
  f.start();
  await expect(made).rejects.toThrow();
  expect([f.seen.contexts, f.seen.lost, f.seen.atlasFreed, f.seen.renderersFreed]).toEqual([
    1, 1, 1, 1,
  ]);
});

test('the context is lost also when something before it cannot be destroyed', async () => {
  const f = fixture({ atlasThrows: true, webGLVersion: 1 });
  const made = createPictureMaker(undefined, f.parts);
  f.arrive();
  await tick();
  f.start();
  await expect(made).rejects.toThrow('no WebGL2');
  expect([f.seen.lost, f.seen.renderersFreed]).toEqual([1, 1]);
});
