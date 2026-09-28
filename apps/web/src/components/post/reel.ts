import type { ReelRequest } from "@enmo/motion/props";
import {
  DEFAULT_VISUAL_STYLE,
  type AssetThumbDto,
  type PostVariantDto,
  type VisualStyleTokens,
} from "@enmo/shared";
import { playableVideoUrl, stillUrlOf } from "@/components/vault/media";
import type { SceneTiming } from "./variants";

/*
 * What the video preview's Player plays: a video variant as the input of @enmo/motion's
 * toReelProps, the same mapping the API's RemotionAssembler makes, so the live preview is the
 * EnmoReel the engine renders. Each frame names its scene's master (a real clip, or a still: a
 * poster or MockProvider's poster-only "video"), held for the script's scene length (else the
 * take's own, as the API times it), with the frame's overlay and the client's palette, fonts and
 * name. Null while any scene has nothing to show or no length: the CSS preview stands in. Pure
 * (a type-only import of @enmo/motion), so it is unit-tested and costs the page nothing.
 */
export function reelRequestOf(
  variant: Pick<PostVariantDto, "frames">,
  masters: readonly AssetThumbDto[],
  scenes: readonly SceneTiming[] | null,
  visualStyle?: VisualStyleTokens | null,
  clientName?: string | null,
): ReelRequest | null {
  if (variant.frames.length === 0) return null;
  const clips: ReelRequest["clips"][number][] = [];
  for (const frame of variant.frames) {
    const master = masters.find((take) => take.id === frame.sourceAssetId);
    if (!master) return null;
    const clip = playableVideoUrl(master);
    const src = clip ?? stillUrlOf(master);
    const durationSec = scenes?.[frame.position]?.durationSec ?? master.durationSec;
    if (!src || !durationSec || durationSec <= 0) return null;
    clips.push({
      sceneIndex: frame.position,
      kind: clip ? "VIDEO" : "IMAGE",
      mimeType: clip ? master.mimeType : null,
      src,
      durationSec,
      renderedSec: clip ? master.durationSec : null,
    });
  }
  const style = visualStyle ?? DEFAULT_VISUAL_STYLE;
  return {
    clips,
    overlays: variant.frames.flatMap((frame) =>
      frame.overlay ? [{ ...frame.overlay, sceneIndex: frame.position }] : [],
    ),
    fonts: style.typography,
    palette: style.palette,
    brandName: clientName ?? null,
  };
}
