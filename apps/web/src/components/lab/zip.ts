/*
 * A minimal ZIP writer for ENMO Lab's "Download all" (UI revision R17): stored entries only (no
 * compression; images and video are compressed already), UTF-8 names, no ZIP64. Written here
 * instead of adding a dependency, and pure, so it is unit-tested.
 *
 * zipParts returns the archive as a list of pieces (each header, each file as it is, the central
 * directory and the end record), so `new Blob(parts)` never needs one contiguous copy of every
 * file. buildZip joins them, for tests and small archives.
 */

export interface ZipEntry {
  /** Path inside the archive, `/`-separated. */
  name: string;
  data: Uint8Array<ArrayBuffer>;
  modified?: Date;
  /** The data's CRC-32 when the caller already has it (computed as each file arrived). */
  crc?: number;
}

/** Classic ZIP's limits; past them an archive needs ZIP64, which this writer doesn't do. */
export const ZIP_MAX_ENTRIES = 0xffff;
export const ZIP_MAX_BYTES = 0xffffffff;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** MS-DOS date and time, as ZIP headers store them (local time, two-second resolution). */
function dosDateTime(date: Date): { time: number; date: number } {
  const year = Math.min(Math.max(date.getFullYear(), 1980), 2107);
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

/** Bit 11: the names are UTF-8 (client and campaign names may be Arabic). */
const UTF8_FLAG = 0x0800;
const VERSION = 20;

/** A little-endian writer over one small buffer (a header or a record). */
function record(size: number) {
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  let at = 0;
  return {
    bytes,
    u16(value: number) {
      view.setUint16(at, value, true);
      at += 2;
    },
    u32(value: number) {
      view.setUint32(at, value >>> 0, true);
      at += 4;
    },
    put(value: Uint8Array) {
      bytes.set(value, at);
      at += value.length;
    },
  };
}

export function zipParts(
  entries: readonly ZipEntry[],
  now: Date = new Date(),
): Uint8Array<ArrayBuffer>[] {
  if (entries.length > ZIP_MAX_ENTRIES) {
    throw new RangeError(`A zip holds at most ${ZIP_MAX_ENTRIES} files`);
  }
  const encoder = new TextEncoder();
  const prepared = entries.map((entry) => ({
    name: encoder.encode(entry.name),
    data: entry.data,
    crc: entry.crc ?? crc32(entry.data),
    stamp: dosDateTime(entry.modified ?? now),
  }));
  const localSize = prepared.reduce((sum, e) => sum + 30 + e.name.length + e.data.length, 0);
  const centralSize = prepared.reduce((sum, e) => sum + 46 + e.name.length, 0);
  if (localSize + centralSize + 22 > ZIP_MAX_BYTES) {
    throw new RangeError("The files are too large for one zip");
  }

  const parts: Uint8Array<ArrayBuffer>[] = [];
  const offsets: number[] = [];
  let offset = 0;
  for (const e of prepared) {
    offsets.push(offset);
    const header = record(30 + e.name.length);
    header.u32(0x04034b50);
    header.u16(VERSION);
    header.u16(UTF8_FLAG);
    header.u16(0); // stored
    header.u16(e.stamp.time);
    header.u16(e.stamp.date);
    header.u32(e.crc);
    header.u32(e.data.length);
    header.u32(e.data.length);
    header.u16(e.name.length);
    header.u16(0);
    header.put(e.name);
    parts.push(header.bytes, e.data);
    offset += header.bytes.length + e.data.length;
  }

  const central = record(centralSize);
  prepared.forEach((e, index) => {
    central.u32(0x02014b50);
    central.u16(VERSION);
    central.u16(VERSION);
    central.u16(UTF8_FLAG);
    central.u16(0);
    central.u16(e.stamp.time);
    central.u16(e.stamp.date);
    central.u32(e.crc);
    central.u32(e.data.length);
    central.u32(e.data.length);
    central.u16(e.name.length);
    central.u16(0); // extra
    central.u16(0); // comment
    central.u16(0); // disk
    central.u16(0); // internal attributes
    central.u32(0); // external attributes
    central.u32(offsets[index]!);
    central.put(e.name);
  });

  const end = record(22);
  end.u32(0x06054b50);
  end.u16(0);
  end.u16(0);
  end.u16(prepared.length);
  end.u16(prepared.length);
  end.u32(centralSize);
  end.u32(offset);
  end.u16(0);
  parts.push(central.bytes, end.bytes);
  return parts;
}

/** The whole archive as one buffer (tests, small archives). */
export function buildZip(
  entries: readonly ZipEntry[],
  now: Date = new Date(),
): Uint8Array<ArrayBuffer> {
  const parts = zipParts(entries, now);
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
