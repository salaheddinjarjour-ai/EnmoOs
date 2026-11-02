import { constants, inflateRawSync, inflateSync } from "node:zlib";
import { parseCsv, type OnboardingDocumentKind, type OnboardingPage } from "@enmo/shared";

/*
 * What a client's files say, read by code (roadmap item 2). Pure and deterministic: the same
 * bytes always give the same pages, so the model that proposes the profile always works from the
 * same text. No dependency: a PDF is read from its own objects (Flate streams, the text operators,
 * ToUnicode maps for fonts that show glyph ids), Word, PowerPoint and Excel files through a small
 * ZIP reader and their XML, CSV through the shared parser. Every scanner is one pass with hard
 * limits, because the input is a stranger's file. A file that cannot be read throws
 * UnreadableError with a reason the team can act on; it is listed, never skipped in silence.
 */

export class UnreadableError extends Error {
  override readonly name = "UnreadableError";
}

export const READ_LIMITS = {
  /** The largest file read into memory. */
  fileBytes: 64 * 1024 * 1024,
  /** The largest decompressed stream or zip entry. */
  inflatedBytes: 64 * 1024 * 1024,
  /** Pages, slides or sheets per document. */
  pages: 400,
  /** Rows read per sheet. */
  rowsPerSheet: 500,
  /** Characters per page of plain text. */
  textPageChars: 4_000,
} as const;

export interface ReadDocument {
  kind: OnboardingDocumentKind;
  pages: OnboardingPage[];
}

const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const PPTX_TYPE = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** The kind of document a stored upload is, from its type (the name only breaks a tie). */
export function documentKindOf(mimeType: string, fileName: string): OnboardingDocumentKind | null {
  const type = mimeType.split(";")[0]!.trim().toLowerCase();
  const extension = fileName.toLowerCase().split(".").pop() ?? "";
  if (type === "application/pdf") return "pdf";
  if (type === DOCX_TYPE) return "docx";
  if (type === PPTX_TYPE) return "pptx";
  if (type === XLSX_TYPE) return "xlsx";
  if (type === "text/csv") return "csv";
  if (type === "text/plain" || type === "text/markdown")
    return extension === "csv" ? "csv" : "text";
  if (type.startsWith("image/")) return "image";
  if (type.startsWith("video/")) return "video";
  if (type.startsWith("audio/")) return "audio";
  return null;
}

/** The pages of a document's text. Pictures, videos and voice notes have none: they are read elsewhere. */
export function readDocument(kind: OnboardingDocumentKind, bytes: Buffer): ReadDocument {
  if (bytes.length > READ_LIMITS.fileBytes) {
    throw new UnreadableError(
      `The file is larger than ${Math.round(READ_LIMITS.fileBytes / 1024 / 1024)} MB, so it was not read.`,
    );
  }
  switch (kind) {
    case "pdf":
      return { kind, pages: readPdf(bytes) };
    case "docx":
      return { kind, pages: readDocx(bytes) };
    case "pptx":
      return { kind, pages: readPptx(bytes) };
    case "xlsx":
      return { kind, pages: readXlsx(bytes) };
    case "csv":
      return { kind, pages: readCsv(bytes.toString("utf8")) };
    case "text":
      return { kind, pages: readText(bytes.toString("utf8")) };
    case "image":
    case "video":
    case "audio":
      return { kind, pages: [] };
  }
}

/* ─── Text ──────────────────────────────────────────────────────────────────────────────────── */

/** A character class of code-point ranges, built without escapes so no editor can mangle it. */
function charClass(ranges: readonly (readonly [number, number])[]): RegExp {
  const body = ranges
    .map(([from, to]) =>
      from === to
        ? String.fromCharCode(from)
        : `${String.fromCharCode(from)}-${String.fromCharCode(to)}`,
    )
    .join("");
  return new RegExp(`[${body}]`, "g");
}

/** Control characters, the soft hyphen, zero-width and direction marks, the byte-order mark. */
const INVISIBLE = charClass([
  [0x0000, 0x0008],
  [0x000b, 0x000c],
  [0x000e, 0x001f],
  [0x007f, 0x009f],
  [0x00ad, 0x00ad],
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x2069],
  [0xfeff, 0xfeff],
]);
const BOM = new RegExp(`^${String.fromCharCode(0xfeff)}`);

/**
 * One readable line: control characters and direction marks out, runs of spaces collapsed. Tabs
 * stay (they separate a sheet's cells) but carry no spaces around them.
 */
