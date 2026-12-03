export const SYNTH_RATE = 22050;

/** Generates mono PCM samples for the sound effects and placeholder music; no files, network or audio library required. */
export function synthAudio(id: number): Float32Array<ArrayBuffer> {
  const music = id === 567 || id === 568;
  const duration = music ? 8 : id === 565 || id === 566 ? 0.25 : 0.09;
  const samples = new Float32Array(Math.floor(duration * SYNTH_RATE));
  const notes =
    id === 568
      ? [220, 0, 261.63, 0, 293.66, 0, 261.63, 0, 196, 0, 220, 0, 174.61, 0, 196, 0]
      : [110, 0, 130.81, 0, 146.83, 0, 130.81, 0, 98, 0, 110, 0, 87.31, 0, 98, 0];
  const pitch =
    ({ 561: 220, 562: 660, 563: 110, 564: 80, 565: 65, 566: 90 } as Record<number, number>)[id] ??
    220;
  for (let i = 0; i < samples.length; i++) {
    const time = i / SYNTH_RATE,
      local = music ? time % 0.5 : time;
    const frequency = music
      ? notes[Math.floor(time * 2) % notes.length]
      : pitch * (1 - (0.35 * time) / duration);
    const envelope =
      Math.min(1, local / 0.005) * Math.max(0, 1 - local / (music ? 0.42 : duration));
    samples[i] = frequency
      ? Math.sin(2 * Math.PI * frequency * time) * envelope * (music ? 0.035 : 0.14)
      : 0;
  }
  return samples;
}
