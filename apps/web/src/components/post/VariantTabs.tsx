"use client";

import {
  PLATFORM_LABEL,
  PLATFORM_LIMITS,
  type Platform,
  type PostDto,
  type VisualStyleTokens,
} from "@enmo/shared";
import { useState } from "react";
import { PLATFORM_DOT } from "@/components/clients/platforms";
import { cx } from "@/components/ui/cx";
import { Tabs } from "@/components/ui/Tabs";
import { useRuntimeCapabilities } from "@/lib/capabilities";
import { publishLine } from "./publishing";
import { DryRunTag, PublishMark } from "./PublishStatus";
import { FrameThumb, VariantPreview } from "./VariantPreview";
import {
  aspectOf,
  formatFacts,
  hasCutFrames,
  hashtagLine,
  pixelsOf,
  tabName,
  textFit,
  variantTabs,
  type VariantTab,
} from "./variants";

/*
 * A post as each of its platforms gets it (DESIGN §F "Adapter formats", MASTER_PLAN §03): one tab
 * per platform of the post (Instagram, Facebook, TikTok), each with the Adapter's cut at the
 * platform's native ratio (a carousel steps through its slides; a video plays, live as the
 * EnmoReel where the assembler didn't burn its overlays in), the text that goes out there counted
 * against the platform's limits, and that platform's publish state: LIVE with its link, DRY RUN,
 * or the last error. On TikTok it says when posts go out SELF_ONLY (an app TikTok hasn't audited yet).
 * VariantStrip is the card's row of small cuts, each opening the drawer on its tab.
 */

export function VariantTabs({
  post,
  visualStyle,
  clientName,
  timeZone,
  initialPlatform,
}: {
  post: PostDto;
  visualStyle?: VisualStyleTokens | null;
  /** The client's name, which closes a reel's live preview. */
  clientName?: string | null;
  /** The client's zone: publish times are the client's. */
  timeZone: string;
  initialPlatform?: Platform | null;
}) {
  const tabs = variantTabs(post);
  const [active, setActive] = useState(() => tabId(initialPlatform ?? tabs[0]?.platform));
  if (tabs.length === 0) return null;
  return (
    <Tabs
      label="Platform variants"
      value={active}
      onValueChange={setActive}
      panelClassName="pt-5"
      items={tabs.map((tab) => ({
        id: tabId(tab.platform),
        label: <TabLabel tab={tab} />,
        content: (
          <VariantPanel
            tab={tab}
            post={post}
            visualStyle={visualStyle}
            clientName={clientName}
            timeZone={timeZone}
          />
        ),
      }))}
    />
  );
}

function tabId(platform: Platform | undefined): string {
  return platform?.toLowerCase() ?? "";
}

function TabLabel({ tab }: { tab: VariantTab }) {
  const status = tab.publish?.status ?? null;
  return (
    <>
      <span aria-hidden className={cx("size-1.5 rounded-full", PLATFORM_DOT[tab.platform])} />
      {PLATFORM_LABEL[tab.platform]}
      {tab.format ? (
        <span className="font-mono text-[10px] tracking-[0.06em] text-steel">
          {aspectOf(tab.format)}
        </span>
      ) : null}
      {status === "PUBLISHED" ? (
        <span title="Live" className="size-1.5 animate-agent-pulse rounded-full bg-enmo">
          <span className="sr-only">, live</span>
        </span>
      ) : status === "FAILED" ? (
        <span title="Failed" className="size-1.5 rounded-full bg-red-400">
          <span className="sr-only">, failed</span>
        </span>
      ) : null}
    </>
  );
}

function VariantPanel({
  tab,
  post,
  visualStyle,
  clientName,
  timeZone,
}: {
  tab: VariantTab;
  post: PostDto;
  visualStyle?: VisualStyleTokens | null;
  clientName?: string | null;
  timeZone: string;
}) {
  const frames = tab.variant?.frames ?? [];
  return (
    <div className="flex flex-wrap items-start gap-6">
      <VariantPreview tab={tab} post={post} visualStyle={visualStyle} clientName={clientName} />
      {tab.format ? (
        <div className="flex min-w-[15rem] flex-1 flex-col gap-5">
          <p className="font-mono text-[11px] tracking-[0.08em] text-steel uppercase">
            {formatFacts(tab.format, tab.kind, frames.length)}
            {frames.length === 0 ? " · not cut yet" : ""}
          </p>
          <PublishState tab={tab} timeZone={timeZone} />
          {tab.platform === "TIKTOK" ? <TikTokRules /> : null}
          <CaptionBlock tab={tab} />
          {tab.kind === "video" && frames.length > 1 ? <SceneStrip tab={tab} /> : null}
        </div>
      ) : null}
    </div>
  );
}