function cleanLine(text: string): string {
  return text
    .replace(INVISIBLE, " ")
    .replace(/ +/g, " ")
    .replace(/ ?\t ?/g, "\t")
    .trim();
}

/** Lines of text as one page's text: cleaned, empties dropped. */
function pageText(lines: readonly string[]): string {
  return lines.map(cleanLine).filter(Boolean).join("\n");
}

function readText(text: string): OnboardingPage[] {
  const body = text.replace(BOM, "").replace(/\r\n?/g, "\n");
  const chunks = body.includes("\f") ? body.split("\f") : [body];
  const pages: OnboardingPage[] = [];
  for (const chunk of chunks) {
    const lines = chunk.split("\n");
    let current: string[] = [];
    let length = 0;
    const flush = () => {
      const content = pageText(current);
      if (content)
        pages.push({ page: pages.length + 1, label: `p. ${pages.length + 1}`, text: content });
      current = [];
      length = 0;
    };
    for (const line of lines) {
      if (length + line.length > READ_LIMITS.textPageChars && current.length > 0) flush();
      current.push(line);
      length += line.length + 1;
    }
    flush();
    if (pages.length >= READ_LIMITS.pages) break;
  }
  return pages;
}

function readCsv(text: string): OnboardingPage[] {
  if (text.includes("�")) {
    throw new UnreadableError(
      "The file is not UTF-8; save the sheet as CSV UTF-8 and upload it again.",
    );
  }
  const rows = parseCsv(text.replace(BOM, ""))
    .slice(0, READ_LIMITS.rowsPerSheet)
    .map((cells) =>
      cells
        .map((cell) => cleanLine(cell))
        .join("\t")
        .replace(/\t+$/, ""),
    );
  const content = pageText(rows);
  return content ? [{ page: 1, label: "sheet 1", text: content }] : [];
}

/* ─── ZIP (the Office formats are zipped XML) ──────────────────────────────────────────────── */

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  offset: number;
}

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

/** The central directory of a zip file: every entry by name. */
export function zipEntries(buffer: Buffer): Map<string, ZipEntry> {
  const floor = Math.max(0, buffer.length - 22 - 65_535);
  let eocd = -1;
  for (let i = buffer.length - 22; i >= floor; i -= 1) {
    if (buffer.readUInt32LE(i) === EOCD_SIGNATURE) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new UnreadableError("The file is not a zip archive (Office files are).");
  const count = buffer.readUInt16LE(eocd + 10);
  const directorySize = buffer.readUInt32LE(eocd + 12);
  const directoryOffset = buffer.readUInt32LE(eocd + 16);
  if (count === 0xffff || directoryOffset === 0xffffffff || directorySize === 0xffffffff) {
    throw new UnreadableError("Zip64 archives are not read.");
  }
  if (directoryOffset + directorySize > buffer.length) {
    throw new UnreadableError("The zip archive is cut short.");
  }
  const entries = new Map<string, ZipEntry>();
  let p = directoryOffset;
  for (let i = 0; i < count; i += 1) {
    if (p + 46 > buffer.length || buffer.readUInt32LE(p) !== CENTRAL_SIGNATURE) {
      throw new UnreadableError("The zip archive's directory is damaged.");
    }
    const method = buffer.readUInt16LE(p + 10);
    const compressedSize = buffer.readUInt32LE(p + 20);
    const size = buffer.readUInt32LE(p + 24);
    const nameLength = buffer.readUInt16LE(p + 28);
    const extraLength = buffer.readUInt16LE(p + 30);
    const commentLength = buffer.readUInt16LE(p + 32);
    const offset = buffer.readUInt32LE(p + 42);
    const name = buffer.subarray(p + 46, p + 46 + nameLength).toString("utf8");
    entries.set(name, { name, method, compressedSize, size, offset });
    p += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/** One entry's bytes, inflated. */
export function zipRead(buffer: Buffer, entry: ZipEntry): Buffer {
  const p = entry.offset;
  if (p + 30 > buffer.length || buffer.readUInt32LE(p) !== LOCAL_SIGNATURE) {
    throw new UnreadableError(`The zip entry ${entry.name} is damaged.`);
  }
  if (entry.size > READ_LIMITS.inflatedBytes) {
    throw new UnreadableError(`The zip entry ${entry.name} is too large to read.`);
  }
  const nameLength = buffer.readUInt16LE(p + 26);
  const extraLength = buffer.readUInt16LE(p + 28);
  const start = p + 30 + nameLength + extraLength;
  const data = buffer.subarray(start, Math.min(buffer.length, start + entry.compressedSize));
  if (entry.method === 0) return Buffer.from(data);
  if (entry.method === 8) {
    try {
      return inflateRawSync(data, { maxOutputLength: READ_LIMITS.inflatedBytes });
    } catch {
      throw new UnreadableError(`The zip entry ${entry.name} could not be decompressed.`);
    }
  }
  throw new UnreadableError(`The zip entry ${entry.name} uses a compression that is not read.`);
}

function zipText(buffer: Buffer, entries: Map<string, ZipEntry>, name: string): string | null {
  const entry = entries.get(name);
  return entry ? zipRead(buffer, entry).toString("utf8") : null;
}

/* ─── XML ───────────────────────────────────────────────────────────────────────────────────── */

const XML_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

export function decodeXml(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|[a-z]{2,4});/g, (whole, body: string) => {
    if (body.startsWith("#")) {
      const code = body[1] === "x" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
        ? String.fromCodePoint(code)
        : "";
    }
    return XML_ENTITIES[body] ?? whole;
  });
}

/** The text inside every `<tag …>…</tag>` (tags do not nest for the ones read here). */
function tagTexts(xml: string, tag: string): string[] {
  const found: string[] = [];
  const pattern = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "g");
  for (const match of xml.matchAll(pattern)) found.push(decodeXml(match[1] ?? ""));
  return found;
}

