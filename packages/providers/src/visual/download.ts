import type { VisualOutput } from "./types";

/*
 * Fetching a render the provider finished (DESIGN §F: outputs are always downloaded into our own
 * Storage, never linked). One function for every provider: Higgsfield's outputs are https URLs on
 * its CDN, MockProvider's are data: URLs, and fetch reads both. A download is bounded in time and
 * size, so a slow or huge answer never holds a media worker (or its memory) for good.
 */

/** How long one download may take. */
export const DOWNLOAD_TIMEOUT_MS = 120_000;
/** The largest render we store (a clip of the longest length at a high bitrate fits easily). */
export const DOWNLOAD_MAX_BYTES = 256 * 1024 * 1024;

export interface DownloadedOutput {
  bytes: Buffer;
  /** The output's declared type, else the response's Content-Type, without parameters. */
  mimeType: string;
}

export interface DownloadLimits {
  timeoutMs?: number;
  maxBytes?: number;
}

function tooLarge(maxBytes: number): Error {
  return new Error(`The render is larger than ${maxBytes} bytes; it wasn't downloaded`);
}

/** The body, read until it ends or passes `maxBytes`. */
async function readCapped(response: Response, maxBytes: number): Promise<Buffer> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw tooLarge(maxBytes);
  if (!response.body) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw tooLarge(maxBytes);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, size);
}

export async function downloadOutput(
  output: VisualOutput,
  fetchImpl: typeof globalThis.fetch = globalThis.fetch,
  { timeoutMs = DOWNLOAD_TIMEOUT_MS, maxBytes = DOWNLOAD_MAX_BYTES }: DownloadLimits = {},
): Promise<DownloadedOutput> {
  const signal = AbortSignal.timeout(timeoutMs);
  let bytes: Buffer;
  let mimeType: string;
  try {
    const response = await fetchImpl(output.url, { signal });
    if (!response.ok) {
      throw new Error(`Downloading the render failed with HTTP ${response.status}`);
    }
    bytes = await readCapped(response, maxBytes);
    mimeType = output.mimeType || response.headers.get("content-type") || "";
  } catch (error) {
    if (signal.aborted) {
      throw new Error(`Downloading the render timed out after ${timeoutMs} ms`, { cause: error });
    }
    throw error;
  }
  return { bytes, mimeType: mimeType.split(";")[0]!.trim().toLowerCase() };
}
