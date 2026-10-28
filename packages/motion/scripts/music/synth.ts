/*
 * A small deterministic synthesiser for the music beds: oscillators by additive synthesis (so
 * nothing aliases), noise from a seeded generator, one-pole and biquad filters, envelopes, and a
 * track that events are added to at a time, wrapping round the loop end when asked. Everything is
 * mono Float64Array at SAMPLE_RATE; nothing here is random beyond the seed.
 */

export const SAMPLE_RATE = 48_000;

export function seconds(samples: number): number {
  return samples / SAMPLE_RATE;
}

export function samplesOf(sec: number): number {
  return Math.round(sec * SAMPLE_RATE);
}

/** MIDI note number to frequency. */
export function hz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

export function dbToGain(db: number): number {
  return 10 ** (db / 20);
}

/* ─── Random ──────────────────────────────────────────────────────────────────────────────────── */

export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/* ─── Envelopes ───────────────────────────────────────────────────────────────────────────────── */

export type Envelope = (t: number) => number;

/** 1 at t = 0 decaying with time constant `tau` (seconds). */
export function decay(tau: number): Envelope {
  return (t) => Math.exp(-t / tau);
}

/** A linear attack over `attack` seconds, then an exponential decay from there. */
export function attackDecay(attack: number, tau: number): Envelope {
  return (t) => (t < attack ? t / attack : Math.exp(-(t - attack) / tau));
}

/** Attack, hold at 1, then a release ending at `length`. */
export function attackRelease(attack: number, release: number, length: number): Envelope {
  return (t) => {
    if (t < attack) return t / attack;
    if (t > length - release) return Math.max(0, (length - t) / release);
    return 1;
  };
}

/* ─── Oscillators ─────────────────────────────────────────────────────────────────────────────── */

export type Wave = "sine" | "saw" | "triangle" | "square";

/** The highest harmonic kept, so nothing lands above 18 kHz. */
function harmonicsFor(freq: number, cap: number): number {
  return Math.max(1, Math.min(cap, Math.floor(18_000 / freq)));
}

export interface ToneOptions {
  freq: number;
  length: number;
  wave?: Wave;
  envelope: Envelope;
  /** Multiplies the frequency over time (a kick's pitch drop); default 1. */
  pitch?: (t: number) => number;
  /** Harmonics cap for the additive waves (cost vs brightness). */
  harmonics?: number;
  phase?: number;
}

/** One voice, additively synthesised, shaped by its envelope. */
export function tone(options: ToneOptions): Float64Array {
  const n = samplesOf(options.length);
  const out = new Float64Array(n);
  const wave = options.wave ?? "sine";
  const count = wave === "sine" ? 1 : harmonicsFor(options.freq, options.harmonics ?? 24);
  const partials: { k: number; gain: number }[] = [];
  for (let k = 1; k <= count; k += 1) {
    if (wave === "saw") partials.push({ k, gain: 1 / k });
    else if (wave === "square" && k % 2 === 1) partials.push({ k, gain: 1 / k });
    else if (wave === "triangle" && k % 2 === 1) {
      partials.push({ k, gain: ((k - 1) % 4 === 0 ? 1 : -1) / (k * k) });
    } else if (wave === "sine" && k === 1) partials.push({ k, gain: 1 });
  }
  const norm = partials.reduce((sum, p) => sum + Math.abs(p.gain), 0);
  let phase = options.phase ?? 0;
  for (let i = 0; i < n; i += 1) {
    const t = i / SAMPLE_RATE;
    const freq = options.freq * (options.pitch ? options.pitch(t) : 1);
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    let sample = 0;
    for (const p of partials) sample += p.gain * Math.sin(phase * p.k);
    out[i] = (sample / norm) * options.envelope(t);
  }
  return out;
}

/** White noise in [-1, 1]. */
export function noise(length: number, rng: Rng): Float64Array {
  const out = new Float64Array(samplesOf(length));
  for (let i = 0; i < out.length; i += 1) out[i] = rng() * 2 - 1;
  return out;
}

/* ─── Filters ─────────────────────────────────────────────────────────────────────────────────── */

