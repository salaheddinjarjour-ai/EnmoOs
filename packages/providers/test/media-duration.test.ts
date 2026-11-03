import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mediaDurationSec } from "../src";

/*
 * A recording's length from its container header (the Footage shelf showed the mock transcript's
 * invented length instead: 0:21 for a 27.6 s clip). The files are built box by box here; with
 * FFMPEG_PATH set, real ffmpeg output is read too.
 */

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "enmo-duration-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function fileOf(name: string, content: Buffer): Promise<string> {
  const filePath = path.join(dir, name);
  await writeFile(filePath, content);
  return filePath;
}

/* ── ISO BMFF ── */

function box(type: string, body: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(8 + body.length);
  head.write(type, 4, "latin1");
  return Buffer.concat([head, body]);
}

/** A box whose size is written as 64 bits (size field 1), as large mdat boxes are. */
function largeBox(type: string, body: Buffer): Buffer {
  const head = Buffer.alloc(16);
  head.writeUInt32BE(1);
  head.write(type, 4, "latin1");
  head.writeBigUInt64BE(BigInt(16 + body.length), 8);
  return Buffer.concat([head, body]);
}

function mvhd(timescale: number, duration: number, version: 0 | 1 = 0): Buffer {
  const body = Buffer.alloc(version === 1 ? 112 : 100);
  body[0] = version;
  if (version === 1) {
    body.writeUInt32BE(timescale, 20);
    body.writeBigUInt64BE(BigInt(duration), 24);
  } else {
    body.writeUInt32BE(timescale, 12);
    body.writeUInt32BE(duration, 16);
  }
  return box("mvhd", body);
}

const ftyp = (brand: string) => box("ftyp", Buffer.from(`${brand}\0\0\0\0${brand}`, "latin1"));
const trak = box("trak", box("tkhd", Buffer.alloc(84)));

/* ── EBML ── */

