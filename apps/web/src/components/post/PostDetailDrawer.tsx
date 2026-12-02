"use client";

import { rich, t, tMessage, tPlural, apart } from "@/i18n";
import {
  aspectRatioFor,
  type ApprovalStatus,
  type AssetThumbDto,
  type CopywriterOutput,
  type Platform,
  type PostDto,
} from "@enmo/shared";
import { PLATFORM_LABEL } from "@/i18n/shared";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { viewerTimeZone } from "@/components/calendar/zoned-time";
import { studioHref } from "@/components/lab/lab-model";
import { ClientAnswerLine } from "@/components/review/ClientAnswerLine";
import { Badge } from "@/components/ui/Badge";
import { ButtonLink } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { UserText } from "@/components/ui/UserText";
import { frameSizeOf, isVideoTake, playableVideoUrl } from "@/components/vault/media";
import { TakeStatusPill } from "@/components/vault/TakeBadges";
import { TakeFrame } from "@/components/vault/TakeFrame";
import { vaultTakeHref } from "@/components/vault/vault-model";
import { useClient } from "@/hooks/useClients";
import { formatCalendarDay, formatSeconds, qaNotesText } from "./format";
import { CopyEditor } from "./CopyEditor";
import { HashtagLine } from "./HashtagLine";
import { PlatformChips, PostTypeChip } from "./PlatformChips";
import { canEditPost, PostActions } from "./PostActions";
import { PostPreview } from "./PostPreview";
import { hasPublishing } from "./publishing";
import { PublishStatusList } from "./PublishStatus";
import { StatusPill } from "./StatusPill";
import { VariantTabs } from "./VariantTabs";
import { onlyDryRun } from "./publishing";

/*
 * Everything about one post in a side sheet: the preview, each platform's variant (VariantTabs: the
 * Adapter's cut at the platform's native ratio, its text and its publish state), its shots (the
 * current take of each, linked to the Vault), the full copy (captions per platform, script scenes, slides, on-screen
 * text), QA notes, where its approval stands and, once scheduled, each platform's publish state
 * (live link, dry run, last error), with the same actions as the card. "Edit" swaps
 * the reading view for the CopyEditor in place. Built on the native <dialog> (focus trap, Escape,
 * inert page) like ui/Dialog, anchored to the right edge.
 */

export type DrawerMode = "view" | "edit";

export function PostDetailDrawer({
  post,
  open,
  onClose,
  initialMode = "view",
  initialPlatform = null,
  showCampaignLink = false,
}: {
  post: PostDto;
  open: boolean;
  onClose: () => void;
  initialMode?: DrawerMode;
  /** Open on this platform's variant, brought into view (a cut picked on the card). */
  initialPlatform?: Platform | null;
  /** Link to the campaign thread (from the kanban; the thread itself doesn't need it). */
  showCampaignLink?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className={cx(
        "fixed inset-y-0 end-0 start-auto m-0 h-dvh max-h-dvh w-full max-w-2xl overflow-visible bg-transparent p-0 text-paper",
        "backdrop:bg-void/70 backdrop:backdrop-blur-sm",
        "translate-x-0 opacity-100 transition-[opacity,translate] duration-300 ease-enmo starting:translate-x-6 starting:opacity-0 rtl:starting:-translate-x-6 max-sm:starting:translate-x-full max-sm:starting:opacity-100 max-sm:rtl:starting:-translate-x-full",
      )}
    >
      {open ? (
        <DrawerBody
          post={post}
          titleId={titleId}
          onClose={onClose}
          initialMode={initialMode}
          initialPlatform={initialPlatform}
          showCampaignLink={showCampaignLink}
        />
      ) : null}
    </dialog>
  );
}