function PublishState({ tab, timeZone }: { tab: VariantTab; timeZone: string }) {
  if (!tab.publish) return null;
  const line = publishLine(tab.publish, timeZone);
  return (
    <section
      aria-label={`${PLATFORM_LABEL[tab.platform]} publishing`}
      className="flex flex-col gap-2"
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
        <PublishMark status={line.mark} />
        {line.when ? (
          <span className="font-mono text-[11px] text-steel tabular-nums">{line.when}</span>
        ) : null}
        {line.dryRun ? <DryRunTag long /> : null}
      </div>
      {line.liveUrl ? (
        <a
          href={line.liveUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="self-start text-sm text-paper underline decoration-paper/30 underline-offset-4 transition-colors duration-200 hover:decoration-paper"
        >
          View live post<span aria-hidden> ↗</span>
        </a>
      ) : null}
      {line.error ? (
        <p className="rounded-md border border-red-400/25 bg-red-500/[0.06] px-2.5 py-1.5 text-xs text-red-200">
          {line.error}
        </p>
      ) : null}
    </section>
  );
}

/** What TikTok holds every ENMO post to: SELF_ONLY until the app is audited, and the AI label. */
function TikTokRules() {
  const runtime = useRuntimeCapabilities();
  const audited = runtime.data?.tiktok.audited;
  return (
    <ul
      aria-label="TikTok rules"
      className="flex flex-col gap-1.5 text-xs leading-relaxed text-steel"
    >
      {audited === false ? (
        <li>
          <span className="mr-1.5 font-mono text-[10px] tracking-[0.08em] text-amber-200">
            SELF_ONLY
          </span>
          TikTok hasn&apos;t audited the app yet, so this goes out visible to the account alone.
        </li>
      ) : null}
      {PLATFORM_LIMITS.TIKTOK.aiGeneratedDisclosure ? (
        <li>
          <span className="mr-1.5 font-mono text-[10px] tracking-[0.08em] text-paper/80">
            AI-GENERATED
          </span>
          Labelled as AI-generated content, as TikTok requires.
        </li>
      ) : null}
    </ul>
  );
}

function CaptionBlock({ tab }: { tab: VariantTab }) {
  if (!tab.text) return null;
  const fit = textFit(tab.platform, tab.text);
  const tags = hashtagLine(tab.text.hashtags);
  const over = fit.overChars || fit.overTags;
  return (
    <section aria-label={`${PLATFORM_LABEL[tab.platform]} caption`} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h4 className="font-mono text-[11px] tracking-[0.16em] text-steel uppercase">Caption</h4>
        <p
          title={`What ${PLATFORM_LABEL[tab.platform]} gets: the caption with its hashtags`}
          className="font-mono text-[11px] text-steel tabular-nums"
        >
          <span className={cx(fit.overChars && "text-red-300")}>{fit.chars}</span>
          <span aria-hidden> · </span>
          <span className="sr-only">characters, </span>
          <span className={cx(fit.overTags && "text-red-300")}>{fit.tags}</span>
        </p>
      </div>
      <p className="text-sm leading-relaxed whitespace-pre-wrap text-paper/90">
        {tab.text.caption}
      </p>
      {tags ? (
        <p className="font-mono text-xs leading-relaxed break-words text-steel">{tags}</p>
      ) : null}
      {over ? (
        <p role="note" className="text-xs text-red-300">
          Over {PLATFORM_LABEL[tab.platform]}&apos;s limit: it won&apos;t publish until it&apos;s
          shorter.
        </p>
      ) : null}
    </section>
  );
}

/** A video variant's frames, one per scene: what the Adapter cut and set on each. */
function SceneStrip({ tab }: { tab: VariantTab }) {
  const frames = tab.variant?.frames ?? [];
  if (!tab.format) return null;
  const pixels = pixelsOf(tab.format);
  return (
    <section aria-label="Scene frames" className="flex flex-col gap-2">
      <h4 className="font-mono text-[11px] tracking-[0.16em] text-steel uppercase">
        Scenes · {frames.length}
      </h4>
      <ol className="flex flex-wrap gap-2">
        {frames.map((frame, index) => (
          <li
            key={frame.assetId}
            title={frame.overlay?.text}
            className="flex flex-col items-center gap-1"
          >
            <FrameThumb frame={frame} pixels={pixels} />
            <span className="font-mono text-[9px] text-steel tabular-nums">{index + 1}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/**
 * The card's row of cuts, one per platform the Adapter cut the post for, at their native ratios;
 * each opens the post's drawer on that platform's tab. Nothing until the Adapter has cut it.
 */
export function VariantStrip({
  post,
  visualStyle,
  onOpen,
  className,
}: {
  post: PostDto;
  visualStyle?: VisualStyleTokens | null;
  onOpen: (platform: Platform) => void;
  className?: string;
}) {
  if (!hasCutFrames(post)) return null;
  const tabs = variantTabs(post).filter((tab) => tab.format !== null);
  return (
    <ul aria-label="Platform cuts" className={cx("flex flex-wrap items-end gap-3", className)}>
      {tabs.map((tab) => (
        <li key={tab.platform}>
          <button
            type="button"
            onClick={() => onOpen(tab.platform)}
            aria-label={`Open the ${tabName(tab)} cut`}
            className="group flex flex-col items-start gap-1.5 rounded-sm transition duration-200 ease-enmo hover:-translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper/60"
          >
            <VariantPreview
              tab={tab}
              post={post}
              visualStyle={visualStyle}
              size="thumb"
              className="transition duration-200 group-hover:ring-paper/30"
            />
            <span className="inline-flex items-center gap-1 font-mono text-[9px] leading-none tracking-[0.06em] text-steel">
              <span aria-hidden className={cx("size-1 rounded-full", PLATFORM_DOT[tab.platform])} />
              {tab.format ? aspectOf(tab.format) : ""}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
