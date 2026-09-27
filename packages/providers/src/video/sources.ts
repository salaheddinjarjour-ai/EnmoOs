import { assertStorageKey } from "../storage/keys";
import type { Storage } from "../storage/types";
import { VideoAssemblyError, type VideoClip } from "./types";

/*
 * What the assemblers that join clips (FfmpegAssembler, RemotionAssembler) share: reading a
 * scene's clip from Storage or its URL, with failures sorted into retryable (storage or network
 * trouble, a 5xx) and permanent (the clip is gone, the URL refuses), and the output key check.
 */

/** A clip download that takes longer than this is abandoned (and retried later). */
export const CLIP_FETCH_TIMEOUT_MS = 60_000;

export interface ClipSource {
  storage: Storage;
  /** For clips that only have a URL. */
  fetch: typeof globalThis.fetch;
}

/** The bytes of `clip`'s file: from Storage when it has a key, else downloaded from its URL. */
export async function readClipBytes(clip: VideoClip, source: ClipSource): Promise<Uint8Array> {
  const scene = `the clip of scene ${clip.sceneIndex}`;
  if (clip.storageKey) {
    let stored;
    try {
      stored = await source.storage.get(clip.storageKey);
    } catch (error) {
      throw new VideoAssemblyError(`Could not read ${scene} from storage: ${messageOf(error)}`, {
        retryable: true,
        cause: error,
      });
    }
    if (!stored) {
      throw new VideoAssemblyError(`${capitalise(scene)} (${clip.storageKey}) is not in storage`, {
        retryable: false,
      });
    }
    return stored.body;
  }
  if (!clip.url) {
    throw new VideoAssemblyError(`${capitalise(scene)} has no file`, { retryable: false });
  }
  let response: Response;
  try {
    response = await source.fetch(clip.url, {
      signal: AbortSignal.timeout(CLIP_FETCH_TIMEOUT_MS),
    });
  } catch (error) {
    throw new VideoAssemblyError(`Could not download ${scene}: ${messageOf(error)}`, {
      retryable: true,
      cause: error,
    });
  }
  if (!response.ok) {
    const status = response.status;
    throw new VideoAssemblyError(`Downloading ${scene} answered ${status}`, {
      retryable: status === 408 || status === 429 || status >= 500,
    });
  }
  return new Uint8Array(await response.arrayBuffer());
}

/** The output key, or a permanent VideoAssemblyError: no retry makes a bad key good. */
export function storageKeyOrRefuse(key: string): string {
  try {
    return assertStorageKey(key);
  } catch (error) {
    throw new VideoAssemblyError(messageOf(error), { retryable: false, cause: error });
  }
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
