'use client';
import { useEffect, useRef } from 'react';
import { livePictures } from '../photoreal-pictures-live';
import { usePixelRatio } from './use-pixel-ratio';

/**
 * The sand behind the whole editor (decision 290): one still picture of the game's own sand, without
 * the reef, made by the shared picture maker and made again only when the screen's size changes. Until
 * it is there the canvas is a plain sand colour (`.editor-sand`).
 */
export function EditorSand() {
  const canvas = useRef<HTMLCanvasElement>(null),
    dpr = usePixelRatio();
  useEffect(() => {
    const node = canvas.current;
    if (!node) return;
    const live = livePictures.live();
    let painted = '';
    const draw = () => {
      const { width, height } = node.getBoundingClientRect(),
        key = `${width}x${height}x${dpr}`;
      if (width < 1 || height < 1 || key === painted) return;
      if (live.sand(node, { width, height, pixelRatio: dpr }) !== 'ready') return;
      painted = key;
      node.dataset.picture = 'ready';
    };
    const stop = live.subscribe(draw),
      watch = new ResizeObserver(draw);
    watch.observe(node);
    draw();
    return () => {
      watch.disconnect();
      stop();
      live.release();
    };
  }, [dpr]);
  return <canvas ref={canvas} className="editor-sand" aria-hidden="true" data-picture="loading" />;
}
