import { ASSET_PAGE_MAX, AssetListResponse, type AssetDto, type NamedRef } from "@enmo/shared";
import { api } from "@/lib/api";
import { downloadName, downloadPath, uniquePaths, zipFileName } from "./lab-model";
import { buildZip, type ZipEntry } from "./zip";

/*
 * ENMO Lab downloads (UI revision R17), in the browser from the URLs the API already hands out:
 * one take saved under a readable name, or every ready take and platform frame of a client in one
 * zip. Files are public by key (routes/files.ts) and fetched without credentials. A file host that
 * doesn't allow the web origin (an R2 bucket without a CORS rule) can't be read from script: a
 * single take then opens in a new tab, and the zip lists what it had to leave out.
 */

/** Files fetched at once while packing a zip. */
const CONCURRENCY = 3;

async function fetchFile(
  url: string,
  signal?: AbortSignal,
): Promise<{ bytes: Uint8Array<ArrayBuffer>; mimeType: string | null }> {
  const response = await fetch(new URL(url, window.location.origin), {
    mode: "cors",
    credentials: "omit",
    signal,
  });
  if (!response.ok) throw new Error(`The file host answered ${response.status}`);
  return {
    bytes: new Uint8Array(await response.arrayBuffer()),
    mimeType: response.headers.get("content-type"),
  };
}

function saveBlob(blob: Blob, name: string): void {
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = name;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
  // The download has started from the object URL by now; give slow disks a minute anyway.
  window.setTimeout(() => URL.revokeObjectURL(href), 60_000);
}

/** Saves one take under its readable name; "opened" when the host only allowed a new tab. */
export async function downloadTake(take: AssetDto): Promise<"saved" | "opened"> {
  if (!take.url) throw new Error("This take has no file yet.");
  try {
    const file = await fetchFile(take.url);
    saveBlob(
      new Blob([file.bytes], { type: file.mimeType ?? take.mimeType ?? "" }),
      downloadName(take, file.mimeType),
    );
    return "saved";
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    window.open(take.url, "_blank", "noopener");
    return "opened";
  }
}

/** Every current, ready take (role SHOT) and platform frame of a client, page by page. */
async function clientFiles(clientId: string, signal?: AbortSignal): Promise<AssetDto[]> {
  const files: AssetDto[] = [];
  for (const role of ["SHOT", "VARIANT_FRAME"] as const) {
    let cursor: string | undefined;
    do {
      const page = await api("/assets", {
        query: { clientId, role, limit: ASSET_PAGE_MAX, cursor },
        schema: AssetListResponse,
        signal,
      });
      files.push(...page.items.filter((asset) => asset.status === "READY" && asset.url));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
  }
  return files;
}

export interface ZipProgress {
  /** "listing" while the takes are counted, then "packing" file by file. */
  phase: "listing" | "packing";
  done: number;
  total: number;
}

export interface ZipResult {
  saved: number;
  /** Takes whose file couldn't be read; the user opens them from their take instead. */
  missed: AssetDto[];
}

/** Builds the client's zip in the browser and saves it. Nothing is saved when no file was read. */
export async function downloadClientZip(
  client: NamedRef,
  onProgress: (progress: ZipProgress) => void,
  signal?: AbortSignal,
): Promise<ZipResult> {
  onProgress({ phase: "listing", done: 0, total: 0 });
  const takes = await clientFiles(client.id, signal);
  const read: Array<{ take: AssetDto; bytes: Uint8Array<ArrayBuffer>; mimeType: string | null }> =
    [];
  const missed: AssetDto[] = [];
  let done = 0;
  onProgress({ phase: "packing", done, total: takes.length });

  let next = 0;
  async function worker() {
    while (next < takes.length) {
      const take = takes[next++]!;
      try {
        const file = await fetchFile(take.url!, signal);
        read.push({ take, ...file });
      } catch (error) {
        if (signal?.aborted) throw error;
        missed.push(take);
      }
      done += 1;
      onProgress({ phase: "packing", done, total: takes.length });
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, takes.length) }, worker));

  if (read.length === 0) return { saved: 0, missed };
  // The order the list gave (newest first), whatever order the downloads finished in.
  const order = new Map(takes.map((take, index) => [take.id, index]));
  read.sort((a, b) => order.get(a.take.id)! - order.get(b.take.id)!);
  const paths = uniquePaths(read.map((file) => downloadPath(file.take, file.mimeType)));
  const entries: ZipEntry[] = read.map((file, index) => ({
    name: paths[index]!,
    data: file.bytes,
    modified: new Date(file.take.createdAt),
  }));
  const now = new Date();
  saveBlob(
    new Blob([buildZip(entries, now)], { type: "application/zip" }),
    zipFileName(client.name, now),
  );
  return { saved: read.length, missed };
}
