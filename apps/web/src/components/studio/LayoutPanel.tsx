"use client";

import { t } from "@/i18n";
import {
  ADAPTER_LIMITS,
  FrameOverlayAlign,
  FrameOverlayPosition,
  FrameOverlayScrim,
  FrameOverlayStyle,
  templateOf,
  type AdapterFrame,
  type AssetThumbDto,
  type FrameOverlay,
  type Platform,
  type PostDto,
} from "@enmo/shared";
import { FRAME_TEMPLATES } from "@/i18n/shared";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { stillUrlOf } from "@/components/vault/media";
import { issueAt, type CutAction, type CutDraft } from "./cut-draft";
import type { StudioPlace } from "./studio-model";

/*
 * Layout: a photo post's frames (an image, or a carousel's slides), as the Adapter planned them
 * and the person changes them: the template every frame follows, the picked frame's words and
 * where they sit, how the master is cropped (its focus and zoom), which take it is cut from where
 * more than one may serve, the slide's order and its text. A change applies to every platform's
 * frame at that position, each in its own ratio; the canvas shows the active platform's.
 */

const LABEL: Readonly<Record<string, string>> = {
  top: t("Top"),
  center: t("Centre"),
  bottom: t("Bottom"),
  left: t("Left"),
  right: t("Right"),
  headline: t("Headline##type-style"),
  body: t("Body##type-style"),
  caption: t("Caption##type-style"),
  none: t("None##option"),
  soft: t("Soft"),
  strong: t("Strong"),
};

function Section({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <header className="flex items-baseline justify-between gap-3">
        <h3 className="font-display text-sm font-medium tracking-tight text-paper">{title}</h3>
        {aside ? <span className="text-xs text-steel">{aside}</span> : null}
      </header>
      {children}
    </section>
  );
}

function Choice<V extends string>({
  label,
  value,
  values,
  disabled,
  onChange,
}: {
  label: string;
  value: V;
  values: readonly V[];
  disabled: boolean;
  onChange: (value: V) => void;
}) {
  return (
    <Select
      label={label}
      value={value}
      disabled={disabled}
      options={values.map((candidate) => ({
        value: candidate,
        label: LABEL[candidate] ?? candidate,
      }))}
      onChange={(event) => onChange(event.target.value as V)}
    />
  );
}

function Range({
  label,
  value,
  min,
  max,
  step,
  across = false,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** Moves the picture sideways: its left end is the picture's left in Arabic too. */
  across?: boolean;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium tracking-wide text-steel">
      <span className="flex justify-between">
        {label}
        <span className="tabular-nums">{value.toFixed(2)}</span>
      </span>
      <input
        type="range"
        dir={across ? "ltr" : undefined}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
        className="accent-enmo"
      />
    </label>
  );
}

/** The takes a frame at `position` may be cut from (the Adapter's own rule, adapterMasterAt). */
function sourcesFor(post: PostDto, place: StudioPlace): AssetThumbDto[] {
  const ready = post.currentAssets.filter(
    (take) => take.status === "READY" && stillUrlOf(take) !== null && take.kind === "IMAGE",
  );
  if (place.kind === "slide") {
    const own = ready.filter((take) => take.slideIndex === place.index);
    return own.length === 1 ? own : own.length > 1 ? own : ready;
  }
  return ready;
}