function ebmlSize(size: number | "unknown"): Buffer {
  if (size === "unknown") return Buffer.from([0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
  const out = Buffer.alloc(4);
  out.writeUInt32BE(0x10000000 | size);
  return out;
}

/** An EBML element; every id used here has an even number of hex digits. */
function element(id: number, body: Buffer, size: number | "unknown" = body.length): Buffer {
  return Buffer.concat([Buffer.from(id.toString(16), "hex"), ebmlSize(size), body]);
}

const uint = (value: number, bytes: number) => {
  const out = Buffer.alloc(bytes);
  out.writeUIntBE(value, 0, bytes);
  return out;
};
const double = (value: number) => {
  const out = Buffer.alloc(8);
  out.writeDoubleBE(value);
  return out;
};
const float = (value: number) => {
  const out = Buffer.alloc(4);
  out.writeFloatBE(value);
  return out;
};

const EBML_HEADER = element(0x1a45dfa3, element(0x4282, Buffer.from("webm")));
const SEEK_HEAD = element(0x114d9b74, Buffer.alloc(24));
const VOID = element(0xec, Buffer.alloc(16));
const CLUSTER = element(0x1f43b675, Buffer.alloc(32));

function webm(info: Buffer[], segmentSize: "known" | "unknown" = "known"): Buffer {
  const children = Buffer.concat([
    SEEK_HEAD,
    VOID,
    element(0x1549a966, Buffer.concat(info)),
    CLUSTER,
  ]);
  return Buffer.concat([
    EBML_HEADER,
    element(0x18538067, children, segmentSize === "unknown" ? "unknown" : children.length),
  ]);
}

describe("mediaDurationSec", () => {
  it("reads an MP4's movie header, the 27.6 s clip the shelf showed as 0:21", async () => {
    const file = await fileOf(
      "clip.mp4",
      Buffer.concat([ftyp("isom"), box("moov", Buffer.concat([mvhd(1000, 27_600), trak]))]),
    );
    expect(await mediaDurationSec(file)).toBe(27.6);
  });

  it("finds moov after a large mdat, and reads 64-bit (version 1) headers", async () => {
    const file = await fileOf(
      "phone.mov",
      Buffer.concat([
        ftyp("qt  "),
        box("wide", Buffer.alloc(0)),
        largeBox("mdat", Buffer.alloc(4096)),
        box("moov", Buffer.concat([trak, mvhd(600, 18_780, 1)])),
      ]),
    );
    expect(await mediaDurationSec(file)).toBe(31.3);
  });

  it("reads an M4A voice note the same way", async () => {
    const file = await fileOf(
      "memo.m4a",
      Buffer.concat([ftyp("M4A "), box("moov", mvhd(44_100, 3_675_000))]),
    );
    expect(await mediaDurationSec(file)).toBe(83.333);
  });

  it("reads WebM and Matroska Info, in TimecodeScale units, with a 4- or 8-byte Duration", async () => {
    const scale = element(0x2ad7b1, uint(1_000_000, 3));
    expect(
      await mediaDurationSec(
        await fileOf("a.webm", webm([scale, element(0x4489, double(31_300))])),
      ),
    ).toBe(31.3);
    // A segment still of unknown size, a float Duration and a microsecond TimecodeScale.
    const micro = element(0x2ad7b1, uint(1000, 2));
    expect(
      await mediaDurationSec(
        await fileOf("b.mkv", webm([micro, element(0x4489, float(2_500_000))], "unknown")),
      ),
    ).toBe(2.5);
  });

  it("says nothing rather than guess", async () => {
    // A browser's MediaRecorder writes WebM without a Duration.
    const recorded = webm([element(0x2ad7b1, uint(1_000_000, 3))], "unknown");
    expect(await mediaDurationSec(await fileOf("note.webm", recorded))).toBeNull();
    // Not a container it knows, an MP4 cut off before its moov, a zero timescale, no file at all.
    expect(await mediaDurationSec(await fileOf("note.mp3", Buffer.from("hello voice")))).toBeNull();
    expect(
      await mediaDurationSec(
        await fileOf(
          "cut.mp4",
          Buffer.concat([ftyp("isom"), largeBox("mdat", Buffer.alloc(64))]).subarray(0, 60),
        ),
      ),
    ).toBeNull();
    expect(
      await mediaDurationSec(
        await fileOf("zero.mp4", Buffer.concat([ftyp("isom"), box("moov", mvhd(0, 1000))])),
      ),
    ).toBeNull();
    expect(await mediaDurationSec(path.join(dir, "missing.mp4"))).toBeNull();
    expect(await mediaDurationSec(await fileOf("empty.mp4", Buffer.alloc(0)))).toBeNull();
  });
});

const FFMPEG_PATH = process.env.FFMPEG_PATH?.trim() || null;

describe.skipIf(!FFMPEG_PATH)("mediaDurationSec on ffmpeg's own files", () => {
  const run = promisify(execFile);

  it.each([
    ["clip.mp4", ["-f", "lavfi", "-i", "testsrc=size=64x64:rate=10", "-c:v", "mpeg4"]],
    ["clip.mov", ["-f", "lavfi", "-i", "testsrc=size=64x64:rate=10", "-c:v", "mpeg4"]],
    [
      "clip.webm",
      ["-f", "lavfi", "-i", "testsrc=size=64x64:rate=10", "-c:v", "libvpx", "-b:v", "50k"],
    ],
    ["note.m4a", ["-f", "lavfi", "-i", "sine=frequency=440", "-c:a", "aac"]],
  ])(
    "reads %s within a frame of its length",
    async (name, input) => {
      const out = path.join(dir, name);
      await run(FFMPEG_PATH!, ["-hide_banner", "-loglevel", "error", ...input, "-t", "2.5", out]);
      const seconds = await mediaDurationSec(out);
      expect(seconds).not.toBeNull();
      expect(Math.abs(seconds! - 2.5)).toBeLessThan(0.11);
    },
    60_000,
  );
});
