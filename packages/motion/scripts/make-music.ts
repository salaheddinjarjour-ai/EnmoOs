import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import {
  MUSIC_BEDS,
  MUSIC_BED_BODY_BARS,
  MUSIC_BED_TAIL_SEC,
  MUSIC_PEAK_DBFS,
  MUSIC_TARGET_LUFS,
  type MusicBed,
  type MusicBedId,
} from "@enmo/shared";
import { musicDir } from "../src/music-files";
import { integratedLoudness, peakDbfs } from "./music/loudness";
import {
  SAMPLE_RATE,
  Track,
  attackDecay,
  attackRelease,
  bandPass,
  dbToGain,
  decay,
  highPass,
  hz,
  lowPass,
  mix,
  mulberry32,
  noise,
  scale,
  samplesOf,
  shape,
  softLimit,
  tone,
  type Rng,
} from "./music/synth";
import { wavBytes } from "./music/wav";

/*
 * `pnpm exec tsx scripts/make-music.ts`: writes the music beds of @enmo/shared's MUSIC_BEDS into
 * packages/motion/music, by deterministic synthesis (so ENMO owns every note). Each bed is an
 * 8-bar body that loops without a seam (every event's tail wraps round to the body's start), a
 * riser bar, then the hit and a 2.6 s tail that decays to silence. The master is normalised to
 * MUSIC_TARGET_LUFS by the BS.1770-4 implementation in music/loudness.ts, soft-limited so no sample
 * passes MUSIC_PEAK_DBFS, encoded to AAC with the system ffmpeg, and measured again with ffmpeg's
 * ebur128 as a cross-check. music/beds.json records the numbers and the files' hashes.
 */

const run = promisify(execFile);
const FFMPEG = "/usr/bin/ffmpeg";

/* ─── Instruments ─────────────────────────────────────────────────────────────────────────────── */

function kick(soft: boolean): Float64Array {
  const body = tone({
    freq: soft ? 118 : 160,
    length: soft ? 0.5 : 0.4,
    envelope: decay(soft ? 0.16 : 0.12),
    pitch: (t) => Math.max(0.3, Math.exp(-t / 0.045)) * 1 + 0.3,
  });
  const low = lowPass(body, soft ? 220 : 400);
  return soft ? low : mix(low, scale(highPass(noise(0.012, mulberry32(7)), 2500), 0.25));
}

function hat(rng: Rng, brushed: boolean): Float64Array {
  const burst = noise(brushed ? 0.22 : 0.09, rng);
  const filtered = brushed ? bandPass(burst, 6500, 0.9) : highPass(burst, 7500);
  return shape(filtered, decay(brushed ? 0.07 : 0.025));
}

function shaker(rng: Rng): Float64Array {
  return shape(bandPass(noise(0.12, rng), 4200, 1.4), attackDecay(0.012, 0.03));
}

function clap(rng: Rng): Float64Array {
  const track = new Track(0.32);
  for (const [offset, gain] of [
    [0, 0.8],
    [0.011, 0.6],
    [0.023, 1],
  ] as const) {
    track.add(offset, shape(bandPass(noise(0.26, rng), 1300, 0.8), decay(0.075)), gain);
  }
  return track.samples;
}

function pluck(midi: number, length: number, bright: number): Float64Array {
  const raw = tone({
    freq: hz(midi),
    length,
    wave: "saw",
    harmonics: 16,
    envelope: attackDecay(0.004, 0.19),
  });
  return lowPass(raw, (t) => 450 + bright * 3800 * Math.exp(-t / 0.09));
}

function bass(midi: number, length: number, warm: boolean): Float64Array {
  const fundamental = tone({
    freq: hz(midi),
    length,
    envelope: attackRelease(0.006, 0.05, length),
  });
  const grit = tone({
    freq: hz(midi),
    length,
    wave: "saw",
    harmonics: 10,
    envelope: attackRelease(0.006, 0.05, length),
  });
  return mix(fundamental, lowPass(scale(grit, warm ? 0.22 : 0.4), warm ? 240 : 380));
}

function pad(notes: readonly number[], length: number, cutoff: number): Float64Array {
  const envelope = attackRelease(0.28, 0.22, length);
  const voices = notes.flatMap((midi) =>
    [-0.35, 0.35].map((cents, index) =>
      tone({
        freq: hz(midi) * 2 ** (cents / 1200),
        length,
        wave: "saw",
        harmonics: 20,
        envelope,
        phase: index * 1.3,
      }),
    ),
  );
  return lowPass(scale(mix(...voices), 1 / voices.length), cutoff);
}

