import { z } from "zod";

/*
 * The music beds a designed reel may carry (CompositionSpec.music.bed). They are ENMO's own:
 * packages/motion/scripts/make-music.ts writes each one by deterministic synthesis (no sample, no
 * licence), measures it to MUSIC_TARGET_LUFS and keeps it in packages/motion/music. A bed is a
 * loopable body of whole bars, then one riser bar that lands on a final hit, then a tail that
 * decays to silence. The designed composition back-times the bed: the body loops backward from the
 * hit so the hit lands on the end card's first frame whatever the reel's length, and the tail runs
 * out under the card (the end card is longer than the tail, so the music is silent before the
 * reel ends). The catalogue lives here, not in the motion package, because the Designer's output
 * schema names the beds and the API stores the choice.
 */

export const MUSIC_BED_IDS = ["pulse", "warm", "drive"] as const;
export const MusicBedId = z.enum(MUSIC_BED_IDS);
export type MusicBedId = z.infer<typeof MusicBedId>;

/** Whole bars in a bed's loopable body. */
export const MUSIC_BED_BODY_BARS = 8;
/** The decay after the hit, in seconds, generated into the file. */
export const MUSIC_BED_TAIL_SEC = 2.6;
/** The integrated loudness each bed is written at (ITU-R BS.1770-4), the platforms' reference. */
export const MUSIC_TARGET_LUFS = -14;
/** No sample peaks above this, so the hit never clips after the platforms' own processing. */
export const MUSIC_PEAK_DBFS = -1;

export interface MusicBed {
  id: MusicBedId;
  /** How the Designer is told about it: a title and the mood it carries. */
  title: string;
  mood: string;
  bpm: number;
  /** The file in packages/motion/music (AAC in an MP4 container, 48 kHz). */
  file: string;
  /** One bar in 4/4 at `bpm`, in seconds. */
  barSec: number;
  /** The loopable body: MUSIC_BED_BODY_BARS bars. */
  bodySec: number;
  /** Where the hit lands in the file: after the body and the riser bar. */
  hitSec: number;
  /** The whole file: body, riser bar and tail. */
  durationSec: number;
}

function bed(id: MusicBedId, title: string, mood: string, bpm: number): MusicBed {
  const barSec = 240 / bpm;
  const bodySec = barSec * MUSIC_BED_BODY_BARS;
  const hitSec = bodySec + barSec;
  return {
    id,
    title,
    mood,
    bpm,
    file: `${id}.m4a`,
    barSec,
    bodySec,
    hitSec,
    durationSec: hitSec + MUSIC_BED_TAIL_SEC,
  };
}

export const MUSIC_BEDS: Readonly<Record<MusicBedId, MusicBed>> = {
  pulse: bed(
    "pulse",
    "Pulse",
    "steady and confident: a soft kick on every beat, a low pad, a few bright plucks",
    100,
  ),
  warm: bed(
    "warm",
    "Warm",
    "unhurried and friendly: a rolling pluck arpeggio over a warm bass, brushed hats",
    88,
  ),
  drive: bed(
    "drive",
    "Drive",
    "quick and urgent: a driving eighth-note bass, claps, short lead stabs",
    120,
  ),
};

export function musicBed(id: MusicBedId): MusicBed {
  return MUSIC_BEDS[id];
}
