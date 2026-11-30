import type { Asset } from "@enmo/db";
import { toReviewImage, type ReviewImage } from "@enmo/providers";
import type { Deps } from "../deps";
import { takeParams } from "./takes";

/*
 * The masters as the Adapter sees them: the still of each one (a clip's poster), small, in the
 * order the request lists the masters. With them the Adapter places the words where the picture
 * is calm instead of where the brand's default says, which on 30 Nov 2026 put the text across the
 * product in every post. Best effort: a still that can't be read leaves the Adapter working from
 * the masters' descriptions, as before.
 */

/** Small enough that a ten-slide carousel stays a light request; large enough to see the subject. */
const ADAPTER_IMAGE_MAX_EDGE = 768;

/** At most as many pictures as a post has places (a carousel's slides, a reel's scenes). */
const ADAPTER_IMAGES_MAX = 12;

export async function masterImages(
  deps: Pick<Deps, "storage" | "logger">,
  masters: readonly Asset[],
): Promise<ReviewImage[] | null> {
  if (masters.length === 0 || masters.length > ADAPTER_IMAGES_MAX) return null;
  try {
    const images: ReviewImage[] = [];
    for (const master of masters) {
      const params = takeParams(master);
      const key =
        params.posterStorageKey ??
        (master.mimeType?.startsWith("image/") ? master.storageKey : null);
      if (!key) return null;
      const file = await deps.storage.get(key);
      if (!file) return null;
      images.push(await toReviewImage(file.body, ADAPTER_IMAGE_MAX_EDGE));
    }
    return images;
  } catch (error) {
    deps.logger.warn(
      { err: error },
      "the Adapter gets the masters' descriptions only: a still could not be read",
    );
    return null;
  }
}