function stab(notes: readonly number[], length: number, tau: number): Float64Array {
  const envelope = attackDecay(0.003, tau);
  const voices = notes.flatMap((midi) => [
    tone({ freq: hz(midi), length, wave: "saw", harmonics: 20, envelope }),
    tone({ freq: hz(midi) * 1.004, length, wave: "square", harmonics: 12, envelope }),
  ]);
  return lowPass(scale(mix(...voices), 1 / voices.length), (t) => 900 + 3200 * Math.exp(-t / 0.3));
}

/** The final hit: a thump, the tonic chord ringing out, a swell of air, a shimmer; all gone by the tail's end. */
function hit(tonic: readonly number[], tailSec: number, rng: Rng): Float64Array {
  const length = tailSec;
  const thump = lowPass(
    tone({
      freq: 72,
      length,
      envelope: decay(0.42),
      pitch: (t) => 0.5 + 0.5 * Math.exp(-t / 0.08),
    }),
    260,
  );
  const chord = stab([...tonic, tonic[0]! - 12], length, 0.75);
  const air = shape(highPass(noise(length, rng), 500), attackDecay(0.008, 0.38));
  const shimmer = tone({ freq: hz(tonic[0]! + 24), length, envelope: attackDecay(0.02, 0.9) });
  const mixed = mix(scale(thump, 1.1), scale(chord, 0.9), scale(air, 0.32), scale(shimmer, 0.12));
  // Whatever still rings at the end is faded out over the last 0.3 s, so the file ends in silence.
  return shape(mixed, (t) => (t > length - 0.3 ? Math.max(0, (length - t) / 0.3) : 1));
}

/** The riser bar: air sweeping up, a roll tightening, the dominant chord swelling, then a gap. */
function riser(
  dominant: readonly number[],
  barSec: number,
  rng: Rng,
  snare: (rng: Rng) => Float64Array,
): Float64Array {
  const track = new Track(barSec);
  const sweep = lowPass(noise(barSec, rng), (t) => 300 + 7700 * (t / barSec) ** 2);
  track.add(
    0,
    shape(sweep, (t) => 0.9 * (t / barSec) ** 2.2),
    0.55,
  );
  track.add(0, pad(dominant, barSec * 0.9, 1800), 0.5);
  const beat = barSec / 4;
  const rolls: number[] = [];
  for (let i = 0; i < 12; i += 1) rolls.push(i * (beat / 4));
  for (let i = 0; i < 8; i += 1) rolls.push(beat * 3 + i * (beat / 8));
  for (const [index, at] of rolls.entries()) {
    track.add(at, snare(rng), 0.25 + 0.55 * (index / rolls.length));
  }
  // The last eighth of a beat is silent: the hit lands out of a gap.
  return shape(track.samples, (t) => (t > barSec - beat / 8 ? 0 : 1));
}

/* ─── Arrangements ───────────────────────────────────────────────────────────────────────────── */

interface Arrangement {
  tonic: readonly number[];
  dominant: readonly number[];
  body(track: Track, bed: MusicBed, rng: Rng): void;
  snare(rng: Rng): Float64Array;
}

/** Bars of a 4/4 body, with the beat and sixteenth lengths. */
function grid(bed: MusicBed) {
  const beat = bed.barSec / 4;
  return { bars: MUSIC_BED_BODY_BARS, beat, sixteenth: beat / 4, bar: bed.barSec };
}