/** Every `<tag …>…</tag>` block, outer markup included. */
function blocks(xml: string, tag: string): string[] {
  const found: string[] = [];
  const pattern = new RegExp(`<${tag}(?:\\s[^>]*)?>[\\s\\S]*?</${tag}>`, "g");
  for (const match of xml.matchAll(pattern)) found.push(match[0]);
  return found;
}

function attribute(tag: string, name: string): string | null {
  const match = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return match ? decodeXml(match[1] ?? "") : null;
}

/* ─── Word ──────────────────────────────────────────────────────────────────────────────────── */

const PAGE_BREAK = /<w:br\s[^>]*w:type="page"[^>]*\/>|<w:lastRenderedPageBreak\s*\/>/;

function readDocx(bytes: Buffer): OnboardingPage[] {
  const entries = zipEntries(bytes);
  const xml = zipText(bytes, entries, "word/document.xml");
  if (xml === null) throw new UnreadableError("The file has no Word document inside it.");
  const pages: string[][] = [[]];
  for (const paragraph of blocks(xml, "w:p")) {
    const current = pages[pages.length - 1]!;
    if (PAGE_BREAK.test(paragraph) && current.length > 0) {
      if (pages.length >= READ_LIMITS.pages) break;
      pages.push([]);
    }
    const runs = paragraph.replace(/<w:tab\s*\/>/g, "\t").replace(/<w:br\s*\/>/g, "\n");
    const text = tagTexts(runs, "w:t").join("");
    if (text.trim()) pages[pages.length - 1]!.push(...text.split("\n"));
  }
  return pages
    .map((lines) => pageText(lines))
    .filter(Boolean)
    .map((text, index) => ({ page: index + 1, label: `p. ${index + 1}`, text }));
}

/* ─── PowerPoint ────────────────────────────────────────────────────────────────────────────── */

function readPptx(bytes: Buffer): OnboardingPage[] {
  const entries = zipEntries(bytes);
  const slides = [...entries.keys()]
    .map((name) => ({ name, number: Number(/^ppt\/slides\/slide(\d+)\.xml$/.exec(name)?.[1]) }))
    .filter((slide) => Number.isInteger(slide.number))
    .sort((a, b) => a.number - b.number)
    .slice(0, READ_LIMITS.pages);
  if (slides.length === 0) throw new UnreadableError("The file has no slides inside it.");
  const pages: OnboardingPage[] = [];
  for (const slide of slides) {
    const xml = zipText(bytes, entries, slide.name) ?? "";
    const lines = blocks(xml, "a:p").map((paragraph) => tagTexts(paragraph, "a:t").join(""));
    const text = pageText(lines);
    if (text) pages.push({ page: slide.number, label: `slide ${slide.number}`, text });
  }
  return pages;
}

/* ─── Excel ─────────────────────────────────────────────────────────────────────────────────── */

function sharedStrings(bytes: Buffer, entries: Map<string, ZipEntry>): string[] {
  const xml = zipText(bytes, entries, "xl/sharedStrings.xml");
  if (xml === null) return [];
  return blocks(xml, "si").map((item) => tagTexts(item, "t").join(""));
}

