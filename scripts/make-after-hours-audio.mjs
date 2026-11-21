import { mkdir, writeFile } from 'node:fs/promises';

const sampleRate = 16_000;
const loopSamples = 6 * sampleRate;
const tau = Math.PI * 2;
const directory = new URL('../public/media/after-hours-audio/', import.meta.url);

function noise(seed) {
  return () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 2 ** 31 - 1;
  };
}

function filteredNoise(length, seed, low, high) {
  const input = Float64Array.from({ length }, noise(seed));
  const output = new Float64Array(length);
  const slowStep = 1 - Math.exp(-tau * low / sampleRate);
  const fastStep = 1 - Math.exp(-tau * high / sampleRate);
  let slow = 0;
  let fast = 0;

  // Warm the filters with the same cycle so their state also loops at the seam.
  for (let pass = 0; pass < 2; pass += 1) {
    for (let i = 0; i < length; i += 1) {
      slow += (input[i] - slow) * slowStep;
      fast += (input[i] - fast) * fastStep;
      output[i] = fast - slow;
    }
  }
  return output;
}

function normalize(samples, rms) {
  const meanSquare = samples.reduce((sum, sample) => sum + sample ** 2, 0) / samples.length;
  const gain = rms / Math.sqrt(meanSquare);
  return samples.map((sample) => sample * gain);
}

const wind = filteredNoise(loopSamples, 8759, 37, 220);
const leaves = filteredNoise(loopSamples, 3469, 210, 1550);
const courtyard = normalize(wind.map((sample, i) => {
  const phase = i / loopSamples * tau;
  const gust = 0.7 + 0.15 * Math.sin(phase) + 0.11 * Math.cos(phase * 3);
  return gust * sample + (0.21 + 0.05 * Math.sin(phase * 2)) * leaves[i];
}), 0.04);

const room = filteredNoise(loopSamples, 8089, 42, 285);
const vent = filteredNoise(loopSamples, 6397, 145, 730);
const gallery = normalize(room.map((sample, i) => {
  const phase = i / loopSamples * tau;
  return (0.92 + 0.08 * Math.sin(phase)) * sample + 0.15 * vent[i];
}), 0.032);

function strike(time, first, second, decay) {
  if (time <= 0) return 0;
  const attack = 1 - Math.exp(-time * 3900);
  const weight = attack * Math.exp(-time * decay);
  return weight * (0.64 * Math.sin(tau * first * time) + 0.36 * Math.sin(tau * second * time));
}

const latchDuration = 0.33;
const friction = filteredNoise(Math.round(latchDuration * sampleRate), 2477, 190, 2100);
const latch = friction.map((sample, i) => {
  const time = i / sampleRate;
  const slide = 0.16 * sample * Math.exp(-(((time - 0.059) / 0.018) ** 2));
  const contact = 0.11 * strike(time - 0.048, 970, 2330, 170);
  const release = 0.19 * strike(time - 0.109, 625, 1411, 56);
  const click = 0.095 * sample * Math.exp(-(((time - 0.11) / 0.006) ** 2));
  const edge = Math.min(1, time / 0.006, (latchDuration - time) / 0.025);
  return (slide + contact + release + click) * edge;
});

function pcmWav(samples) {
  const size = samples.length * 2;
  const bytes = Buffer.alloc(44 + size);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(36 + size, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(sampleRate, 24);
  bytes.writeUInt32LE(sampleRate * 2, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(size, 40);
  samples.forEach((sample, i) => {
    const pcm = Math.round(Math.max(-1, Math.min(1, sample)) * 32767);
    bytes.writeInt16LE(pcm, 44 + i * 2);
  });
  return bytes;
}

await mkdir(directory, { recursive: true });
for (const [name, samples] of Object.entries({ courtyard, gallery, latch })) {
  await writeFile(new URL(`${name}.wav`, directory), pcmWav(samples));
}
