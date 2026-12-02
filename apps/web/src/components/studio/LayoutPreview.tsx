"use client";

import { t } from "@/i18n";
import {
  FORMAT_PIXELS,
  type AdapterFrame,
  type AssetThumbDto,
  type VariantFormat,
  type VisualStyleTokens,
} from "@enmo/shared";
import type { CSSProperties } from "react";
import { OverlayText } from "@/components/post/VariantPreview";
import { stillUrlOf } from "@/components/vault/media";

/*
 * A photo post's frame as the draft lays it out, before any render: the master cropped as the
 * frame's focus and zoom say, in the platform's native ratio, with the frame's words drawn by CSS
 * inside the same safe area the renderer uses (OverlayText). The saved frame is a JPEG the Adapter
 * rendered; this is what the next one will look like.
 */

export function LayoutPreview({
  frame,
  format,
  masters,
  visualStyle,
  stageHeight,
  label,
}: {
  frame: AdapterFrame;
  format: VariantFormat;
  masters: readonly AssetThumbDto[];
  visualStyle?: VisualStyleTokens | null;
  stageHeight: string;
  label: string;
}) {
  const { width, height } = FORMAT_PIXELS[format];
  const master = masters.find((take) => take.id === frame.sourceAssetId);
  const still = master ? stillUrlOf(master) : null;
  const style: CSSProperties = {
    aspectRatio: `${width} / ${height}`,
    width: `min(100%, calc(${stageHeight} * ${width} / ${height}))`,
  };
  const focus = `${frame.crop.focusX * 100}% ${frame.crop.focusY * 100}%`;
  return (
    <div
      role="img"
      aria-label={label}
      dir="ltr"
      style={style}
      className="relative shrink-0 overflow-hidden rounded-lg border border-line bg-void"
    >
      {still ? (
        // eslint-disable-next-line @next/next/no-img-element -- the master as stored, no optimiser
        <img
          src={still}
          alt=""
          draggable={false}
          className="absolute inset-0 size-full object-cover"
          style={{
            objectPosition: focus,
            transform: `scale(${frame.crop.zoom})`,
            transformOrigin: focus,
          }}
        />
      ) : (
        <div aria-hidden className="shimmer absolute inset-0" />
      )}
      {frame.overlay ? (
        <OverlayText overlay={frame.overlay} pixels={{ width, height }} visualStyle={visualStyle} />
      ) : null}
      <span className="pointer-events-none absolute top-2 start-2 inline-flex h-5 items-center rounded-full border border-paper/15 bg-void/75 px-2 text-xs font-medium text-paper/90 backdrop-blur-sm">
        {t("Layout preview")}
      </span>
    </div>
  );
}