/** Sheet names in workbook order, each with the worksheet entry it points at. */
function workbookSheets(
  bytes: Buffer,
  entries: Map<string, ZipEntry>,
): { name: string; entry: string }[] {
  const workbook = zipText(bytes, entries, "xl/workbook.xml") ?? "";
  const rels = zipText(bytes, entries, "xl/_rels/workbook.xml.rels") ?? "";
  const targets = new Map<string, string>();
  for (const tag of rels.match(/<Relationship\s[^>]*\/?>/g) ?? []) {
    const id = attribute(tag, "Id");
    const target = attribute(tag, "Target");
    if (id && target) targets.set(id, target.replace(/^\/?(xl\/)?/, "xl/"));
  }
  const sheets: { name: string; entry: string }[] = [];
  for (const tag of workbook.match(/<sheet\s[^>]*\/?>/g) ?? []) {
    const name = attribute(tag, "name") ?? `Sheet ${sheets.length + 1}`;
    const id = attribute(tag, "r:id");
    const entry = id ? targets.get(id) : undefined;
    if (entry && entries.has(entry)) sheets.push({ name, entry });
  }
  if (sheets.length === 0) {
    // No workbook map: the worksheets by number.
    for (const name of [...entries.keys()].sort()) {
      const number = /^xl\/worksheets\/sheet(\d+)\.xml$/.exec(name)?.[1];
      if (number) sheets.push({ name: `Sheet ${number}`, entry: name });
    }
  }
  return sheets.slice(0, READ_LIMITS.pages);
}

function cellValue(cell: string, strings: readonly string[]): string {
  const open = /^<c\s[^>]*>/.exec(cell)?.[0] ?? "";
  const type = attribute(open, "t");
  if (type === "inlineStr") return tagTexts(cell, "t").join("");
  const raw = tagTexts(cell, "v")[0] ?? "";
  if (type === "s") return strings[Number(raw)] ?? "";
  if (type === "b") return raw === "1" ? "TRUE" : "FALSE";
  return raw;
}

function readXlsx(bytes: Buffer): OnboardingPage[] {
  const entries = zipEntries(bytes);
  const sheets = workbookSheets(bytes, entries);
  if (sheets.length === 0) throw new UnreadableError("The file has no worksheet inside it.");
  const strings = sharedStrings(bytes, entries);
  const pages: OnboardingPage[] = [];
  sheets.forEach((sheet, index) => {
    const xml = zipText(bytes, entries, sheet.entry) ?? "";
    const rows = blocks(xml, "row")
      .slice(0, READ_LIMITS.rowsPerSheet)
      .map((row) => {
        const cells = row.match(/<c\s[^>]*\/>|<c\s[^>]*>[\s\S]*?<\/c>/g) ?? [];
        return cells
          .map((cell) => (cell.endsWith("/>") ? "" : cellValue(cell, strings)))
          .join("\t")
          .replace(/\t+$/, "");
      });
    const text = pageText(rows);
    if (text) pages.push({ page: index + 1, label: `sheet ${sheet.name}`, text });
  });
  return pages;
}

/* ─── PDF ───────────────────────────────────────────────────────────────────────────────────── */

interface PdfObject {
  num: number;
  /** The object's text up to its stream (the dictionary, or a plain value). */
  dict: string;
  /** The decoded stream, null when the object has none or it uses a filter that is not read. */
  stream: Buffer | null;
  /** The stream could not be decoded. */
  undecodable: boolean;
}

/** The whole file as a string whose characters are its bytes. */
const latin1 = (bytes: Buffer): string => bytes.toString("latin1");

function inflate(data: Buffer): Buffer | null {
  try {
    return inflateSync(data, {
      finishFlush: constants.Z_SYNC_FLUSH,
      maxOutputLength: READ_LIMITS.inflatedBytes,
    });
  } catch {
    return null;
  }
}

