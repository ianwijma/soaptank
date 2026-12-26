import { heardVolumes } from '../core/settings-screen';
import type { Settings, WorldEvent } from '../core/types';
import { SYNTH_RATE, synthAudio, synthPop } from './synth-audio';
import type { StageRuntime } from './stage-runtime';
const SOUND_IDS: Partial<Record<WorldEvent['type'], number>> = {
  shoot: 561,
  collect: 562,
  hit: 563,
  hurt: 564,
  pop: 566,
  death: 565,
};
const VOLUME_RAMP_SECONDS = 0.03;
/** One music voice: its volume stays while a finished source is replaced. */
type Music = { buffer: AudioBuffer; gain: GainNode; source: AudioBufferSourceNode | null };
/**
 * The one AudioContext of the page. A browser starts it only inside a user gesture, which can come
 * before the sounds are built (a tap on the loading screen) or after (the first press on the menu),
 * so it lives apart from the `AudioManager`, and whichever is first makes it.
 */
export class AudioOutput {
  private made: AudioContext | null = null;
  get context() {
    return (this.made ??= new AudioContext());
  }
  /** Call inside a pointer or key gesture: starts the context, or wakes a suspended one. */
  unlock() {
    const context = this.context;
    if (context.state !== 'running') void context.resume().catch(() => {});
  }
  dispose() {
    const context = this.made;
    this.made = null;
    void context?.close().catch(() => {});
  }
}
export class AudioManager {
  private context: AudioContext;
  /** One gain node per volume slider; every voice of a channel goes through it. */
  private soundOutput: GainNode;
  private musicOutput: GainNode;
  private buffers = new Map<number, AudioBuffer>();
  private channels = new Set<AudioBufferSourceNode>();
  private music: Music | null = null;
  private wantedTrack = 0;
  private rememberedTrack = 0;
  private musicEnabled = true;
  private soundOn = true;
  private fade: { direction: 'in' | 'out'; frame: number; total: number; from: number } | null =
    null;
  private unsubscribe: () => void;
  constructor(stage: StageRuntime, output: AudioOutput) {
    this.context = output.context;
    this.soundOutput = this.createGain(1, this.context.destination);
    this.musicOutput = this.createGain(1, this.context.destination);
    for (const id of [561, 562, 563, 564, 565, 566, 567, 568]) {
      const samples = synthAudio(id);
      const buffer = this.context.createBuffer(1, samples.length, SYNTH_RATE);
      buffer.copyToChannel(samples, 0);
      this.buffers.set(id, buffer);
    }
    // The music player registers on the stage before the World/Main listener.
    this.unsubscribe = stage.subscribe({ beforeStep: () => this.tickMusic() });
  }
  private createSource(buffer: AudioBuffer, output: AudioNode) {
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(output);
    return source;
  }
  private createGain(volume: number, output: AudioNode) {
    const gain = this.context.createGain();
    gain.gain.value = volume;
    gain.connect(output);
    return gain;
  }
  /**
   * The volume settings, 0 to 1. They scale what is playing now as well, over a short ramp: a
   * level that jumps while a tone plays clicks. Zero is off: the effects playing are cut, and the
   * music stops and is not started until the volume comes back.
   */
  setVolumes(sound: number, music: number) {
    this.soundOn = sound > 0;
    if (!sound) this.stopEffects();
    this.setMusicEnabled(music > 0);
    const now = this.context.currentTime;
    for (const [channel, volume] of [
      [this.soundOutput, sound],
      [this.musicOutput, music],
    ] as const) {
      channel.gain.cancelScheduledValues(now);
      channel.gain.setValueAtTime(channel.gain.value, now);
      channel.gain.linearRampToValueAtTime(volume, now + VOLUME_RAMP_SECONDS);
    }
  }
  playEvents(events: WorldEvent[], settings: Settings) {
    // Decided by the maintainer (2026-12-04): an effect that is due while the context is not
    // running, as while it wakes up after a tab switch, is dropped and never played late.
    if (!heardVolumes(settings).sound || this.context.state !== 'running') return;
    for (const event of events) {
      const id = SOUND_IDS[event.type];
      if (!id) continue;
      const buffer = this.buffers.get(id);
      if (!buffer || this.channels.size >= 10) continue;
      const gain = this.createGain(id === 562 ? 0.6 : id === 564 ? 0.9 : 1, this.soundOutput);
      const source = this.createSource(buffer, gain);
      this.channels.add(source);
      source.onended = () => {
        this.channels.delete(source);
        gain.disconnect();
      };
      source.start();
    }
  }
  /** A bubble of the menu bursts; `radius` in CSS pixels. Dropped, not late, while no sound runs. */
  playPop(radius: number) {
    if (!this.soundOn || this.context.state !== 'running' || this.channels.size >= 10) return;
    const samples = synthPop(radius),
      buffer = this.context.createBuffer(1, samples.length, SYNTH_RATE);
    buffer.copyToChannel(samples, 0);
    const source = this.createSource(buffer, this.soundOutput);
    this.channels.add(source);
    source.onended = () => this.channels.delete(source);
    source.start();
  }
  private startMusic(id: number, frames: number) {
    this.stopMusic();
    this.rememberedTrack = id;
    const buffer = this.buffers.get(id);
    if (!buffer) return;
    const gain = this.createGain(frames ? 0 : 0.8, this.musicOutput);
    this.music = { buffer, gain, source: null };
    this.fade = frames ? { direction: 'in', frame: 0, total: frames, from: 0 } : null;
    if (this.musicEnabled) this.playMusic(this.music);
  }
  private playMusic(music: Music) {
    // The music player receives the end of the sound and starts the same sound again.
    // Native looping would bypass its volume write during an active transition.
    const source = this.createSource(music.buffer, music.gain);
    music.source = source;
    source.onended = () => {
      if (!this.musicEnabled || this.music !== music) return;
      music.gain.gain.value = 0.8;
      // Completion replaces the voice, not the music player's transition/counter.
      this.playMusic(music);
    };
    source.start();
  }
  private stopMusic() {
    const music = this.music;
    this.music = null;
    if (!music) return;
    if (music.source) {
      music.source.onended = null;
      music.source.stop();
    }
    music.gain.disconnect();
  }
  private tickMusic() {
    if (!this.musicEnabled || !this.fade || !this.music) return;
    const fade = this.fade,
      progress = Math.min(1, ++fade.frame / fade.total);
    this.music.gain.gain.value =
      fade.direction === 'in' ? 0.8 * progress : fade.from * (1 - progress);
    if (progress === 1) {
      this.fade = null;
      if (fade.direction === 'out') this.startMusic(this.wantedTrack, 20);
    }
  }
  private setMusicEnabled(enabled: boolean) {
    if (enabled === this.musicEnabled) return;
    if (!enabled) {
      if (this.fade?.direction === 'out') this.rememberedTrack = this.wantedTrack;
      this.musicEnabled = false;
      this.stopMusic();
      this.fade = null;
      return;
    }
    this.musicEnabled = true;
    if (this.rememberedTrack) this.startMusic(this.rememberedTrack, 0);
  }
  /** Music is requested for a fresh menu/game, including an already playing track. */
  requestMusic(mode: 'menu' | 'game') {
    // Muted/fading calls are discarded, not queued for a later settings update.
    if (!this.musicEnabled || this.fade) return;
    const id = mode === 'menu' ? 568 : 567;
    if (!this.music) this.startMusic(id, 40);
    else {
      this.wantedTrack = id;
      this.fade = { direction: 'out', frame: 0, total: 40, from: 0.8 };
    }
  }
  private stopEffects() {
    for (const channel of this.channels) channel.stop();
    this.channels.clear();
  }
  dispose() {
    this.unsubscribe();
    this.stopMusic();
    this.fade = null;
    this.stopEffects();
    this.soundOutput.disconnect();
    this.musicOutput.disconnect();
    this.buffers.clear();
  }
}