export function LayoutPanel({
  post,
  draft,
  place,
  editable,
  issues,
  dispatch,
}: {
  post: PostDto;
  draft: CutDraft;
  place: StudioPlace;
  editable: boolean;
  issues: ReadonlyMap<string, string>;
  dispatch: (action: CutAction) => void;
}) {
  if (!draft.frames)
    return <p className="text-sm text-steel">{t("This post has no frames to lay out.")}</p>;
  const platforms = Object.keys(draft.frames) as Platform[];
  const position = place.kind === "slide" ? place.index : place.kind === "image" ? 0 : null;
  if (position === null) {
    return <p className="text-sm text-steel">{t("Pick a slide or the image under the canvas.")}</p>;
  }
  const first = draft.frames[platforms[0]!] ?? [];
  const frame: AdapterFrame | undefined = first.find(
    (candidate) => candidate.position === position,
  );
  if (!frame) return <p className="text-sm text-steel">{t("This frame isn't cut yet.")}</p>;
  const disabled = !editable;
  const template = templateOf(first);
  const sources = sourcesFor(post, place);
  const slide = draft.copy.slides?.[position];
  const slides = draft.copy.slides?.length ?? 0;

  const patchOverlay = (patch: Partial<FrameOverlay> | null) => {
    for (const platform of platforms) dispatch({ type: "frameOverlay", platform, position, patch });
  };
  const patchFrame = (patch: Partial<Omit<AdapterFrame, "position">>) => {
    for (const platform of platforms) dispatch({ type: "frame", platform, position, patch });
  };
  const problem = (sub: string) =>
    platforms
      .map((_, index) => issueAt(issues, `frames[${index}].frames[${position}]${sub}`))
      .find(Boolean) ?? null;

  return (
    <div className="flex flex-col gap-7">
      <Section title={t("Template")}>
        <Select
          label={t("Every frame")}
          value={template?.id ?? "custom"}
          disabled={disabled}
          options={[
            ...FRAME_TEMPLATES.map((candidate) => ({
              value: candidate.id,
              label: candidate.label,
            })),
            ...(template ? [] : [{ value: "custom", label: t("Custom"), disabled: true }]),
          ]}
          onChange={(event) => {
            const picked = FRAME_TEMPLATES.find((candidate) => candidate.id === event.target.value);
            if (picked) dispatch({ type: "template", template: picked });
          }}
        />
      </Section>

      <Section
        title={
          place.kind === "slide" ? t("Slide {index}", { index: position + 1 }) : t("The image")
        }
        aside={
          place.kind === "slide" && slides > 1 ? (
            <span className="flex gap-2">
              <button
                type="button"
                disabled={disabled || position === 0}
                onClick={() => dispatch({ type: "moveSlide", from: position, to: position - 1 })}
                className="hover:text-paper disabled:opacity-40 pointer-coarse:min-h-10 pointer-coarse:px-1.5"
              >
                {t("← Earlier")}
              </button>
              <button
                type="button"
                disabled={disabled || position === slides - 1}
                onClick={() => dispatch({ type: "moveSlide", from: position, to: position + 1 })}
                className="hover:text-paper disabled:opacity-40 pointer-coarse:min-h-10 pointer-coarse:px-1.5"
              >
                {t("Later →")}
              </button>
            </span>
          ) : null
        }
      >
        {frame.overlay ? (
          <>
            <Input
              label={t("Words on the frame")}
              dir="auto"
              value={frame.overlay.text}
              maxLength={ADAPTER_LIMITS.overlayTextMaxChars}
              error={problem(".overlay.text")}
              disabled={disabled}
              aside={
                !disabled ? (
                  <button
                    type="button"
                    onClick={() => patchOverlay(null)}
                    className="text-xs text-steel hover:text-paper pointer-coarse:min-h-10 pointer-coarse:px-1 pointer-coarse:text-[13px]"
                  >
                    {t("No words")}
                  </button>
                ) : null
              }
              onChange={(event) => patchOverlay({ text: event.target.value })}
            />
            <div className="grid grid-cols-2 gap-3">
              <Choice
                label={t("Position")}
                value={frame.overlay.position}
                values={FrameOverlayPosition.options}
                disabled={disabled}
                onChange={(value) => patchOverlay({ position: value })}
              />
              <Choice
                label={t("Align")}
                value={frame.overlay.align}
                values={FrameOverlayAlign.options}
                disabled={disabled}
                onChange={(align) => patchOverlay({ align })}
              />
              <Choice
                label={t("Type##type-style")}
                value={frame.overlay.style}
                values={FrameOverlayStyle.options}
                disabled={disabled}
                onChange={(style) => patchOverlay({ style })}
              />
              <Choice
                label={t("Scrim")}
                value={frame.overlay.scrim}
                values={FrameOverlayScrim.options}
                disabled={disabled}
                onChange={(scrim) => patchOverlay({ scrim })}
              />
            </div>
          </>
        ) : editable ? (
          <Button size="sm" onClick={() => patchOverlay({})}>
            {t("Put words on the frame")}
          </Button>
        ) : (
          <p className="text-sm text-steel">{t("A clean frame, no words.")}</p>
        )}
        <Range
          label={t("Focus, left to right")}
          across
          value={frame.crop.focusX}
          min={0}
          max={1}
          step={0.01}
          disabled={disabled}
          onChange={(focusX) => patchFrame({ crop: { ...frame.crop, focusX } })}
        />
        <Range
          label={t("Focus, top to bottom")}
          value={frame.crop.focusY}
          min={0}
          max={1}
          step={0.01}
          disabled={disabled}
          onChange={(focusY) => patchFrame({ crop: { ...frame.crop, focusY } })}
        />
        <Range
          label={t("Zoom")}
          value={frame.crop.zoom}
          min={ADAPTER_LIMITS.zoomMin}
          max={ADAPTER_LIMITS.zoomMax}
          step={0.05}
          disabled={disabled}
          onChange={(zoom) => patchFrame({ crop: { ...frame.crop, zoom } })}
        />
        {sources.length > 1 ? (
          <Select
            label={t("Cut from")}
            value={frame.sourceAssetId}
            disabled={disabled}
            error={problem(".sourceAssetId")}
            options={sources.map((take) => ({
              value: take.id,
              label: `${take.shotId ?? t("Take")} v${take.version}`,
            }))}
            onChange={(event) => patchFrame({ sourceAssetId: event.target.value })}
          />
        ) : null}
      </Section>

      {slide ? (
        <Section title={t("Slide text")}>
          <Input
            label={t("Headline")}
            dir="auto"
            value={slide.headline}
            disabled={disabled}
            onChange={(event) =>
              dispatch({
                type: "slideText",
                index: position,
                patch: { headline: event.target.value },
              })
            }
          />
          <Textarea
            label={t("Body")}
            dir="auto"
            rows={2}
            value={slide.body}
            disabled={disabled}
            onChange={(event) =>
              dispatch({ type: "slideText", index: position, patch: { body: event.target.value } })
            }
          />
        </Section>
      ) : draft.copy.onScreenText !== null ? (
        <Section title={t("On-screen text")}>
          <Textarea
            label={t("Text")}
            dir="auto"
            rows={2}
            value={draft.copy.onScreenText}
            disabled={disabled}
            onChange={(event) => dispatch({ type: "onScreenText", text: event.target.value })}
          />
        </Section>
      ) : null}
    </div>
  );
}