function decodeStream(dict: string, data: Buffer): { stream: Buffer | null; undecodable: boolean } {
  const filter = /\/Filter\s*(?:\[\s*)?\/(\w+)/.exec(dict)?.[1] ?? null;
  if (filter === null) return { stream: data, undecodable: false };
  if (filter !== "FlateDecode" || /\/Predictor\s+(?:[2-9]|\d{2,})/.test(dict)) {
    return { stream: null, undecodable: true };
  }
  const inflated = inflate(data);
  return inflated ? { stream: inflated, undecodable: false } : { stream: null, undecodable: true };
}

/** Every `n g obj … endobj` of the file, plus the objects packed inside its object streams. */
function pdfObjects(bytes: Buffer): Map<number, PdfObject> {
  const text = latin1(bytes);
  const objects = new Map<number, PdfObject>();
  for (const match of text.matchAll(/(\d+)\s+\d+\s+obj\b/g)) {
    const num = Number(match[1]);
    const start = match.index + match[0].length;
    const end = text.indexOf("endobj", start);
    if (end < 0) break;
    const body = text.slice(start, end);
    const streamAt = /stream\r?\n/.exec(body);
    if (!streamAt) {
      objects.set(num, { num, dict: body.trim(), stream: null, undecodable: false });
      continue;
    }
    const dict = body.slice(0, streamAt.index).trim();
    const dataStart = start + streamAt.index + streamAt[0].length;
    const declared = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dict);
    let dataEnd = declared ? dataStart + Number(declared[1]) : -1;
    const closer = text.indexOf("endstream", dataStart);
    if (dataEnd < 0 || dataEnd > end || (closer >= 0 && dataEnd > closer)) {
      dataEnd = closer >= 0 ? closer : end;
    }
    const data = bytes.subarray(dataStart, dataEnd);
    objects.set(num, { num, dict, ...decodeStream(dict, data) });
  }
  // Objects packed in object streams (PDF 1.5+): the stream starts with "num offset" pairs.
  for (const object of [...objects.values()]) {
    if (!/\/Type\s*\/ObjStm\b/.test(object.dict) || !object.stream) continue;
    const count = Number(/\/N\s+(\d+)/.exec(object.dict)?.[1] ?? 0);
    const first = Number(/\/First\s+(\d+)/.exec(object.dict)?.[1] ?? 0);
    const packed = latin1(object.stream);
    const header = packed.slice(0, first).trim().split(/\s+/).map(Number);
    for (let i = 0; i < count; i += 1) {
      const num = header[i * 2];
      const offset = header[i * 2 + 1];
      if (num === undefined || offset === undefined || Number.isNaN(num)) break;
      const next = header[i * 2 + 3];
      const body = packed.slice(first + offset, next === undefined ? undefined : first + next);
      if (!objects.has(num))
        objects.set(num, { num, dict: body.trim(), stream: null, undecodable: false });
    }
  }
  return objects;
}

function refOf(dict: string, key: string): number | null {
  const match = new RegExp(`/${key}\\s+(\\d+)\\s+\\d+\\s+R\\b`).exec(dict);
  return match ? Number(match[1]) : null;
}

/** The balanced `<< … >>` that follows `/Key`, when the value is written inline. */
function inlineDict(dict: string, key: string): string | null {
  const match = new RegExp(`/${key}\\s*<<`).exec(dict);
  if (!match) return null;
  let depth = 0;
  for (let i = match.index + match[0].length - 2; i < dict.length; i += 1) {
    if (dict.startsWith("<<", i)) {
      depth += 1;
      i += 1;
    } else if (dict.startsWith(">>", i)) {
      depth -= 1;
      i += 1;
      if (depth === 0) return dict.slice(match.index + match[0].length - 2, i + 1);
    }
  }
  return null;
}

/** `/Key` as a dictionary: inline, or the object it refers to. */
function dictOf(objects: Map<number, PdfObject>, dict: string, key: string): string | null {
  const inline = inlineDict(dict, key);
  if (inline) return inline;
  const ref = refOf(dict, key);
  return ref === null ? null : (objects.get(ref)?.dict ?? null);
}

/** The pages in reading order: the catalog's page tree, else every page object by number. */
function pageObjects(objects: Map<number, PdfObject>): PdfObject[] {
  const isPage = (dict: string) => /\/Type\s*\/Page(?![A-Za-z])/.test(dict);
  const catalog = [...objects.values()].find((object) => /\/Type\s*\/Catalog\b/.test(object.dict));
  const ordered: PdfObject[] = [];
  const seen = new Set<number>();
  const walk = (num: number, depth: number) => {
    if (seen.has(num) || depth > 64 || ordered.length >= READ_LIMITS.pages) return;
    seen.add(num);
    const object = objects.get(num);
    if (!object) return;
    if (isPage(object.dict)) {
      ordered.push(object);
      return;
    }
    const kids = /\/Kids\s*\[([^\]]*)\]/.exec(object.dict)?.[1] ?? "";
    for (const kid of kids.matchAll(/(\d+)\s+\d+\s+R/g)) walk(Number(kid[1]), depth + 1);
  };
  const root = catalog ? refOf(catalog.dict, "Pages") : null;
  if (root !== null) walk(root, 0);
  if (ordered.length > 0) return ordered;
  return [...objects.values()]
    .filter((object) => isPage(object.dict))
    .sort((a, b) => a.num - b.num)
    .slice(0, READ_LIMITS.pages);
}

