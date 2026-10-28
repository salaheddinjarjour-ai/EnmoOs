/*
 * Integrated loudness after ITU-R BS.1770-4, for one mono channel: the K-weighting (a high shelf
 * then a high-pass, the standard's coefficients at 48 kHz), the mean square of 400 ms blocks every
 * 100 ms (75% overlap), the absolute gate at −70 LUFS, then the relative gate 10 LU under the
 * loudness of what passed it. Written so the beds can be measured without ffmpeg; make-music.ts
 * checks it against ffmpeg's ebur128 on the encoded file.
 */

export const LOUDNESS_SAMPLE_RATE = 48_000;

interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/** Stage 1: the high shelf that models the head's acoustic effect (48 kHz coefficients). */
const SHELF: Biquad = {
  b0: 1.53512485958697,
  b1: -2.69169618940638,
  b2: 1.19839281085285,
  a1: -1.69065929318241,
  a2: 0.73248077421585,
};

/** Stage 2: the RLB high-pass (48 kHz coefficients). */
const HIGH_PASS: Biquad = {
  b0: 1.0,
  b1: -2.0,
  b2: 1.0,
  a1: -1.99004745483398,
  a2: 0.99007225036621,
};

function filter(input: Float64Array, { b0, b1, b2, a1, a2 }: Biquad): Float64Array {
  const output = new Float64Array(input.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < input.length; i += 1) {
    const x0 = input[i]!;
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    output[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }
  return output;
}

/** The K-weighted signal. */
export function kWeight(samples: Float64Array): Float64Array {
  return filter(filter(samples, SHELF), HIGH_PASS);
}

const BLOCK_SEC = 0.4;
const STEP_SEC = 0.1;
const ABSOLUTE_GATE_LUFS = -70;
const RELATIVE_GATE_LU = -10;

function loudnessOf(meanSquare: number): number {
  return -0.691 + 10 * Math.log10(Math.max(meanSquare, 1e-20));
}

/**
 * The integrated loudness of a mono signal in LUFS; −Infinity for silence (nothing passes the
 * absolute gate).
 */
export function integratedLoudness(
  samples: Float64Array,
  sampleRate: number = LOUDNESS_SAMPLE_RATE,
): number {
  if (sampleRate !== LOUDNESS_SAMPLE_RATE) {
    throw new Error(`The K-weighting coefficients here are for ${LOUDNESS_SAMPLE_RATE} Hz`);
  }
  const weighted = kWeight(samples);
  const block = Math.round(BLOCK_SEC * sampleRate);
  const step = Math.round(STEP_SEC * sampleRate);
  if (weighted.length < block) return -Infinity;
  const blocks: number[] = [];
  for (let start = 0; start + block <= weighted.length; start += step) {
    let sum = 0;
    for (let i = start; i < start + block; i += 1) sum += weighted[i]! * weighted[i]!;
    blocks.push(sum / block);
  }
  const absolute = blocks.filter((z) => loudnessOf(z) > ABSOLUTE_GATE_LUFS);
  if (absolute.length === 0) return -Infinity;
  const relativeGate =
    loudnessOf(absolute.reduce((sum, z) => sum + z, 0) / absolute.length) + RELATIVE_GATE_LU;
  const gated = absolute.filter((z) => loudnessOf(z) > relativeGate);
  if (gated.length === 0) return -Infinity;
  return loudnessOf(gated.reduce((sum, z) => sum + z, 0) / gated.length);
}

/** The highest sample magnitude, in dBFS (−Infinity for silence). */
export function peakDbfs(samples: Float64Array): number {
  let peak = 0;
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
  return peak === 0 ? -Infinity : 20 * Math.log10(peak);
}