const ARRANGEMENTS: Readonly<Record<MusicBedId, Arrangement>> = {
  pulse: {
    tonic: [57, 60, 64],
    dominant: [52, 56, 59],
    snare: (rng) => clap(rng),
    body(track, bed, rng) {
      const { bars, beat, sixteenth, bar } = grid(bed);
      const chords = [
        [57, 60, 64],
        [53, 57, 60],
        [55, 60, 64],
        [55, 59, 62],
        [57, 60, 64],
        [53, 57, 60],
        [55, 60, 64],
        [52, 56, 59],
      ];
      const roots = [45, 41, 48, 43, 45, 41, 48, 40];
      const motif = [1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1];
      for (let b = 0; b < bars; b += 1) {
        const at = b * bar;
        const chord = chords[b]!;
        track.add(at, pad(chord, bar, 1100), 0.34);
        for (let q = 0; q < 4; q += 1) {
          track.addWrapped(at + q * beat, kick(true), 0.9);
          track.addWrapped(at + q * beat + beat / 2, hat(rng, false), 0.22);
          if (b >= 4) track.addWrapped(at + q * beat + beat / 4, hat(rng, false), 0.09);
          if (q === 0 || q === 2) {
            track.addWrapped(
              at + q * beat,
              bass(roots[b]! + (q === 2 ? 12 : 0), beat * 0.9, false),
              0.5,
            );
          }
        }
        let note = 0;
        for (let s = 0; s < 16; s += 1) {
          if (!motif[s]) continue;
          const midi = chord[note % chord.length]! + 12 + (s >= 8 ? 12 : 0);
          note += 1;
          track.addWrapped(at + s * sixteenth, pluck(midi, 0.42, 0.8), 0.26);
        }
      }
    },
  },
  warm: {
    tonic: [55, 59, 60, 64],
    dominant: [55, 59, 62, 67],
    snare: (rng) => shaker(rng),
    body(track, bed, rng) {
      const { bars, beat, bar } = grid(bed);
      const chords = [
        [55, 59, 60, 64],
        [57, 60, 64, 67],
        [53, 57, 60, 64],
        [55, 59, 62, 67],
      ];
      const roots = [36, 33, 41, 43];
      for (let b = 0; b < bars; b += 1) {
        const at = b * bar;
        const chord = chords[b % 4]!;
        track.add(at, pad(chord, bar, 800), 0.26);
        track.addWrapped(at, bass(roots[b % 4]!, beat * 1.4, true), 0.5);
        track.addWrapped(at + beat * 2.5, bass(roots[b % 4]! + 7, beat * 0.9, true), 0.32);
        track.addWrapped(at, kick(true), 0.5);
        track.addWrapped(at + beat * 2, kick(true), 0.36);
        const order = [0, 1, 2, 3, 2, 1, 0, 1];
        for (let e = 0; e < 8; e += 1) {
          const midi = chord[order[e]!]! + 12;
          track.addWrapped(at + e * (beat / 2), pluck(midi, 0.5, 0.45), 0.24);
          track.addWrapped(at + e * (beat / 2), hat(rng, true), 0.1 + (e % 2 === 0 ? 0.05 : 0));
          if (e % 2 === 1) track.addWrapped(at + e * (beat / 2), shaker(rng), 0.08);
        }
      }
    },
  },
  drive: {
    tonic: [52, 55, 59],
    dominant: [50, 54, 57],
    snare: (rng) => clap(rng),
    body(track, bed, rng) {
      const { bars, beat, sixteenth, bar } = grid(bed);
      const chords = [
        [52, 55, 59],
        [48, 52, 55],
        [55, 59, 62],
        [50, 54, 57],
      ];
      const roots = [40, 36, 43, 38];
      for (let b = 0; b < bars; b += 1) {
        const at = b * bar;
        const chord = chords[b % 4]!;
        const root = roots[b % 4]!;
        for (let q = 0; q < 4; q += 1) {
          track.addWrapped(at + q * beat, kick(false), 0.85);
          if (q === 1 || q === 3) track.addWrapped(at + q * beat, clap(rng), 0.42);
        }
        for (let e = 0; e < 8; e += 1) {
          const octave = e % 4 === 3 ? 12 : 0;
          track.addWrapped(at + e * (beat / 2), bass(root + octave, beat * 0.42, false), 0.42);
        }
        for (let s = 0; s < 16; s += 1) {
          track.addWrapped(at + s * sixteenth, hat(rng, false), s % 2 === 0 ? 0.2 : 0.11);
        }
        track.addWrapped(at + beat / 2, stab(chord, 0.3, 0.12), 0.3);
        track.addWrapped(at + beat * 3, stab(chord, 0.3, 0.12), 0.3);
        if (b % 2 === 1) {
          const line = [chord[2]! + 12, chord[1]! + 12, chord[0]! + 12, chord[2]! + 12];
          line.forEach((midi, index) => {
            track.addWrapped(at + beat * 3.5 + index * (beat / 8), pluck(midi, 0.3, 1), 0.28);
          });
        }
      }
    },
  },
};

/* ─── The pipeline ────────────────────────────────────────────────────────────────────────────── */

