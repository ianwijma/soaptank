import { afterEach, beforeEach, expect, test } from 'bun:test';
import { AudioManager, AudioOutput } from '../src/game/services/audio';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import { SYNTH_RATE, synthAudio, synthPop } from '../src/game/services/synth-audio';
import { StageRuntime } from '../src/game/services/stage-runtime';

class FakeBuffer {
  samples = new Float32Array(0);
  constructor(
    public length: number,
    public sampleRate: number,
  ) {}
  copyToChannel(samples: Float32Array) {
    this.samples = samples.slice();
  }
}
/** An audio parameter; a ramp is taken to its end at once, and its end time is kept. */
class FakeParam {
  value = 1;
  rampEnd: number | null = null;
  cancelScheduledValues() {}
  setValueAtTime(value: number) {
    this.value = value;
  }
  linearRampToValueAtTime(value: number, time: number) {
    this.value = value;
    this.rampEnd = time;
  }
}
class FakeGain {
  gain = new FakeParam();
  connected = false;
  /** Where it leads: a channel's volume node, or the context's destination. */
  next: unknown = null;
  connect(next: unknown) {
    this.connected = true;
    this.next = next;
  }
  disconnect() {
    this.connected = false;
  }
}
class FakeSource {
  buffer: FakeBuffer | null = null;
  output!: FakeGain;
  started = false;
  stopped = false;
  onended: (() => void) | null = null;
  connect(output: FakeGain) {
    this.output = output;
  }
  start() {
    this.started = true;
  }
  stop() {
    this.stopped = true;
  }
  get volume() {
    return this.output.gain.value;
  }
  get playing() {
    return this.started && !this.stopped;
  }
}
const contexts: FakeContext[] = [];
class FakeContext {
  state: 'suspended' | 'interrupted' | 'running' | 'closed' = 'running';
  destination = {};
  currentTime = 5;
  sources: FakeSource[] = [];
  resumes = 0;
  /** Set to keep a resume pending, as a context that is still waking up. */
  wake: Promise<void> | null = null;
  constructor() {
    contexts.push(this);
  }
  createBuffer(_channels: number, length: number, sampleRate: number) {
    return new FakeBuffer(length, sampleRate);
  }
  createGain() {
    return new FakeGain();
  }
  createBufferSource() {
    const source = new FakeSource();
    this.sources.push(source);
    return source;
  }
  resume() {
    this.resumes++;
    return (this.wake ?? Promise.resolve()).then(() => {
      this.state = 'running';
    });
  }
  close() {
    this.state = 'closed';
    return Promise.resolve();
  }
}

let original: PropertyDescriptor | undefined;
beforeEach(() => {
  original = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext');
  contexts.length = 0;
  Object.defineProperty(globalThis, 'AudioContext', { configurable: true, value: FakeContext });
});
afterEach(() => {
  if (original) Object.defineProperty(globalThis, 'AudioContext', original);
  else Reflect.deleteProperty(globalThis, 'AudioContext');
});

function setup() {
  const stage = new StageRuntime();
  const output = new AudioOutput();
  const manager = new AudioManager(stage, output);
  const context = contexts.at(-1)!;
  const frames = (n: number) => {
    for (let i = 0; i < n; i++) stage.advance(20);
  };
  return { stage, output, manager, context, frames };
}