interface PdfFont {
  /** Glyph code → text, from the font's ToUnicode map. */
  map: Map<number, string> | null;
  /** Code lengths in bytes the map (or the encoding) uses. */
  lengths: number[];
}

function utf16(hex: string): string {
  let out = "";
  for (let i = 0; i + 4 <= hex.length; i += 4)
    out += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
  if (hex.length === 2) out += String.fromCharCode(parseInt(hex, 16));
  return out;
}

/** A ToUnicode CMap: codespace lengths, bfchar pairs and bfranges. */
export function parseCMap(text: string): { map: Map<number, string>; lengths: number[] } {
  const map = new Map<number, string>();
  const lengths = new Set<number>();
  for (const block of text.matchAll(/begincodespacerange([\s\S]*?)endcodespacerange/g)) {
    for (const code of block[1]!.matchAll(/<([0-9A-Fa-f]+)>/g))
      lengths.add(Math.ceil(code[1]!.length / 2));
  }
  for (const block of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    const tokens = [...block[1]!.matchAll(/<([0-9A-Fa-f]+)>/g)].map((token) => token[1]!);
    for (let i = 0; i + 1 < tokens.length; i += 2) {
      map.set(parseInt(tokens[i]!, 16), utf16(tokens[i + 1]!));
      lengths.add(Math.ceil(tokens[i]!.length / 2));
    }
  }
  for (const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    const tokens = [...block[1]!.matchAll(/<([0-9A-Fa-f]+)>|(\[)|(\])/g)];
    let i = 0;
    while (i + 2 < tokens.length) {
      const lo = tokens[i]![1];
      const hi = tokens[i + 1]![1];
      if (lo === undefined || hi === undefined) {
        i += 1;
        continue;
      }
      lengths.add(Math.ceil(lo.length / 2));
      const from = parseInt(lo, 16);
      const to = Math.min(parseInt(hi, 16), from + 65_535);
      const third = tokens[i + 2]!;
      if (third[2] === "[") {
        let j = i + 3;
        let code = from;
        while (j < tokens.length && tokens[j]![3] !== "]") {
          const dst = tokens[j]![1];
          if (dst !== undefined && code <= to) map.set(code, utf16(dst));
          code += 1;
          j += 1;
        }
        i = j + 1;
      } else {
        const dst = third[1] ?? "";
        const base = utf16(dst);
        const last = base.charCodeAt(base.length - 1);
        for (let code = from; code <= to; code += 1) {
          map.set(code, `${base.slice(0, -1)}${String.fromCharCode(last + (code - from))}`);
        }
        i += 3;
      }
    }
  }
  return { map, lengths: [...lengths].sort((a, b) => a - b) };
}

/** The page's fonts by resource name (`/F1`), inherited from its parents when it names none. */
function pageFonts(objects: Map<number, PdfObject>, page: PdfObject): Map<string, PdfFont> {
  const fonts = new Map<string, PdfFont>();
  let dict: string | null = page.dict;
  let resources: string | null = null;
  for (let depth = 0; dict && depth < 8 && resources === null; depth += 1) {
    resources = dictOf(objects, dict, "Resources");
    const parent = refOf(dict, "Parent");
    dict = parent === null ? null : (objects.get(parent)?.dict ?? null);
  }
  const fontDict = resources ? dictOf(objects, resources, "Font") : null;
  if (!fontDict) return fonts;
  for (const entry of fontDict.matchAll(/\/([^\s/<>[\]()]+)\s+(\d+)\s+\d+\s+R/g)) {
    const font = objects.get(Number(entry[2]));
    if (!font) continue;
    const toUnicode = refOf(font.dict, "ToUnicode");
    const cmap = toUnicode === null ? undefined : objects.get(toUnicode);
    const identity =
      /\/Encoding\s*\/Identity-[HV]\b/.test(font.dict) || /\/Subtype\s*\/Type0\b/.test(font.dict);
    if (cmap?.stream) {
      const parsed = parseCMap(latin1(cmap.stream));
      fonts.set(entry[1]!, {
        map: parsed.map,
        lengths: parsed.lengths.length > 0 ? parsed.lengths : [identity ? 2 : 1],
      });
    } else {
      fonts.set(entry[1]!, { map: null, lengths: [identity ? 2 : 1] });
    }
  }
  return fonts;
}