function concat(...parts: Float64Array[]): Float64Array {
  const out = new Float64Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function renderBed(bed: MusicBed): Float64Array {
  const arrangement = ARRANGEMENTS[bed.id];
  const rng = mulberry32(bed.bpm * 7919 + bed.id.length);
  const body = new Track(bed.bodySec);
  arrangement.body(body, bed, rng);
  const outro = riser(arrangement.dominant, bed.barSec, rng, (r) => arrangement.snare(r));
  const tail = hit(arrangement.tonic, MUSIC_BED_TAIL_SEC, rng);
  return concat(body.samples, outro, tail);
}

/** Brings the master to the target loudness under the peak ceiling, in a few passes. */
function master(samples: Float64Array): { samples: Float64Array; lufs: number; peak: number } {
  const ceiling = dbToGain(MUSIC_PEAK_DBFS);
  let current = samples;
  for (let pass = 0; pass < 4; pass += 1) {
    const loudness = integratedLoudness(current, SAMPLE_RATE);
    const gain = dbToGain(MUSIC_TARGET_LUFS - loudness);
    current = softLimit(scale(current, gain), ceiling);
    if (Math.abs(integratedLoudness(current, SAMPLE_RATE) - MUSIC_TARGET_LUFS) < 0.1) break;
  }
  return {
    samples: current,
    lufs: integratedLoudness(current, SAMPLE_RATE),
    peak: peakDbfs(current),
  };
}

async function encode(wav: string, out: string): Promise<void> {
  await run(FFMPEG, [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    wav,
    "-c:a",
    "aac",
    "-b:a",
    "160k",
    out,
  ]);
}

/** ffmpeg's own integrated loudness of the encoded file, as a cross-check of music/loudness.ts. */
async function encodedLoudness(file: string): Promise<number | null> {
  const { stderr } = await run(FFMPEG, [
    "-hide_banner",
    "-nostats",
    "-i",
    file,
    "-af",
    "ebur128=framelog=quiet",
    "-f",
    "null",
    "-",
  ]);
  const match = /I:\s*(-?\d+(?:\.\d+)?)\s*LUFS/.exec(stderr);
  return match ? Number(match[1]) : null;
}

interface BedRecord {
  id: MusicBedId;
  file: string;
  bpm: number;
  bodySec: number;
  hitSec: number;
  durationSec: number;
  /** Integrated loudness of the master (music/loudness.ts, BS.1770-4). */
  lufs: number;
  /** ffmpeg ebur128 on the encoded file; null when it could not be read. */
  encodedLufs: number | null;
  peakDbfs: number;
  bytes: number;
  sha256: string;
}

async function main(): Promise<void> {
  const outDir = musicDir();
  await mkdir(outDir, { recursive: true });
  const scratch = await mkdtemp(path.join(tmpdir(), "enmo-music-"));
  const records: BedRecord[] = [];
  try {
    for (const bed of Object.values(MUSIC_BEDS)) {
      const started = performance.now();
      const mastered = master(renderBed(bed));
      const wav = path.join(scratch, `${bed.id}.wav`);
      await writeFile(wav, wavBytes(mastered.samples, SAMPLE_RATE));
      const out = path.join(outDir, bed.file);
      await encode(wav, out);
      const bytes = await readFile(out);
      const record: BedRecord = {
        id: bed.id,
        file: bed.file,
        bpm: bed.bpm,
        bodySec: bed.bodySec,
        hitSec: bed.hitSec,
        durationSec: mastered.samples.length / SAMPLE_RATE,
        lufs: Math.round(mastered.lufs * 100) / 100,
        encodedLufs: await encodedLoudness(out),
        peakDbfs: Math.round(mastered.peak * 100) / 100,
        bytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      };
      records.push(record);
      const seconds = ((performance.now() - started) / 1000).toFixed(1);
      console.log(
        `${bed.id}: ${record.durationSec.toFixed(2)} s, ${record.lufs} LUFS (ffmpeg ${record.encodedLufs ?? "?"}), peak ${record.peakDbfs} dBFS, ${(bytes.length / 1024).toFixed(0)} KB in ${seconds}s`,
      );
      if (samplesOf(bed.hitSec) !== samplesOf(bed.bodySec) + samplesOf(bed.barSec)) {
        console.warn(`${bed.id}: the hit is a sample off the catalogue (rounding)`);
      }
    }
    await writeFile(path.join(outDir, "beds.json"), `${JSON.stringify(records, null, 2)}\n`);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

await main();