test('one context plays every sound; slots are capped and recover after ending or muting', () => {
  const { output, manager, context } = setup();
  const pops = (count: number) =>
    manager.playEvents(
      Array.from({ length: count }, () => ({ type: 'pop' as const })),
      DEFAULT_SETTINGS,
    );
  pops(11);
  expect(context.sources).toHaveLength(10);
  expect(context.sources.every((source) => source.playing)).toBe(true);
  context.sources[0].onended!();
  expect(context.sources[0].output.connected).toBe(false);
  pops(2);
  expect(context.sources).toHaveLength(11);
  manager.setVolumes(0, 1);
  // The first sound had already ended; the ten still playing are cut off.
  expect(context.sources.slice(1).every((source) => source.stopped)).toBe(true);
  manager.setVolumes(1, 1);
  pops(1);
  expect(context.sources).toHaveLength(12);
  manager.playEvents([{ type: 'pop' }], { ...DEFAULT_SETTINGS, soundVolume: 0 });
  manager.playEvents([{ type: 'pop' }], { ...DEFAULT_SETTINGS, efficient: true });
  expect(context.sources).toHaveLength(12);
  manager.dispose();
  manager.dispose();
  expect(context.sources.at(-1)!.stopped).toBe(true);
  expect(context.state).toBe('running'); // The context outlives a manager.
  new AudioManager(new StageRuntime(), output).dispose();
  expect(contexts).toHaveLength(1);
  output.dispose();
  output.dispose();
  expect(context.state).toBe('closed');
});

test('each game event keeps its sound and volume', () => {
  const { manager, context } = setup();
  const types = ['shoot', 'collect', 'hit', 'hurt', 'pop', 'death'] as const;
  manager.playEvents(
    types.map((type) => ({ type })),
    DEFAULT_SETTINGS,
  );
  expect(context.sources.map((source) => source.volume)).toEqual([1, 0.6, 1, 0.9, 1, 1]);
  expect(context.sources.map((source) => source.buffer!.samples)).toEqual(
    [561, 562, 563, 564, 566, 565].map((id) => synthAudio(id)),
  );
  expect(context.sources.every((source) => source.buffer!.sampleRate === SYNTH_RATE)).toBe(true);
  manager.dispose();
});

test('a bubble of the menu pops with a short sound, unless the sound is off or not running', () => {
  const { manager, context } = setup();
  manager.playPop(40);
  expect(context.sources).toHaveLength(1);
  expect(context.sources[0]!.playing).toBe(true);
  context.sources[0]!.onended!();
  context.state = 'suspended';
  manager.playPop(40);
  expect(context.sources).toHaveLength(1);
  context.state = 'running';
  manager.setVolumes(0, 0);
  manager.playPop(40);
  expect(context.sources).toHaveLength(1);
  manager.setVolumes(0.5, 0);
  // A fast player never fills more than the ten voices of the effects.
  for (let i = 0; i < 20; i++) manager.playPop(10 + i);
  expect(context.sources).toHaveLength(11);
  // Short, quiet, and it starts and ends without a click.
  for (const radius of [3, 40, 150]) {
    const samples = synthPop(radius);
    expect(samples.length / SYNTH_RATE).toBeCloseTo(0.07, 2);
    expect(Math.max(...samples.map(Math.abs))).toBeLessThan(0.14);
    expect(Math.abs(samples[0]!)).toBe(0);
    expect(Math.abs(samples.at(-1)!)).toBeLessThan(0.001);
  }
});

test('each volume scales its own channel, playing or not, and leaves the rest alone', () => {
  const { output, manager, context, frames } = setup();
  const pop = () => manager.playEvents([{ type: 'pop' }, { type: 'hurt' }], DEFAULT_SETTINGS);
  manager.requestMusic('menu');
  frames(40);
  pop();
  const [music, effect, hurt] = context.sources;
  const musicChannel = music.output.next as FakeGain,
    soundChannel = effect.output.next as FakeGain;
  expect(hurt.output.next).toBe(soundChannel);
  expect(musicChannel).not.toBe(soundChannel);
  for (const channel of [musicChannel, soundChannel]) {
    expect(channel.next).toBe(context.destination);
    expect(channel.gain.value).toBe(1); // As before there were volumes.
  }
  manager.setVolumes(0.3, 0.7);
  expect([soundChannel.gain.value, musicChannel.gain.value]).toEqual([0.3, 0.7]);
  // Ramped from the context's clock, briefly, rather than set in one jump.
  for (const channel of [soundChannel, musicChannel])
    expect(channel.gain.rampEnd).toBeCloseTo(5.03);
  manager.setVolumes(0, 1);
  expect([soundChannel.gain.value, musicChannel.gain.value]).toEqual([0, 1]);
  // The voices keep their own levels, and new ones go through the same two nodes.
  expect([music.volume, effect.volume, hurt.volume]).toEqual([0.8, 1, 0.9]);
  manager.requestMusic('game');
  frames(41);
  pop();
  expect(context.sources.at(-1)!.output.next).toBe(soundChannel);
  expect(context.sources.at(-3)!.output.next).toBe(musicChannel);
  manager.dispose();
  expect([musicChannel.connected, soundChannel.connected]).toEqual([false, false]);
  output.dispose();
});

