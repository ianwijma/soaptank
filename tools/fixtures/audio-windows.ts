import { SYNTH_RATE, synthAudio } from '../../src/game/services/synth-audio';

/** Play each ready-to-play buffer through a real WebAudio graph and measure what comes out. */
export async function showAudioWindows(host: HTMLElement) {
  host.replaceChildren();
  const proof = [];
  for (const id of [561, 562, 563, 564, 565, 566, 567, 568]) {
    const samples = synthAudio(id);
    const context = new OfflineAudioContext(1, samples.length, SYNTH_RATE);
    const buffer = context.createBuffer(1, samples.length, SYNTH_RATE);
    buffer.copyToChannel(samples, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.start();
    const rendered = await context.startRendering();
    let peak = 0;
    for (const value of rendered.getChannelData(0)) peak = Math.max(peak, Math.abs(value));
    proof.push({
      id,
      sampleRate: buffer.sampleRate,
      channels: buffer.numberOfChannels,
      frames: buffer.length,
      duration: buffer.duration,
      peak,
    });
  }
  return proof;
}
