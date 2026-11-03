import mammoth from "mammoth";
import { TEACH_LIMITS, type TeachMaterialKind, type TeachRequest } from "@enmo/shared";
import { extractText, getDocumentProxy } from "unpdf";
import { unprocessable } from "../lib/errors";

/*
 * What the Manager reads of an upload in the Team tab (roadmap item 6): the text of a PDF (unpdf,
 * pdf.js without a browser), a Word file (mammoth's raw text), or a Markdown or plain-text file as
 * it is. Pasted text comes through as is. Extraction never runs in the browser: the file reaches the
 * API as base64 and is read here, under the size cap, and only the text is kept.
 */

export interface ExtractedMaterial {
  kind: TeachMaterialKind;
  text: string;
  /** Characters before the cap. */
  characters: number;
}

/** Collapses runs of blank lines and trailing spaces, so a PDF's layout noise reads as prose. */
export function tidyText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replaceAll("\u0000", "")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, "").replace(/^[ \t]{0,3}/, (lead) => lead))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function pdfText(bytes: Uint8Array): Promise<string> {
  const pdf = await getDocumentProxy(bytes);
  const { text } = await extractText(pdf, { mergePages: true });
  return text;
}

async function docxText(bytes: Buffer): Promise<string> {
  const { value } = await mammoth.extractRawText({ buffer: bytes });
  return value;
}

/** The request's material as text, or UNPROCESSABLE when the file holds no text or is too large. */
export async function extractMaterial(body: TeachRequest): Promise<ExtractedMaterial> {
  let raw: string;
  if (body.text !== undefined) {
    raw = body.text;
  } else {
    const bytes = Buffer.from(body.contentBase64 ?? "", "base64");
    if (bytes.length === 0) throw unprocessable("The file is empty", { field: "contentBase64" });
    if (bytes.length > TEACH_LIMITS.fileMaxBytes) {
      throw unprocessable(
        `The file is larger than ${Math.round(TEACH_LIMITS.fileMaxBytes / (1024 * 1024))} MB`,
        { field: "contentBase64" },
      );
    }
    try {
      switch (body.kind) {
        case "pdf":
          raw = await pdfText(new Uint8Array(bytes));
          break;
        case "docx":
          raw = await docxText(bytes);
          break;
        case "md":
        case "txt":
        case "text":
          raw = bytes.toString("utf8");
          break;
      }
    } catch (error) {
      throw unprocessable(
        `The ${body.kind.toUpperCase()} could not be read: ${error instanceof Error ? error.message : String(error)}`,
        { field: "contentBase64" },
      );
    }
  }
  const text = tidyText(raw);
  if (!text) throw unprocessable("There is no text to read in this material", { field: "text" });
  return {
    kind: body.kind,
    text: text.slice(0, TEACH_LIMITS.textMaxChars),
    characters: text.length,
  };
}

/** The kind a file name says it is, or null for a file the Team tab does not read. */
export function materialKindOf(fileName: string): TeachMaterialKind | null {
  const extension = /\.([a-z0-9]+)$/i.exec(fileName.trim())?.[1]?.toLowerCase() ?? "";
  switch (extension) {
    case "pdf":
      return "pdf";
    case "docx":
      return "docx";
    case "md":
    case "markdown":
      return "md";
    case "txt":
      return "txt";
    default:
      return null;
  }
}
