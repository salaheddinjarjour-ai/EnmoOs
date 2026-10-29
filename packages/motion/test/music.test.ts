import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  MUSIC_BED_IDS,
  MUSIC_BEDS,
  MUSIC_PEAK_DBFS,
  MUSIC_TARGET_LUFS,
  type MusicBedId,
} from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { musicBedPath, musicDir } from "../src/music-files";

/*
 * The music beds scripts/make-music.ts wrote: one file per catalogue entry, in step with the
 * catalogue's timing, at the loudness and under the peak the catalogue promises (as the script
 * measured them when it wrote beds.json), and unchanged since (the hashes).
 */

interface BedRecord {
  id: MusicBedId;
  file: string;
  bpm: number;
  bodySec: number;
  hitSec: number;
  durationSec: number;
  lufs: number;
  encodedLufs: number | null;
  peakDbfs: number;
  bytes: number;
  sha256: string;
}

async function records(): Promise<BedRecord[]> {
  return JSON.parse(await readFile(path.join(musicDir(), "beds.json"), "utf8")) as BedRecord[];
}

describe("the music beds", () => {
  it("has one record per catalogue entry, in step with its timing", async () => {
    const beds = await records();
    expect(beds.map((bed) => bed.id)).toEqual([...MUSIC_BED_IDS]);
    for (const record of beds) {
      const bed = MUSIC_BEDS[record.id];
      expect(record.file).toBe(bed.file);
      expect(record.bpm).toBe(bed.bpm);
      expect(Math.abs(record.bodySec - bed.bodySec)).toBeLessThan(0.01);
      expect(Math.abs(record.hitSec - bed.hitSec)).toBeLessThan(0.01);
      expect(Math.abs(record.durationSec - bed.durationSec)).toBeLessThan(0.01);
    }
  });

  it("is at the target loudness, under the peak ceiling, and small", async () => {
    for (const record of await records()) {
      expect(Math.abs(record.lufs - MUSIC_TARGET_LUFS), record.id).toBeLessThan(0.5);
      if (record.encodedLufs !== null) {
        expect(Math.abs(record.encodedLufs - MUSIC_TARGET_LUFS), record.id).toBeLessThan(1);
      }
      expect(record.peakDbfs, record.id).toBeLessThanOrEqual(MUSIC_PEAK_DBFS + 0.01);
      expect(record.bytes, record.id).toBeLessThan(600_000);
    }
  });

  it("keeps each file where musicBedPath says, as the MP4 the script wrote", async () => {
    for (const record of await records()) {
      const file = musicBedPath(record.id);
      expect(path.basename(file)).toBe(record.file);
      const bytes = await readFile(file);
      expect(bytes.length).toBe(record.bytes);
      expect(bytes.subarray(4, 8).toString("ascii")).toBe("ftyp");
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(record.sha256);
    }
  });
});
