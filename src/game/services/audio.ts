import type { Settings, WorldEvent } from '../core/types';
import { SYNTH_RATE, synthAudio } from './synth-audio';
import type { StageRuntime } from './stage-runtime';
const SOUND_IDS: Partial<Record<WorldEvent['type'], number>> = {
  shoot: 561,
  collect: 562,
  hit: 563,
  hurt: 564,
  pop: 566,
  death: 565,
};
/** One music voice: its volume stays while a finished source is replaced. */
type Music = { buffer: AudioBuffer; gain: GainNode; source: AudioBufferSourceNode | null };
export class AudioManager {
  private context = new AudioContext();
  private buffers = new Map<number, AudioBuffer>();
  private channels = new Set<AudioBufferSourceNode>();
  private music: Music | null = null;
  private wantedTrack = 0;
  private rememberedTrack = 0;
  private musicEnabled = true;
  private fade: { direction: 'in' | 'out'; frame: number; total: number; from: number } | null =
    null;
  private unsubscribe: () => void;
  constructor(stage: StageRuntime) {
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
  private createGain(volume: number) {
    const gain = this.context.createGain();
    gain.gain.value = volume;
    gain.connect(this.context.destination);
    return gain;
  }
  playEvents(events: WorldEvent[], settings: Settings) {
    // A suspended context would hold the effects and play them all late; drop them instead.
    if (!settings.sound || this.context.state !== 'running') return;
    for (const event of events) {
      const id = SOUND_IDS[event.type];
      if (!id) continue;
      const buffer = this.buffers.get(id);
      if (!buffer || this.channels.size >= 10) continue;
      const gain = this.createGain(id === 562 ? 0.6 : id === 564 ? 0.9 : 1);
      const source = this.createSource(buffer, gain);
      this.channels.add(source);
      source.onended = () => {
        this.channels.delete(source);
        gain.disconnect();
      };
      source.start();
    }
  }
  /** Resume inside a pointer/key gesture after the autoplay rule or a media suspension. */
  unlock() {
    if (this.context.state !== 'running' && this.context.state !== 'closed')
      void this.context.resume().catch(() => {});
  }
  private startMusic(id: number, frames: number) {
    this.stopMusic();
    this.rememberedTrack = id;
    const buffer = this.buffers.get(id);
    if (!buffer) return;
    this.music = { buffer, gain: this.createGain(frames ? 0 : 0.8), source: null };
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
  setMusicEnabled(enabled: boolean) {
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
  setSound(enabled: boolean) {
    if (!enabled) this.stopEffects();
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
    this.buffers.clear();
    if (this.context.state !== 'closed') void this.context.close().catch(() => {});
  }
}
