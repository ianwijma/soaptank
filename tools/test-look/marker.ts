/*
 * What the test build's light drawing shares. Tiny and without imports: the browser specs load it
 * in Node through `index.ts`.
 */

/** Only in the test build: `e2e/test-look.spec.ts` finds it there, no shipped build may hold it. */
export const TEST_LOOK_MARKER = 'soaptank-test-look';

/** Every bubble of the light drawing. */
export const TEST_BUBBLE_COLOR = '#2a7bd8';
/** The flat ground behind them. */
export const TEST_GROUND_COLOR = '#8f9c89';
