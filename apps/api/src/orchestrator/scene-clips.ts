import type { Asset } from "@enmo/db";
import { VideoAssemblyError, type VideoClip } from "@enmo/providers";
import type { CopywriterOutput } from "@enmo/shared";
import { takeParams } from "./takes";
import { sceneClipSeconds } from "./variant-plan";

/*
 * A video post's masters as the clips of its video, in scene order and timed by the copy's scenes:
 * what video.assemble joins (variant-video.ts, from the frames' masters) and what the Designer's
 * contact sheet renders (design.ts, from the masters alone), built the same way so the sheet shows
 * the frames the video will have.
 */

/** Refuses what no retry can fix: a master that is gone or broken, or a scene with no length. */
export function unassemblable(message: string): VideoAssemblyError {
  return new VideoAssemblyError(message, { retryable: false });
}

/** The still a still-image master shows as its own poster; a clip's poster from its take. */
export function posterKeyOf(master: Asset): string | null {
  return (
    takeParams(master).posterStorageKey ??
    (master.mimeType?.startsWith("image/") ? master.storageKey : null)
  );
}

/**
 * One clip per master, at its position: the master's file, held for its scene's length from the
 * script (else the take's own), with the scene's index. Throws (permanently) for a master that is
 * no longer rendered or a scene without a length.
 */
export function sceneClipsOf(
  copy: CopywriterOutput | null,
  masters: readonly Asset[],
  positions?: readonly number[],
): VideoClip[] {
  const scenes = copy?.script?.scenes ?? [];
  return masters.map((master, index) => {
    const position = positions?.[index] ?? index;
    if (master.status !== "READY" || (!master.storageKey && !master.url)) {
      throw unassemblable(`the master take of frame ${position + 1} is no longer rendered`);
    }
    const durationSec = sceneClipSeconds(copy, position, master);
    if (durationSec === null) {
      throw unassemblable(`scene ${position + 1} of the script has no length`);
    }
    return {
      sceneIndex: scenes[position]?.index ?? master.sceneIndex ?? position,
      kind: master.kind,
      storageKey: master.storageKey,
      url: master.url,
      mimeType: master.mimeType,
      durationSec,
      // The take's own length: what goes out when the clip is sent as it is (NoopAssembler).
      renderedSec: master.kind === "VIDEO" ? master.durationSec : null,
      posterKey: posterKeyOf(master),
    };
  });
}