test('a volume at zero starts nothing on its channel, and the other one plays on', () => {
  const { output, manager, context, frames } = setup();
  const pop = (soundVolume: number) =>
    manager.playEvents([{ type: 'pop' }], { ...DEFAULT_SETTINGS, soundVolume });
  // Music at zero before any request: no music source is ever made, effects still are.
  manager.setVolumes(1, 0);
  manager.requestMusic('menu');
  frames(60);
  expect(context.sources).toHaveLength(0);
  pop(1);
  expect(context.sources).toHaveLength(1);
  manager.setVolumes(1, 1);
  manager.requestMusic('menu');
  frames(40);
  const music = context.sources.at(-1)!;
  expect(music.playing).toBe(true);
  // Effects at zero: none is started, the music is untouched.
  manager.setVolumes(0, 1);
  const count = context.sources.length;
  pop(0);
  expect(context.sources).toHaveLength(count);
  expect(music.playing).toBe(true);
  // Music down to zero: the playing source stops and is not started again.
  manager.setVolumes(1, 0);
  expect(music.stopped).toBe(true);
  frames(500);
  expect(context.sources).toHaveLength(count);
  manager.dispose();
  output.dispose();
});

test('the first gesture makes the context, before any sound is built', () => {
  const output = new AudioOutput();
  expect(contexts).toHaveLength(0);
  output.unlock();
  expect(contexts).toHaveLength(1);
  const manager = new AudioManager(new StageRuntime(), output);
  manager.requestMusic('menu');
  expect(contexts).toHaveLength(1);
  expect(contexts[0].sources[0].playing).toBe(true);
  manager.dispose();
  output.dispose();
});

for (const state of ['suspended', 'interrupted'] as const)
  test(`effects due while a ${state} context wakes up are dropped, never played late`, async () => {
    const { output, manager, context, frames } = setup();
    const pop = () => manager.playEvents([{ type: 'pop' }], DEFAULT_SETTINGS);
    let wake!: () => void;
    context.wake = new Promise<void>((resolve) => (wake = resolve));
    context.state = state;
    manager.requestMusic('menu'); // Music waits in the context and starts when it wakes.
    pop();
    output.unlock();
    pop(); // The resume is still pending.
    frames(40);
    expect(context.sources).toHaveLength(1);
    wake();
    await context.wake;
    await Promise.resolve();
    expect(context.state as string).toBe('running');
    expect(context.sources).toHaveLength(1);
    expect(context.sources[0].volume).toBe(0.8);
    output.unlock();
    expect(context.resumes).toBe(1);
    pop();
    expect(context.sources).toHaveLength(2);
    expect(context.sources[1].playing).toBe(true);
    manager.dispose();
    output.dispose();
  });

test('synthesized audio contains audible samples and a quiet looping music phrase', () => {
  for (const id of [561, 562, 567, 568]) {
    const samples = synthAudio(id);
    expect(samples.some((value) => value !== 0)).toBe(true);
    expect(samples.every((value) => Math.abs(value) <= 0.14)).toBe(true);
  }
  expect(synthAudio(567)).toHaveLength(8 * SYNTH_RATE);
});

