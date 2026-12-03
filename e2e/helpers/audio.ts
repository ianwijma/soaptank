import type { Page } from '@playwright/test';

/** A music voice is one gain node; each completed sound is replaced on the same voice. */
type Voice = {
  gain: GainNode;
  buffer: AudioBuffer;
  source: AudioBufferSourceNode;
  stopped: boolean;
  startedAt: number;
  starts: { volume: number; offset: number }[];
};
type AudioProbe = {
  context: AudioContext | null;
  buffers: AudioBuffer[];
  music: Voice[];
  effects: number;
};
type ObservedWindow = Window & { __audioProbe: AudioProbe };

/** Observe real WebAudio calls; the music sounds are the ones longer than a second. */
export async function watchAudio(page: Page) {
  await page.addInitScript(() => {
    const probe: AudioProbe = { context: null, buffers: [], music: [], effects: 0 };
    Object.defineProperty(window, '__audioProbe', { value: probe });
    const createSource = AudioContext.prototype.createBufferSource;
    AudioContext.prototype.createBufferSource = function () {
      probe.context = this;
      const source = createSource.call(this);
      let output: GainNode;
      let voice: Voice | undefined;
      const connect = source.connect.bind(source) as (node: AudioNode) => AudioNode;
      source.connect = ((node: GainNode) => {
        output = node;
        return connect(node);
      }) as typeof source.connect;
      const start = source.start.bind(source);
      source.start = (...args) => {
        const buffer = source.buffer!;
        if (buffer.duration <= 1) probe.effects++;
        else {
          if (!probe.buffers.includes(buffer)) probe.buffers.push(buffer);
          voice = probe.music.find((music) => music.gain === output);
          if (!voice) {
            voice = {
              gain: output,
              buffer,
              source,
              stopped: false,
              startedAt: 0,
              starts: [],
            };
            probe.music.push(voice);
          }
          voice.source = source;
          voice.startedAt = this.currentTime;
          voice.starts.push({ volume: output.gain.value, offset: args[1] ?? 0 });
        }
        start(...args);
      };
      const stop = source.stop.bind(source);
      source.stop = (...args) => {
        if (voice?.source === source) voice.stopped = true;
        stop(...args);
      };
      return source;
    };
  });
}

export async function musicState(page: Page) {
  return page.evaluate(() => {
    const probe = (window as unknown as ObservedWindow).__audioProbe;
    return probe.music.map((voice) => ({
      src: probe.buffers.indexOf(voice.buffer),
      volume: Math.round(voice.gain.gain.value * 1000) / 1000,
      paused: voice.stopped || probe.context!.state !== 'running',
      loop: voice.source.loop,
      currentTime: probe.context!.currentTime - voice.startedAt,
      duration: voice.buffer.duration,
      starts: voice.starts.map((start) => ({
        volume: Math.round(start.volume * 1000) / 1000,
        offset: start.offset,
      })),
    }));
  });
}

export async function musicPlaying(page: Page) {
  const music = (await musicState(page)).at(-1);
  return !!music && !music.paused && music.currentTime > 0;
}

/** A media suspension by the browser: the whole context stops until a gesture resumes it. */
export async function suspendAudio(page: Page) {
  await page.evaluate(() => (window as unknown as ObservedWindow).__audioProbe.context!.suspend());
}

export async function soundPlayed(page: Page) {
  return page.evaluate(() => (window as unknown as ObservedWindow).__audioProbe.effects > 0);
}
