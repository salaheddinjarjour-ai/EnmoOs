import type { DesignedRequest, ReelClipInput, ReelRequest } from "@enmo/motion/props";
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
 * toReelProps (or, once the Designer has composed it, toDesignedProps), the same mapping the API's
 * RemotionAssembler makes, so the live preview is the composition the engine renders. Each frame
 * names its scene's master (a real clip, or a still: a poster or MockProvider's poster-only
 * "video"), held for the script's scene length (else the take's own, as the API times it), with
 * the frame's overlay and the client's palette, fonts and name. Null while any scene has nothing
 * to show or no length: the CSS preview stands in. Pure (a type-only import of @enmo/motion), so
 * it is unit-tested and costs the page nothing.
 */

/** Where the Player loads the kinetic captions' face from (public/fonts, the renderers' own TTF). */
export const CAPTION_FONT_URL = "/fonts/Tajawal-Black.ttf";

/** One clip per frame, from its master; null while a scene has nothing to show or no length. */
function reelClipsOf(
  variant: Pick<PostVariantDto, "frames">,
  masters: readonly AssetThumbDto[],
  scenes: readonly SceneTiming[] | null,
): ReelClipInput[] | null {
  if (variant.frames.length === 0) return null;
  const clips: ReelClipInput[] = [];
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
  return clips;
}

export function reelRequestOf(
  variant: Pick<PostVariantDto, "frames">,
  masters: readonly AssetThumbDto[],
  scenes: readonly SceneTiming[] | null,
  visualStyle?: VisualStyleTokens | null,
  clientName?: string | null,
): ReelRequest | null {
  const clips = reelClipsOf(variant, masters, scenes);
  if (!clips) return null;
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

/**
 * The designed reel the Player plays for a variant the Designer composed (ADR-0005): the same
 * clips, the variant's composition spec, the music bed the API stored for it and the caption face
 * from this app's public folder, so the Studio's preview is the render. Null without a design, or
 * while a scene has nothing to show.
 */
export function designedRequestOf(
  variant: Pick<PostVariantDto, "frames" | "design">,
  masters: readonly AssetThumbDto[],
  scenes: readonly SceneTiming[] | null,
  visualStyle?: VisualStyleTokens | null,
  clientName?: string | null,
): DesignedRequest | null {
  if (!variant.design) return null;
  const clips = reelClipsOf(variant, masters, scenes);
  if (!clips) return null;
  const style = visualStyle ?? DEFAULT_VISUAL_STYLE;
  return {
    clips,
    spec: variant.design.spec,
    fonts: style.typography,
    palette: style.palette,
    brandName: clientName?.trim() || "ENMO",
    musicSrc: variant.design.musicUrl,
    captionFontUrl: CAPTION_FONT_URL,
  };
}

/** What the Player plays for a variant: the designed reel when it has a design, else the reel. */
export type PlayerComposition =
  { kind: "designed"; request: DesignedRequest } | { kind: "reel"; request: ReelRequest };

export function playerCompositionOf(
  variant: Pick<PostVariantDto, "frames" | "design">,
  masters: readonly AssetThumbDto[],
  scenes: readonly SceneTiming[] | null,
  visualStyle?: VisualStyleTokens | null,
  clientName?: string | null,
): PlayerComposition | null {
  const designed = designedRequestOf(variant, masters, scenes, visualStyle, clientName);
  if (designed) return { kind: "designed", request: designed };
  const reel = reelRequestOf(variant, masters, scenes, visualStyle, clientName);
  return reel ? { kind: "reel", request: reel } : null;
}