test('music accepts steady-state route calls, remembers mute state, and uses the shared stage clock', () => {
  const { stage, output, manager: first, context, frames } = setup();
  let manager = first;
  manager.requestMusic('menu');
  const firstMenu = context.sources[0];
  frames(5);
  expect(firstMenu.volume).toBe(0.1);
  manager.requestMusic('game'); // Playing music ignores a call during initial fade-in.
  frames(35);
  expect(context.sources).toHaveLength(1);
  expect(firstMenu.volume).toBe(0.8);
  manager.dispose();
  manager = new AudioManager(stage, output);
  manager.requestMusic('menu');
  frames(40);
  const menu = context.sources.at(-1)!;
  manager.requestMusic('game');
  frames(2);
  manager.requestMusic('menu'); // Does not replace the accepted switch target.
  frames(38);
  const game = context.sources.at(-1)!;
  expect(menu.stopped).toBe(true);
  expect(game.buffer).not.toBe(menu.buffer);
  expect(game.volume).toBe(0);
  frames(20);
  expect(game.volume).toBe(0.8);
  manager.setVolumes(1, 0);
  manager.requestMusic('menu'); // Main does not play music while muted.
  frames(100);
  expect(game.stopped).toBe(true);
  manager.setVolumes(1, 1);
  expect(context.sources.at(-1)!.buffer).toBe(game.buffer);
  expect(context.sources.at(-1)!.volume).toBe(0.8);
  expect(context.sources.at(-1)!.playing).toBe(true);
  // Disposing must remove the shared subscription as well as stopping media.
  manager.requestMusic('game');
  manager.requestMusic('menu');
  frames(1);
  const last = context.sources.at(-1)!;
  manager.dispose();
  const volume = last.volume;
  frames(5);
  expect(last.volume).toBe(volume);
});

test('new same-track scenes transition, while settings changes do not request music', () => {
  const { manager, context, frames } = setup();
  const channels = context.sources;
  manager.setVolumes(1, 0);
  manager.requestMusic('menu');
  manager.setVolumes(1, 1);
  expect(channels).toHaveLength(0);
  manager.requestMusic('menu');
  frames(40);
  const menu = channels[0];
  manager.setVolumes(1, 1);
  frames(5);
  expect(channels).toHaveLength(1);
  expect(menu.volume).toBe(0.8);
  manager.requestMusic('menu');
  frames(39);
  expect(menu.volume).toBeCloseTo(0.02);
  expect(channels).toHaveLength(1);
  frames(1);
  expect(menu.stopped).toBe(true);
  expect(channels).toHaveLength(2);
  expect(channels[1].buffer).toBe(menu.buffer);
  expect(channels[1].volume).toBe(0);
  frames(20);
  expect(channels[1].volume).toBe(0.8);
  manager.dispose();
});

test('music completion restores full volume without resetting a fade or reviving stale voices', () => {
  const { manager, context, frames } = setup();
  const channels = context.sources;
  manager.requestMusic('menu');
  const menu = channels[0];
  frames(5);
  expect(menu.volume).toBe(0.1);
  menu.onended!();
  const restarted = channels[1];
  expect(restarted.buffer).toBe(menu.buffer);
  expect(restarted.volume).toBe(0.8);
  expect(restarted.playing).toBe(true);
  frames(1);
  expect(restarted.volume).toBeCloseTo(0.12);
  frames(34);
  manager.requestMusic('game');
  frames(5);
  expect(restarted.volume).toBeCloseTo(0.7);
  restarted.onended!();
  const again = channels[2];
  const stale = again.onended!;
  expect(again.volume).toBe(0.8);
  frames(1);
  expect(again.volume).toBeCloseTo(0.68);
  frames(34);
  const game = channels[3];
  expect(again.onended).toBe(null);
  stale();
  expect(channels).toHaveLength(4);
  expect(game.buffer).not.toBe(menu.buffer);
  frames(20);
  const gameComplete = game.onended!;
  manager.setVolumes(1, 0);
  gameComplete();
  expect(channels).toHaveLength(4);
  manager.setVolumes(1, 1);
  const resumed = channels[4];
  gameComplete();
  expect(channels).toHaveLength(5);
  expect(resumed.volume).toBe(0.8);
  const resumedComplete = resumed.onended!;
  manager.dispose();
  resumedComplete();
  expect(resumed.stopped).toBe(true);
  expect(channels).toHaveLength(5);
});
