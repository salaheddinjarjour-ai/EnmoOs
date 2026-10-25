import { describe, expect, it } from "vitest";
import { buildZip, crc32, zipParts } from "./zip";

const text = (value: string) => new TextEncoder().encode(value);

/** Reads the archive back through its central directory, as an unzip tool would. */
function readZip(zip: Uint8Array): Array<{ name: string; data: string; crc: number }> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const end = zip.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const count = view.getUint16(end + 10, true);
  const centralSize = view.getUint32(end + 12, true);
  let at = view.getUint32(end + 16, true);
  expect(at + centralSize).toBe(end);

  const entries = [];
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    expect(view.getUint16(at + 8, true)).toBe(0x0800);
    const crc = view.getUint32(at + 16, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLength));

    expect(view.getUint32(local, true)).toBe(0x04034b50);
    const localName = view.getUint16(local + 26, true);
    const start = local + 30 + localName + view.getUint16(local + 28, true);
    const data = new TextDecoder().decode(zip.subarray(start, start + size));
    entries.push({ name, data, crc });
    at += 46 + nameLength;
  }
  return entries;
}

describe("crc32", () => {
  it("matches the standard check values", () => {
    expect(crc32(text(""))).toBe(0);
    expect(crc32(text("123456789"))).toBe(0xcbf43926);
    expect(crc32(text("hello"))).toBe(0x3610a686);
  });
});

describe("buildZip", () => {
  it("stores every file under its UTF-8 name, readable through the central directory", () => {
    const zip = buildZip(
      [
        { name: "ramadan/p3-s2-v2.png", data: text("first file") },
        { name: "باردا/frames/p1-frame-1.png", data: text("second") },
      ],
      new Date(2026, 9, 9, 12, 0, 0),
    );
    expect(readZip(zip)).toEqual([
      { name: "ramadan/p3-s2-v2.png", data: "first file", crc: crc32(text("first file")) },
      { name: "باردا/frames/p1-frame-1.png", data: "second", crc: crc32(text("second")) },
    ]);
  });

  it("hands the archive over in pieces that join to the same bytes, files untouched", () => {
    const data = text("kept as is");
    const entries = [{ name: "a.txt", data, crc: crc32(data) }];
    const at = new Date(2026, 9, 9, 12, 0, 0);
    const parts = zipParts(entries, at);
    expect(parts).toHaveLength(4);
    expect(parts[1]).toBe(data);
    const joined = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let offset = 0;
    for (const part of parts) {
      joined.set(part, offset);
      offset += part.length;
    }
    expect(joined).toEqual(buildZip(entries, at));
  });

  it("writes an empty archive as just the end record", () => {
    const zip = buildZip([]);
    expect(zip).toHaveLength(22);
    expect(readZip(zip)).toEqual([]);
  });

  it("stamps the files with an MS-DOS date and time", () => {
    const zip = buildZip([{ name: "a.txt", data: text("a") }], new Date(2026, 9, 9, 13, 45, 30));
    const view = new DataView(zip.buffer);
    expect(view.getUint16(10, true)).toBe((13 << 11) | (45 << 5) | 15);
    expect(view.getUint16(12, true)).toBe(((2026 - 1980) << 9) | (10 << 5) | 9);
  });
});
