import { t } from "@/i18n";
import {
  ASPECT_RATIO_SIZE,
  type AspectRatio,
  type AssetKind,
  type AssetStatus,
  type AssetThumbDto,
  type PixelSize,
} from "@enmo/shared";
import type { CSSProperties } from "react";

/*
 * How a take (an Asset) is shown, shared by the Vault and the post card's preview. Pure, so it is
 * unit-tested. A take has a still once its file exists: the poster of a video, the file itself for
 * an image (MockProvider's "video" is a poster PNG, so it is both). Takes the Visual Director
 * rejected keep their file, so the lineage can still show them.
 */

/** The fields every view of a take reads (AssetThumbDto and AssetDto both have them). */
export type TakeMedia = Pick<
  AssetThumbDto,
  "kind" | "status" | "url" | "posterUrl" | "mimeType" | "width" | "height" | "durationSec"
>;

const IN_FLIGHT: ReadonlySet<AssetStatus> = new Set(["QUEUED", "RENDERING"]);

/** Queued or rendering: the frame shimmers until the file lands. */
export function isRendering(status: AssetStatus): boolean {
  return IN_FLIGHT.has(status);
}

/** The image to draw for a take, or null while there is none (still rendering, or failed). */
export function stillUrlOf(take: TakeMedia): string | null {
  if (isRendering(take.status)) return null;
  if (take.posterUrl) return take.posterUrl;
  if (take.url && (take.mimeType === null || take.mimeType.startsWith("image/"))) return take.url;
  return null;
}

/** A real clip to play (Higgsfield video); null for images and MockProvider's poster-only video. */
export function playableVideoUrl(take: TakeMedia): string | null {
  return take.status === "READY" && take.url && take.mimeType?.startsWith("video/")
    ? take.url
    : null;
}

/** Whether the take stands for a clip (a real one, or MockProvider's poster in a clip's place). */
export function isVideoTake(take: { kind: AssetKind; params?: { mockVideo: boolean } }): boolean {
  return take.kind === "VIDEO" || take.params?.mockVideo === true;
}

/** What a finished take from the test server is called: it is ready, and it is not a render. */
export const STAND_IN_READY = t("Stand-in ready");

/** Whether a take's status chip must say "Stand-in ready": plain "Ready" would say too much. */
export function isStandInReady(status: AssetStatus, standIn: boolean): boolean {
  return standIn && status === "READY";
}

/** The mark a take wears over its picture. */
export type TakeMark = "video" | "stand-in" | null;

/**
 * What a drawn take is, so its mark never says more than its file: "video" only for a real clip
 * that plays; "stand-in" for a picture the test server drew (also where a clip was planned, since
 * that poster is not a video); nothing for a real still, or while there is nothing to show.
 * `standIn` is what the caller knows: the take's provider is the mock one, or its post's visuals
 * are placeholders.
 */
export function takeMark(take: TakeMedia, standIn: boolean): TakeMark {
  if (playableVideoUrl(take) !== null) return "video";
  return standIn && stillUrlOf(take) !== null ? "stand-in" : null;
}

/**
 * The shape to frame a take in: its planned aspect ratio, else its measured pixels, else the
 * fallback (the post type's master ratio), so a take that hasn't rendered yet already has its shape.
 */
export function frameSizeOf(
  take: Pick<TakeMedia, "width" | "height"> & { aspectRatio?: AspectRatio | null },
  fallback: AspectRatio,
): PixelSize {
  if (take.aspectRatio) return ASPECT_RATIO_SIZE[take.aspectRatio];
  if (take.width && take.height) return { width: take.width, height: take.height };
  return ASPECT_RATIO_SIZE[fallback];
}

/**
 * Inline style for a box of `size`'s proportions, as large as fits inside a size container
 * (`[container-type:size]`): width is capped by the container's width and by its height × ratio.
 * One rule for every frame, whatever the container's own shape.
 */
export function fitStyle({ width, height }: PixelSize): CSSProperties {
  return {
    aspectRatio: `${width} / ${height}`,
    width: `min(100cqw, calc(100cqh * ${width} / ${height}))`,
  };
}

export type PreviewVisual =
  | { mode: "image"; take: AssetThumbDto; index: number; count: number }
  | { mode: "rendering"; lead: AssetThumbDto; count: number }
  | { mode: "none" };

/**
 * What a post preview draws from PostDto.currentAssets (in shot order): the first shot's still;
 * the shimmer while it renders; if the first shot failed, the next shot with a still; otherwise
 * nothing, and the preview falls back to the text frame.
 */
export function previewVisual(takes: readonly AssetThumbDto[]): PreviewVisual {
  const count = takes.length;
  const [lead] = takes;
  if (!lead) return { mode: "none" };
  if (isRendering(lead.status)) return { mode: "rendering", lead, count };
  // A clip with no still (a video brought in from Design has no poster) shows its own first frame.
  const index = takes.findIndex(
    (take) => stillUrlOf(take) !== null || playableVideoUrl(take) !== null,
  );
  if (index >= 0) return { mode: "image", take: takes[index]!, index, count };
  const rendering = takes.find((take) => isRendering(take.status));
  if (rendering) return { mode: "rendering", lead: rendering, count };
  return { mode: "none" };
}