function DrawerBody({
  post,
  titleId,
  onClose,
  initialMode,
  initialPlatform,
  showCampaignLink,
}: {
  post: PostDto;
  titleId: string;
  onClose: () => void;
  initialMode: DrawerMode;
  initialPlatform: Platform | null;
  showCampaignLink: boolean;
}) {
  const client = useClient(post.clientId);
  const variantsRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (initialPlatform) variantsRef.current?.scrollIntoView({ block: "start" });
  }, [initialPlatform]);
  const [mode, setMode] = useState<DrawerMode>(
    initialMode === "edit" && canEditPost(post) ? "edit" : "view",
  );
  const copy = post.copy;
  const approval = post.currentApproval;
  const attention = post.attentionReason ? tMessage(post.attentionReason) : null;

  return (
    <div className="flex h-full flex-col border-s border-line bg-panel shadow-[0_40px_120px_-40px_rgb(0_0_0/0.9)]">
      <header className="flex items-start justify-between gap-3 border-b border-line px-4 pt-[calc(0.75rem+var(--safe-top))] pb-3 sm:gap-6 sm:px-6 sm:pt-5 sm:pb-4">
        <div className="flex min-w-0 flex-col gap-2">
          <p className="text-xs text-steel font-medium">
            <UserText>{client.data?.name ?? t("Post")}</UserText>
            {post.targetDate ? ` · ${formatCalendarDay(post.targetDate)}` : ""}
          </p>
          <h2
            id={titleId}
            className="flex items-center gap-2.5 font-display text-xl font-medium tracking-tight"
          >
            <span className="tabular-nums text-base text-steel">{post.ref}</span>
            <span className="truncate max-sm:line-clamp-2 max-sm:whitespace-normal">
              {post.angle ?? t("Untitled post")}
            </span>
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <PostTypeChip type={post.type} />
            <StatusPill
              notPosted={onlyDryRun(post.publishing)}
              pill={post.pill}
              approved={post.approved}
              failed={post.failed}
            />
            <PlatformChips platforms={post.platforms} />
            {post.needsAttention ? (
              <Badge tone="warning" title={attention ?? undefined}>
                {t("Needs attention")}
              </Badge>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {/* On a phone it is with the other actions below, so the post's name has the header. */}
          <ButtonLink
            href={studioHref(post.id)}
            variant="ghost"
            size="sm"
            className="max-sm:hidden"
          >
            {t("Open in Studio")}
          </ButtonLink>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Close")}
            className="-me-2 flex size-9 flex-none items-center justify-center rounded-lg text-steel transition duration-200 hover:bg-paper/[0.06] hover:text-paper pointer-coarse:-my-1 pointer-coarse:size-11"
          >
            <svg
              aria-hidden
              viewBox="0 0 16 16"
              className="size-4"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.5}
              strokeLinecap="round"
            >
              <path d="m4 4 8 8M12 4l-8 8" />
            </svg>
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto overscroll-contain px-4 pt-5 pb-[calc(1.5rem+var(--safe-bottom))] [--pinned-inset:calc(1.5rem+var(--safe-bottom))] sm:px-6 sm:pt-6">
        {mode === "edit" && copy ? (
          <CopyEditor
            post={post}
            copy={copy}
            onSaved={() => setMode("view")}
            onCancel={() => setMode("view")}
          />
        ) : (
          <div className="flex flex-col gap-8">
            <div className="flex flex-col gap-6 sm:flex-row">
              <PostPreview post={post} palette={client.data?.visualStyle.palette} />
              <div className="flex min-w-0 flex-1 flex-col gap-4">
                <ApprovalLine post={post} />
                <ClientAnswerLine review={post.clientReview} />
                {post.needsAttention && attention ? (
                  <p
                    dir="auto"
                    className="rounded-md border border-amber-300/25 bg-amber-300/[0.05] px-3 py-2 text-sm text-amber-100 text-app-start"
                  >
                    {attention}
                  </p>
                ) : null}
                {post.qaNotes ? (
                  <Detail label={t("Manager QA")}>
                    <p dir="auto" className="text-sm leading-relaxed text-paper/90 text-app-start">
                      {qaNotesText(post.qaNotes)}
                    </p>
                  </Detail>
                ) : null}
                {hasPublishing(post.publishing) ? (
                  <Detail label={t("Publishing")}>
                    <PublishStatusList
                      publishing={post.publishing}
                      timeZone={client.data?.timezone ?? viewerTimeZone()}
                      detailed
                    />
                  </Detail>
                ) : null}
                <PostActions
                  post={post}
                  onEdit={() => setMode("edit")}
                  className="max-sm:[&>button]:flex-1"
                />
                <ButtonLink href={studioHref(post.id)} variant="secondary" className="sm:hidden">
                  {t("Open in Studio")}
                </ButtonLink>
                {showCampaignLink ? (
                  <Link
                    href={`/brief/${encodeURIComponent(post.campaignId)}`}
                    className="text-sm text-steel underline decoration-steel/40 underline-offset-4 transition-colors duration-200 hover:text-paper"
                  >
                    {t("Open the campaign thread")}
                  </Link>
                ) : null}
              </div>
            </div>
            {post.variants.length > 0 || post.currentAssets.length > 0 ? (
              <section
                ref={variantsRef}
                aria-label={t("Platform variants")}
                className="scroll-mt-4"
              >
                <VariantTabs
                  post={post}
                  visualStyle={client.data?.visualStyle}
                  clientName={client.data?.name}
                  timeZone={client.data?.timezone ?? viewerTimeZone()}
                  initialPlatform={initialPlatform}
                />
              </section>
            ) : null}
            {post.currentAssets.length > 0 ? <ShotsStrip post={post} /> : null}
            {copy ? (
              <CopyDetails copy={copy} />
            ) : (
              <p className="text-sm text-steel">
                {t("The Copywriter hasn't drafted this post yet.")}
              </p>
            )}
            {approval ? null : (
              <p className="text-xs text-steel font-medium">{t("No approval round yet")}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Where a shot sits in the post: "Slide 2", "Scene 3", else its shot id. */
function shotPlace(take: AssetThumbDto): string {
  if (take.slideIndex !== null) return t("Slide {slideIndex}", { slideIndex: take.slideIndex + 1 });
  if (take.sceneIndex !== null) return t("Scene {sceneIndex}", { sceneIndex: take.sceneIndex + 1 });
  return take.shotId ?? t("Shot");
}

/** The same for who can't see the picture: "p3 slide 2". */
function shotAlt(ref: string, take: AssetThumbDto): string {
  if (take.slideIndex !== null)
    return t("{ref} slide {index}", { ref, index: take.slideIndex + 1 });
  if (take.sceneIndex !== null)
    return t("{ref} scene {index}", { ref, index: take.sceneIndex + 1 });
  return take.shotId ? `${ref} ${take.shotId}` : t("{ref} shot", { ref });
}

/** The current take of each shot, in the order the post reads; each opens in EnmoLab. */
function ShotsStrip({ post }: { post: PostDto }) {
  const ratio = aspectRatioFor(post.type);
  const shots = post.currentAssets;
  return (
    <Detail label={t("Shots · {count}", { count: shots.length })}>
      <ul aria-label={t("Shots")} className="flex gap-2.5 overflow-x-auto pb-1">
        {shots.map((take) => {
          const name = [take.shotId, `v${take.version}`].filter(Boolean).map(apart).join(" · ");
          return (
            <li key={take.id} className="shrink-0">
              <Link
                href={vaultTakeHref(take.id)}
                aria-label={t("Open {name} in EnmoLab", { name })}
                className="flex w-24 flex-col gap-1.5 rounded-lg border border-line p-1.5 transition duration-200 ease-enmo hover:-translate-y-px hover:border-paper/25"
              >
                <TakeFrame
                  take={take}
                  size={frameSizeOf(take, ratio)}
                  alt={shotAlt(post.ref, take)}
                  className="h-28 w-full"
                  frameClassName="rounded-sm"
                >
                  {take.status === "READY" ? null : (
                    <TakeStatusPill
                      status={take.status}
                      onMedia
                      className="pointer-events-none absolute top-1 start-1"
                    />
                  )}
                </TakeFrame>
                <span className="flex items-center justify-between gap-1 tabular-nums text-xs leading-none">
                  <span className="truncate text-paper">
                    {take.shotId ?? t("shot")}
                    {isVideoTake(take) ? (
                      <span className="text-steel">
                        {" · "}
                        {post.placeholderVisuals && playableVideoUrl(take) === null
                          ? t("stand-in")
                          : t("clip")}
                      </span>
                    ) : null}
                  </span>
                  <span className="text-steel">v{take.version}</span>
                </span>
                <span className="truncate text-xs leading-none text-steel">{shotPlace(take)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Detail>
  );
}

/** How a round stands, as a word in its line. */
const ROUND_STATUS: Readonly<Record<ApprovalStatus, string>> = {
  PENDING: t("pending##round"),
  APPROVED: t("approved##round"),
  CHANGES_REQUESTED: t("changes requested##round"),
  CANCELLED: t("cancelled##round"),
};

/** Which step of the chain has the round, and its name; null when neither says anything. */
function stepLine(approval: NonNullable<PostDto["currentApproval"]>): string | null {
  const name = approval.stepName ? tMessage(approval.stepName) : null;
  if (approval.stepCount <= 1) return name;
  const place = { step: approval.currentStep + 1, steps: approval.stepCount };
  return name
    ? t("step {step} of {steps}: {name}", { ...place, name })
    : t("step {step} of {steps}", place);
}

/** "Round 2 · pending · step 1 of 2: Account lead · 3 human edits" */
function ApprovalLine({ post }: { post: PostDto }) {
  const approval = post.currentApproval;
  if (!approval) return null;
  return (
    <p className="text-xs text-steel font-medium">
      {[
        t("Round {round}", { round: approval.round }),
        ROUND_STATUS[approval.status],
        approval.status === "PENDING" ? stepLine(approval) : null,
        post.humanEditCount > 0
          ? tPlural(post.humanEditCount, {
              one: "{count} human edit",
              other: "{count} human edits",
            })
          : null,
      ]
        .filter(Boolean)
        .map(apart)
        .join(" · ")}
    </p>
  );
}

function CopyDetails({ copy }: { copy: CopywriterOutput }) {
  return (
    <div className="flex flex-col gap-6">
      <Detail label={t("Caption")}>
        <p dir="auto" className="text-sm leading-relaxed whitespace-pre-wrap text-paper/90">
          {copy.caption}
        </p>
      </Detail>
      {copy.platformCaptions.length > 0 ? (
        <Detail label={t("Per platform")}>
          <ul className="flex flex-col gap-3">
            {copy.platformCaptions.map((entry) => (
              <li key={entry.platform} className="rounded-md border border-line px-3 py-2.5">
                <p className="mb-1 text-xs text-steel font-medium">
                  {PLATFORM_LABEL[entry.platform]}
                </p>
                <p dir="auto" className="text-sm leading-relaxed whitespace-pre-wrap text-paper/85">
                  {entry.caption}
                </p>
              </li>
            ))}
          </ul>
        </Detail>
      ) : null}
      {copy.script ? (
        <Detail
          label={t("Script · {length} · hook at {hookTime}", {
            length: formatSeconds(copy.script.totalDurationSec),
            hookTime: formatSeconds(copy.script.hookTimestampSec),
          })}
        >
          <ol className="flex flex-col divide-y divide-line rounded-md border border-line">
            {copy.script.scenes.map((scene) => (
              <li
                key={scene.index}
                className="grid grid-cols-1 gap-1 px-3 py-2.5 sm:grid-cols-[5.5rem_1fr]"
              >
                <span className="tabular-nums text-xs text-steel ">
                  {/* A scene's time reads from its start to its end, as on the timeline. */}
                  <bdi dir="ltr">
                    {formatSeconds(scene.startSec)}–
                    {formatSeconds(scene.startSec + scene.durationSec)}
                  </bdi>
                </span>
                <div className="flex flex-col gap-1">
                  <p dir="auto" className="text-sm text-paper/90 text-app-start">
                    {scene.voiceover}
                  </p>
                  <p className="text-xs text-steel">
                    {rich("On screen: {overlayText}", {
                      overlayText: (
                        <UserText className="text-paper/80">{scene.overlayText}</UserText>
                      ),
                    })}
                  </p>
                  <p dir="auto" className="text-xs text-steel italic text-app-start">
                    {scene.visualNote}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </Detail>
      ) : null}
      {copy.slides ? (
        <Detail label={t("Slides · {count}", { count: copy.slides.length })}>
          <ol className="flex flex-col gap-2">
            {copy.slides.map((slide, index) => (
              <li key={slide.index} className="rounded-md border border-line px-3 py-2.5">
                <p className="text-sm font-medium text-paper">
                  <span className="me-2 tabular-nums text-xs text-steel">{index + 1}</span>
                  <UserText>{slide.headline}</UserText>
                </p>
                <p dir="auto" className="mt-1 text-sm text-steel text-app-start">
                  {slide.body}
                </p>
              </li>
            ))}
          </ol>
        </Detail>
      ) : null}
      {copy.onScreenText ? (
        <Detail label={t("On-screen text")}>
          <p dir="auto" className="text-sm text-paper/90 text-app-start">
            {copy.onScreenText}
          </p>
        </Detail>
      ) : null}
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
        <Detail label={t("Call to action")}>
          <p dir="auto" className="text-sm text-paper/90 text-app-start">
            {copy.cta}
          </p>
        </Detail>
        <Detail label={t("Alt text")}>
          <p dir="auto" className="text-sm text-paper/90 text-app-start">
            {copy.altText}
          </p>
        </Detail>
      </div>
      {copy.hashtags.length > 0 ? (
        <Detail label={t("Hashtags")}>
          <p className="tabular-nums text-xs leading-relaxed text-steel">
            <HashtagLine hashtags={copy.hashtags} />
          </p>
        </Detail>
      ) : null}
    </div>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-xs text-steel font-medium">{label}</h3>
      {children}
    </section>
  );
}
