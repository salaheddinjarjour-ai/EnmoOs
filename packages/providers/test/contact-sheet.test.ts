import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { designedSheetFrames, toDesignedProps } from "@enmo/motion/props";
import { DEFAULT_VISUAL_STYLE, MUSIC_BEDS, type CompositionSpec } from "@enmo/shared";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  LocalStorage,
  SHEET_TILE_HEIGHT,
  SHEET_TILE_WIDTH,
  composeContactSheet,
  ensureMusicBedStored,
  musicBedFile,
  musicBedKey,
  musicDir,
  renderDesignSheetPlaceholder,
} from "../src";

/*
 * The design review's contact sheet (imaging/contact-sheet.ts): rendered tiles tiled with labels,
 * and the placeholder sheet drawn from a spec when no engine can render; and the music beds' files
 * and their copy in Storage (video/music.ts).
 */

async function still(colour: string, width = 540, height = 960): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: colour } })
    .png()
    .toBuffer();
}

export function designSpec(): CompositionSpec {
  return {
    scenes: [
      {
        sceneIndex: 0,
        treatment: "push",
        cutIn: "cut",
        cards: [
          {
            startSec: 0.2,
            endSec: 1.8,
            lines: [
              {
                text: "Iftar's done",
                size: "large",
                emphasis: [
                  { wordIndex: 1, kind: "key", tone: "accent", icon: "none", kashidaSplit: 0 },
                ],
              },
            ],
            anim: "type",
            placement: "lower",
            stroke: "underline",
            strokeTone: "accent",
            punch: "soft",
            plate: false,
          },
        ],
        cutaway: { kind: "none", title: "", items: [] },
      },
      {
        sceneIndex: 1,
        treatment: "pull",
        cutIn: "punch",
        cards: [
          {
            startSec: 0.3,
            endSec: 1.9,
            lines: [
              { text: "Now the", size: "small", emphasis: [] },
              {
                text: "cold brew",
                size: "large",
                emphasis: [
                  { wordIndex: 0, kind: "pop", tone: "accent", icon: "none", kashidaSplit: 0 },
                ],
              },
            ],
            anim: "rise",
            placement: "middle",
            stroke: "none",
            strokeTone: "text",
            punch: "none",
            plate: true,
          },
        ],
        cutaway: { kind: "none", title: "", items: [] },
      },
    ],
    music: { bed: "pulse" },
    endCard: { headline: "Order on the app", line: "Qahwa Co", contact: "", theme: "dark" },
    notes: "Two cards, one idea each; the hit lands on the card.",
  };
}

describe("composeContactSheet", () => {
  it("tiles the frames three to a row at a third of the reel, a label under each", async () => {
    const tiles = [
      { image: await still("#1C2A3A"), label: "scene 1, card 1: Iftar's done" },
      { image: await still("#3A1C2A", 1080, 1920), label: "scene 2, card 1: Now the / cold brew" },
      { image: await still("#2A3A1C"), label: "end card" },
      { image: await still("#101010"), label: "x".repeat(200) },
    ];
    const sheet = await composeContactSheet(tiles);
    expect([sheet.columns, sheet.rows]).toEqual([3, 2]);
    const meta = await sharp(sheet.png).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["png", sheet.width, sheet.height]);
    expect(sheet.width).toBe(24 * 2 + 3 * SHEET_TILE_WIDTH + 2 * 24);
    expect(sheet.height).toBe(24 * 2 + 2 * (SHEET_TILE_HEIGHT + 64) + 24);
    // The first tile's pixels are the first still's colour.
    const { data } = await sharp(sheet.png)
      .extract({ left: 24 + 10, top: 24 + 10, width: 1, height: 1 })
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect([...data.subarray(0, 3)]).toEqual([0x1c, 0x2a, 0x3a]);
    // One tile fits on one row; the ground shows elsewhere.
    const one = await composeContactSheet([tiles[0]!]);
    expect([one.columns, one.rows]).toEqual([1, 1]);
    await expect(composeContactSheet([])).rejects.toThrow(/at least one tile/);
  });
});

describe("renderDesignSheetPlaceholder", () => {
  it("draws one tile per sheet frame from the spec, the end card last", async () => {
    const spec = designSpec();
    const props = toDesignedProps({
      clips: [0, 1].map((sceneIndex) => ({
        sceneIndex,
        kind: "IMAGE" as const,
        mimeType: "image/png",
        src: "http://127.0.0.1:9000/clip.png",
        durationSec: 2,
      })),
      spec,
      fonts: DEFAULT_VISUAL_STYLE.typography,
      palette: DEFAULT_VISUAL_STYLE.palette,
      brandName: "Qahwa Co",
      musicSrc: null,
    });
    const frames = designedSheetFrames(props);
    expect(frames.map((frame) => frame.sceneIndex)).toEqual([0, 1, -1]);
    const sheet = await renderDesignSheetPlaceholder({
      spec,
      frames,
      palette: DEFAULT_VISUAL_STYLE.palette,
      fonts: DEFAULT_VISUAL_STYLE.typography,
      brandName: "Qahwa Co",
    });
    expect([sheet.columns, sheet.rows]).toEqual([3, 1]);
    const meta = await sharp(sheet.png).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["png", sheet.width, sheet.height]);
    // The tiles carry words: a tile is not one flat colour.
    const tile = await sharp(sheet.png)
      .extract({ left: 24, top: 24, width: SHEET_TILE_WIDTH, height: SHEET_TILE_HEIGHT })
      .stats();
    expect(tile.channels.some((channel) => channel.stdev > 5)).toBe(true);
  });
});

describe("music beds", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "enmo-music-"));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("finds the beds in @enmo/motion's music directory, or where it is told", () => {
    expect(musicDir()).toBe(path.resolve(import.meta.dirname, "../../motion/music"));
    expect(musicBedFile("pulse")).toBe(path.join(musicDir(), MUSIC_BEDS.pulse.file));
    expect(musicBedFile("warm", dir)).toBe(path.join(dir, "warm.m4a"));
    expect(musicBedKey("drive")).toBe("motion/music/drive.m4a");
  });

  it("copies a bed into Storage once and returns where it is", async () => {
    const bytes = Buffer.from("not-really-aac");
    await writeFile(path.join(dir, "pulse.m4a"), bytes);
    const storage = new LocalStorage({ dir: path.join(dir, "files"), publicBaseUrl: "http://x/f" });
    const first = await ensureMusicBedStored(storage, "pulse", { musicDir: dir });
    expect(first).toEqual({
      key: "motion/music/pulse.m4a",
      url: "http://x/f/motion/music/pulse.m4a",
    });
    const stored = await storage.get(first.key);
    expect([stored?.contentType, stored?.body.equals(bytes)]).toEqual(["audio/mp4", true]);
    // Already there: not written again (the file may even be gone).
    await rm(path.join(dir, "pulse.m4a"));
    expect(await ensureMusicBedStored(storage, "pulse", { musicDir: dir })).toEqual(first);
    await expect(ensureMusicBedStored(storage, "warm", { musicDir: dir })).rejects.toThrow(
      /ENOENT/,
    );
  });
});
