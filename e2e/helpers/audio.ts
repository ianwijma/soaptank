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
  contexts: number;
  buffers: AudioBuffer[];
  music: Voice[];
  /** Effect sounds the game started. */
  effects: number;
  /** Set to measure the outputs the game connects from now on. */
  metering: boolean;
  /**
   * Channels that carried a measured shot sound through to the speakers. It counts a channel once,
   * however many shots follow, so it only tells whether any such shot was heard.
   */
  heard: number;
  /** Rendered blocks with signal that reached the speakers, per channel, since the last reset. */
  loud: { sound: number; music: number };
  interrupted: boolean;
  /** While held, a resume stays pending: the context is still waking up. */
  held: boolean;
  wake: (() => void) | null;
};
type ObservedWindow = Window & { __audioProbe: AudioProbe };

/**
 * Observe real WebAudio calls; the music sounds are the ones longer than a second.
 *
 * `gesturesOnly` adds the rule of WebKit that Chrome does not enforce here: a context starts, or
 * resumes, only while an activating event is being handled (for a touch that is not `pointerdown`).
 */
export async function watchAudio(page: Page, options: { gesturesOnly?: boolean } = {}) {
  await page.addInitScript((gesturesOnly) => {
    const probe: AudioProbe = {
      context: null,
      contexts: 0,
      buffers: [],
      music: [],
      effects: 0,
      metering: false,
      heard: 0,
      loud: { sound: 0, music: 0 },
      interrupted: false,
      held: false,
      wake: null,
    };
    Object.defineProperty(window, '__audioProbe', { value: probe });
    const Native = window.AudioContext;
    const activating = () => {
      const event = window.event;
      if (!event) return false;
      if (event.type === 'pointerdown') return (event as PointerEvent).pointerType === 'mouse';
      return ['pointerup', 'touchend', 'click', 'keydown'].includes(event.type);
    };
    const state = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'state')!;
    window.AudioContext = class extends Native {
      constructor() {
        super();
        probe.contexts++;
        probe.context = this;
        if (gesturesOnly && !activating()) void this.suspend();
      }
      get state() {
        return probe.interrupted
          ? ('interrupted' as AudioContextState)
          : (state.get!.call(this) as AudioContextState);
      }
      resume() {
        if (gesturesOnly && !activating())
          return Promise.reject(new DOMException('no gesture', 'NotAllowedError'));
        const wake = () => {
          probe.interrupted = false;
          return super.resume();
        };
        if (!probe.held) return wake();
        return new Promise<void>((resolve) => {
          probe.wake = () => void wake().then(resolve);
        });
      }
    };

    // Meters sit inside the game's own connections and pass the signal on. They add no path of
    // their own: what the game does not connect to the speakers is never measured. The game plays
    // each voice into a channel node (sounds or music), and each channel into the speakers. Every
    // spec that watches audio has the two channel meters; a voice gets one only while `metering`.
    type Channel = { kind?: 'sound' | 'music'; shot: boolean; counted: boolean };
    const channels = new WeakMap<AudioNode, Channel>();
    const voices = new WeakMap<AudioNode, { shot: boolean }>();
    const targets = new WeakMap<AudioNode, AudioNode>();
    const connectNode = AudioNode.prototype.connect as (
      this: AudioNode,
      to: AudioNode,
    ) => AudioNode;
    const meter = (from: AudioNode, to: AudioNode, listen: (signal: boolean) => void) => {
      const node = from.context.createScriptProcessor(256, 1, 1);
      node.onaudioprocess = (event) => {
        const samples = event.inputBuffer.getChannelData(0);
        event.outputBuffer.getChannelData(0).set(samples);
        listen(samples.some((value) => value !== 0));
      };
      connectNode.call(node, to);
      connectNode.call(from, node);
    };
    AudioNode.prototype.connect = function (this: AudioNode, to: AudioNode) {
      targets.set(this, to);
      if (to === this.context.destination) {
        const channel: Channel = { shot: false, counted: false };
        channels.set(this, channel);
        meter(this, to, (signal) => {
          if (!signal) return;
          if (channel.kind) probe.loud[channel.kind]++;
          if (channel.shot && !channel.counted) {
            channel.counted = true;
            probe.heard++;
          }
        });
        return to;
      }
      const channel = channels.get(to);
      if (!channel || !probe.metering) return connectNode.call(this, to);
      const voice = { shot: false };
      meter(this, to, (signal) => {
        if (signal && voice.shot) channel.shot = true;
      });
      voices.set(this, voice);
      return to;
    } as typeof AudioNode.prototype.connect;
    // The game builds the shot sound (561) first, and only the player's shots play it.
    let shot: AudioBuffer | undefined;
    const createBuffer = AudioContext.prototype.createBuffer;
    AudioContext.prototype.createBuffer = function (...args) {
      const buffer = createBuffer.apply(this, args);
      shot ??= buffer;
      return buffer;
    };
    const createSource = AudioContext.prototype.createBufferSource;
    AudioContext.prototype.createBufferSource = function () {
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
        const channel = channels.get(targets.get(output)!);
        if (channel) channel.kind = buffer.duration <= 1 ? 'sound' : 'music';
        if (buffer.duration <= 1) {
          probe.effects++;
          const voice = voices.get(output);
          if (voice && buffer === shot) voice.shot = true;
        } else {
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
  }, options.gesturesOnly ?? false);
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

export async function audioState(page: Page) {
  return page.evaluate(() => {
    const { context, contexts, effects, heard, wake } = (window as unknown as ObservedWindow)
      .__audioProbe;
    return { state: context?.state, contexts, effects, heard, waking: !!wake };
  });
}

/** A media suspension by the browser: the whole context stops until a gesture resumes it. */
export async function suspendAudio(page: Page) {
  await page.evaluate(() => (window as unknown as ObservedWindow).__audioProbe.context!.suspend());
}

/**
 * What WebKit does to a tab in the background, which Chrome cannot do itself: rendering stops and
 * the state reads `interrupted`. The next resume stays pending until `finishWaking`.
 */
export async function interruptAudio(page: Page) {
  await page.evaluate(async () => {
    const probe = (window as unknown as ObservedWindow).__audioProbe;
    await probe.context!.suspend();
    probe.interrupted = true;
    probe.held = true;
  });
}

export async function finishWaking(page: Page) {
  await page.evaluate(() => {
    const probe = (window as unknown as ObservedWindow).__audioProbe;
    probe.held = false;
    probe.wake!();
    probe.wake = null;
  });
}

/** Measure only sounds the game connects from here on, none that started earlier. */
export async function meterNewSounds(page: Page) {
  await page.evaluate(() => {
    (window as unknown as ObservedWindow).__audioProbe.metering = true;
  });
}

/** Forget what reached the speakers so far, once the blocks already on their way are through. */
export async function resetLoudness(page: Page) {
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    (window as unknown as ObservedWindow).__audioProbe.loud = { sound: 0, music: 0 };
  });
}

export async function loudness(page: Page) {
  return page.evaluate(() => ({ ...(window as unknown as ObservedWindow).__audioProbe.loud }));
}

export async function soundPlayed(page: Page) {
  return (await audioState(page)).effects > 0;
}