/** WinAnsi's few non-Latin-1 codes that matter for words. */
const WIN_ANSI: Readonly<Record<number, string>> = {
  0x85: "…",
  0x91: "'",
  0x92: "'",
  0x93: "“",
  0x94: "”",
  0x95: "•",
  0x96: "–",
  0x97: "—",
  0xa0: " ",
};

function decodeShown(bytes: readonly number[], font: PdfFont | null): string {
  if (font?.map) {
    const lengths = font.lengths;
    let out = "";
    let i = 0;
    while (i < bytes.length) {
      let matched = false;
      for (const length of lengths) {
        if (i + length > bytes.length) continue;
        let code = 0;
        for (let k = 0; k < length; k += 1) code = code * 256 + bytes[i + k]!;
        const text = font.map.get(code);
        if (text !== undefined) {
          out += text;
          i += length;
          matched = true;
          break;
        }
      }
      if (!matched) {
        // A map that leaves a one-byte code out (some generators map only the glyphs they
        // subset) still shows the byte's own character; a two-byte glyph id says nothing.
        if (lengths.includes(1)) out += WIN_ANSI[bytes[i]!] ?? String.fromCharCode(bytes[i]!);
        i += lengths[0] ?? 1;
      }
    }
    return out;
  }
  // Two-byte glyph ids with no map say nothing readable.
  if (font && font.lengths[0] === 2) return "";
  return bytes.map((byte) => WIN_ANSI[byte] ?? String.fromCharCode(byte)).join("");
}

/** The bytes of a literal string starting at `(`; returns the bytes and the index after `)`. */
function literalString(text: string, start: number): { bytes: number[]; end: number } {
  const bytes: number[] = [];
  let depth = 0;
  let i = start;
  for (; i < text.length; i += 1) {
    const char = text[i]!;
    if (char === "\\") {
      const next = text[i + 1] ?? "";
      i += 1;
      if (/[0-7]/.test(next)) {
        let octal = next;
        while (octal.length < 3 && /[0-7]/.test(text[i + 1] ?? "")) {
          i += 1;
          octal += text[i];
        }
        bytes.push(parseInt(octal, 8) & 0xff);
      } else if (next === "n") bytes.push(10);
      else if (next === "r") bytes.push(13);
      else if (next === "t") bytes.push(9);
      else if (next === "b") bytes.push(8);
      else if (next === "f") bytes.push(12);
      else if (next === "\n") {
        /* a line continuation adds nothing */
      } else if (next === "\r") {
        if (text[i + 1] === "\n") i += 1;
      } else bytes.push(next.charCodeAt(0));
      continue;
    }
    if (char === "(") {
      depth += 1;
      if (depth > 1) bytes.push(40);
      continue;
    }
    if (char === ")") {
      depth -= 1;
      if (depth === 0) return { bytes, end: i + 1 };
      bytes.push(41);
      continue;
    }
    bytes.push(char.charCodeAt(0));
  }
  return { bytes, end: i };
}

type Operand = number | string | number[] | Operand[];

