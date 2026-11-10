import { ASSET_PAGE_MAX, AssetListResponse, type AssetDto, type NamedRef } from "@enmo/shared";
import { api } from "@/lib/api";
import {
  downloadName,
  downloadPath,
  extensionOf,
  planZip,
  uniquePaths,
  zipFileName,
} from "./lab-model";
import { crc32, zipParts, type ZipEntry } from "./zip";

/*
 * EnmoLab downloads (UI revision R17), in the browser from the URLs the API already hands out:
 * one take saved under a readable name, or a client's finished takes and platform frames in one
 * zip. Files are public by key (routes/files.ts) and fetched without credentials. A file host that
 * doesn't allow the web origin (an R2 bucket without a CORS rule) can't be read from script: a
 * single take then offers a plain link to open, and the zip names the files it had to leave out.
 *
 * The zip is held in memory until it is saved, so it takes the newest files up to ZIP_BUDGET_BYTES
 * (sizes are known from the listing) and leaves the rest for their own drawer: a tab that runs out
 * of memory after downloading everything helps nobody.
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

/**
 * Saves one take under its readable name. "unreadable" when the file host doesn't let the page
 * read it: the caller offers the file's own link, which opens on the user's click.
 */
export async function downloadTake(take: AssetDto): Promise<"saved" | "unreadable"> {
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
    return "unreadable";
  }
}

/**
 * Saves one stored picture as `name` plus the extension its type calls for (a conversation's
 * picture, which belongs to no post). "unreadable" when the file host doesn't let the page read
 * it: the caller offers the file's own link, which opens on the user's click.
 */
export async function downloadPicture(url: string, name: string): Promise<"saved" | "unreadable"> {
  try {
    const file = await fetchFile(url);
    const extension = extensionOf({ kind: "IMAGE", mimeType: file.mimeType, url });
    saveBlob(new Blob([file.bytes], { type: file.mimeType ?? "" }), `${name}.${extension}`);
    return "saved";
  } catch {
    return "unreadable";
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
  /** Files whose bytes couldn't be read (the host refused them). */
  missed: AssetDto[];
  /** Files left out because the zip was full; each downloads from its own drawer. */
  left: AssetDto[];
}

/** Builds the client's zip in the browser and saves it. Nothing is saved when no file was read. */
export async function downloadClientZip(
  client: NamedRef,
  onProgress: (progress: ZipProgress) => void,
  signal?: AbortSignal,
): Promise<ZipResult> {
  onProgress({ phase: "listing", done: 0, total: 0 });
  const { take: takes, leave: left } = planZip(await clientFiles(client.id, signal));
  const read: Array<ZipEntry & { take: AssetDto; mimeType: string | null }> = [];
  const missed: AssetDto[] = [];
  let done = 0;
  onProgress({ phase: "packing", done, total: takes.length });

  let next = 0;
  async function worker() {
    while (next < takes.length) {
      const take = takes[next++]!;
      try {
        const file = await fetchFile(take.url!, signal);
        // Checked as each file lands, so packing at the end has no long pause.
        read.push({
          take,
          name: "",
          data: file.bytes,
          crc: crc32(file.bytes),
          mimeType: file.mimeType,
          modified: new Date(take.createdAt),
        });
      } catch (error) {
        if (signal?.aborted) throw error;
        missed.push(take);
      }
      done += 1;
      onProgress({ phase: "packing", done, total: takes.length });
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, takes.length) }, worker));

  if (read.length === 0) return { saved: 0, missed, left };
  // The order the list gave (newest first), whatever order the downloads finished in.
  const order = new Map(takes.map((take, index) => [take.id, index]));
  read.sort((a, b) => order.get(a.take.id)! - order.get(b.take.id)!);
  const paths = uniquePaths(read.map((file) => downloadPath(file.take, file.mimeType)));
  const entries = read.map((file, index) => ({ ...file, name: paths[index]! }));
  const now = new Date();
  saveBlob(
    new Blob(zipParts(entries, now), { type: "application/zip" }),
    zipFileName(client.name, now),
  );
  return { saved: read.length, missed, left };
}
