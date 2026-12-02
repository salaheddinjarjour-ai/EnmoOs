import { t } from "@/i18n";
import { TEACH_LIMITS, type TeachMaterialKind, type TeachRequestInput } from "@enmo/shared";

/*
 * A dropped or chosen file as the API takes it (roadmap item 6): its kind from the name, its bytes
 * as base64. Nothing is read or parsed in the browser; the API extracts the text.
 */

export const ACCEPTED_FILE_TYPES = ".pdf,.docx,.md,.markdown,.txt";

/** The kind a file name says it is, or null for a file the Team tab does not read. */
export function fileKind(fileName: string): TeachMaterialKind | null {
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

export class UnreadableFile extends Error {
  override readonly name = "UnreadableFile";
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** The request body for one file; throws UnreadableFile for a kind the tab does not read or a file too large. */
export async function fileToRequest(
  file: File,
  mode: TeachRequestInput["mode"],
): Promise<TeachRequestInput> {
  const kind = fileKind(file.name);
  if (!kind) throw new UnreadableFile(t("Drop a PDF, Word (.docx), Markdown or text file."));
  if (file.size > TEACH_LIMITS.fileMaxBytes) {
    throw new UnreadableFile(
      t("That file is larger than {size} MB.", {
        size: Math.round(TEACH_LIMITS.fileMaxBytes / (1024 * 1024)),
      }),
    );
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  return { title: file.name, kind, contentBase64: toBase64(bytes), mode };
}

/** The first line of pasted text, as the upload's title. */
export function titleOfText(text: string): string {
  const first = text
    .split("\n")
    .map((line) => line.replace(/^[-*•#]+\s*/, "").trim())
    .find(Boolean);
  const title = (first ?? t("Pasted notes")).slice(0, 80);
  return title || t("Pasted notes");
}