/** The words a content stream shows, as lines. */
export function contentText(content: string, fonts: Map<string, PdfFont>): string[] {
  const lines: string[] = [];
  let line = "";
  let stack: Operand[] = [];
  let arrayDepth = 0;
  const arrays: Operand[][] = [];
  let font: PdfFont | null = null;
  const push = (operand: Operand) => {
    if (arrayDepth > 0) arrays[arrayDepth - 1]!.push(operand);
    else stack.push(operand);
  };
  const newline = () => {
    if (line.trim()) lines.push(line);
    line = "";
  };
  const show = (operand: Operand | undefined) => {
    if (Array.isArray(operand) && operand.every((item) => typeof item === "number")) {
      line += decodeShown(operand as number[], font);
    }
  };
  let i = 0;
  const n = content.length;
  while (i < n) {
    const char = content[i]!;
    if (/\s/.test(char)) {
      i += 1;
      continue;
    }
    if (char === "%") {
      while (i < n && content[i] !== "\n" && content[i] !== "\r") i += 1;
      continue;
    }
    if (char === "(") {
      const { bytes, end } = literalString(content, i);
      push(bytes);
      i = end;
      continue;
    }
    if (char === "<") {
      if (content[i + 1] === "<") {
        // An inline dictionary (marked content): skipped whole.
        let depth = 0;
        while (i < n) {
          if (content.startsWith("<<", i)) {
            depth += 1;
            i += 2;
          } else if (content.startsWith(">>", i)) {
            depth -= 1;
            i += 2;
            if (depth === 0) break;
          } else i += 1;
        }
        continue;
      }
      const end = content.indexOf(">", i + 1);
      const hex = (end < 0 ? content.slice(i + 1) : content.slice(i + 1, end)).replace(/\s+/g, "");
      const bytes: number[] = [];
      for (let k = 0; k < hex.length; k += 2)
        bytes.push(parseInt(hex.slice(k, k + 2).padEnd(2, "0"), 16));
      push(bytes);
      i = end < 0 ? n : end + 1;
      continue;
    }
    if (char === "[") {
      arrays.push([]);
      arrayDepth += 1;
      i += 1;
      continue;
    }
    if (char === "]") {
      const array = arrays.pop() ?? [];
      arrayDepth = Math.max(0, arrayDepth - 1);
      push(array);
      i += 1;
      continue;
    }
    if (char === "/") {
      let j = i + 1;
      while (j < n && !/[\s/<>[\]()%]/.test(content[j]!)) j += 1;
      push(`/${content.slice(i + 1, j)}`);
      i = j;
      continue;
    }
    if (/[-+.\d]/.test(char)) {
      let j = i + 1;
      while (j < n && /[.\d]/.test(content[j]!)) j += 1;
      push(Number(content.slice(i, j)) || 0);
      i = j;
      continue;
    }
    // An operator.
    let j = i;
    while (j < n && !/[\s/<>[\]()%]/.test(content[j]!)) j += 1;
    const operator = content.slice(i, j);
    i = j;
    switch (operator) {
      case "Tf": {
        const name = stack.find((item): item is string => typeof item === "string");
        font = name ? (fonts.get(name.slice(1)) ?? null) : null;
        break;
      }
      case "Tj":
        show(stack[stack.length - 1]);
        break;
      case "'":
        newline();
        show(stack[stack.length - 1]);
        break;
      case '"':
        newline();
        show(stack[stack.length - 1]);
        break;
      case "TJ": {
        const array = stack[stack.length - 1];
        if (Array.isArray(array)) {
          for (const item of array) {
            if (typeof item === "number") {
              if (item < -200) line += " ";
            } else show(item);
          }
        }
        break;
      }
      case "T*":
      case "ET":
      case "Tm":
        newline();
        break;
      case "Td":
      case "TD": {
        const ty = stack[stack.length - 1];
        const tx = stack[stack.length - 2];
        if (typeof ty === "number" && ty !== 0) newline();
        else if (typeof tx === "number" && tx > 0 && line && !line.endsWith(" ")) line += " ";
        break;
      }
      case "BI": {
        const end = content.indexOf("EI", i);
        i = end < 0 ? n : end + 2;
        break;
      }
      default:
        break;
    }
    stack = [];
  }
  newline();
  return lines;
}

function readPdf(bytes: Buffer): OnboardingPage[] {
  const head = bytes.subarray(0, 1024).toString("latin1");
  if (!head.includes("%PDF")) throw new UnreadableError("The file is not a PDF.");
  const objects = pdfObjects(bytes);
  const trailerText = latin1(bytes);
  if (/\/Encrypt\s+\d+\s+\d+\s+R/.test(trailerText) || /\/Encrypt\s*<</.test(trailerText)) {
    throw new UnreadableError("The PDF is password-protected, so its text was not read.");
  }
  const pages = pageObjects(objects);
  if (pages.length === 0) throw new UnreadableError("No pages were found in the PDF.");
  const out: OnboardingPage[] = [];
  let undecodable = 0;
  pages.forEach((page, index) => {
    const refs: number[] = [];
    const direct = refOf(page.dict, "Contents");
    const list = /\/Contents\s*\[([^\]]*)\]/.exec(page.dict)?.[1];
    if (list) for (const ref of list.matchAll(/(\d+)\s+\d+\s+R/g)) refs.push(Number(ref[1]));
    else if (direct !== null) refs.push(direct);
    const fonts = pageFonts(objects, page);
    const parts: string[] = [];
    for (const ref of refs) {
      const object = objects.get(ref);
      if (!object) continue;
      if (object.undecodable) undecodable += 1;
      if (object.stream) parts.push(latin1(object.stream));
    }
    const text = pageText(contentText(parts.join("\n"), fonts));
    if (text) out.push({ page: index + 1, label: `p. ${index + 1}`, text });
  });
  if (out.length === 0) {
    throw new UnreadableError(
      undecodable > 0
        ? "The PDF's pages use a compression that is not read."
        : "No text was found in the PDF (a scan, or pictures only).",
    );
  }
  return out;
}