/** A one-pole low-pass; `cutoff` may vary over time (Hz). */
export function lowPass(
  input: Float64Array,
  cutoff: number | ((t: number) => number),
): Float64Array {
  const out = new Float64Array(input.length);
  let y = 0;
  for (let i = 0; i < input.length; i += 1) {
    const fc = typeof cutoff === "number" ? cutoff : cutoff(i / SAMPLE_RATE);
    const a = 1 - Math.exp((-2 * Math.PI * fc) / SAMPLE_RATE);
    y += a * (input[i]! - y);
    out[i] = y;
  }
  return out;
}

/** A one-pole high-pass. */
export function highPass(input: Float64Array, cutoff: number): Float64Array {
  const low = lowPass(input, cutoff);
  const out = new Float64Array(input.length);
  for (let i = 0; i < input.length; i += 1) out[i] = input[i]! - low[i]!;
  return out;
}

/** An RBJ band-pass biquad (constant skirt gain). */
export function bandPass(input: Float64Array, centre: number, q: number): Float64Array {
  const w0 = (2 * Math.PI * centre) / SAMPLE_RATE;
  const alpha = Math.sin(w0) / (2 * q);
  const b0 = alpha;
  const b1 = 0;
  const b2 = -alpha;
  const a0 = 1 + alpha;
  const a1 = -2 * Math.cos(w0);
  const a2 = 1 - alpha;
  const out = new Float64Array(input.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < input.length; i += 1) {
    const x0 = input[i]!;
    const y0 = (b0 / a0) * x0 + (b1 / a0) * x1 + (b2 / a0) * x2 - (a1 / a0) * y1 - (a2 / a0) * y2;
    out[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }
  return out;
}

/* ─── Shaping ─────────────────────────────────────────────────────────────────────────────────── */

export function scale(input: Float64Array, gain: number): Float64Array {
  const out = new Float64Array(input.length);
  for (let i = 0; i < input.length; i += 1) out[i] = input[i]! * gain;
  return out;
}

export function shape(input: Float64Array, envelope: Envelope): Float64Array {
  const out = new Float64Array(input.length);
  for (let i = 0; i < input.length; i += 1) out[i] = input[i]! * envelope(i / SAMPLE_RATE);
  return out;
}

export function mix(...parts: Float64Array[]): Float64Array {
  const length = Math.max(...parts.map((part) => part.length));
  const out = new Float64Array(length);
  for (const part of parts) {
    for (let i = 0; i < part.length; i += 1) out[i] = out[i]! + part[i]!;
  }
  return out;
}

/** A gentle saturation that keeps the hit from spiking: tanh above the knee. */
export function softLimit(input: Float64Array, ceiling: number): Float64Array {
  const knee = ceiling * 0.7;
  const room = ceiling - knee;
  const out = new Float64Array(input.length);
  for (let i = 0; i < input.length; i += 1) {
    const x = input[i]!;
    const magnitude = Math.abs(x);
    out[i] =
      magnitude <= knee ? x : Math.sign(x) * (knee + room * Math.tanh((magnitude - knee) / room));
  }
  return out;
}

/* ─── The track ───────────────────────────────────────────────────────────────────────────────── */

/** A mono buffer events are added to at a time, in seconds. */
export class Track {
  readonly samples: Float64Array;

  constructor(length: number) {
    this.samples = new Float64Array(samplesOf(length));
  }

  /** Adds `event` from `at` seconds; what runs past the end is dropped. */
  add(at: number, event: Float64Array, gain = 1): void {
    const start = samplesOf(at);
    for (let i = 0; i < event.length; i += 1) {
      const index = start + i;
      if (index >= this.samples.length) break;
      if (index >= 0) this.samples[index] = this.samples[index]! + event[i]! * gain;
    }
  }

  /**
   * Adds `event` from `at` seconds, wrapping round the end: a tail that crosses the loop's end
   * continues at its start, so the loop joins itself without a click.
   */
  addWrapped(at: number, event: Float64Array, gain = 1): void {
    const start = samplesOf(at);
    const length = this.samples.length;
    for (let i = 0; i < event.length; i += 1) {
      const index = (start + i) % length;
      this.samples[index] = this.samples[index]! + event[i]! * gain;
    }
  }
}
