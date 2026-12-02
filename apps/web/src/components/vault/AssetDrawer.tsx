"use client";

import { rich, t, tPlural } from "@/i18n";
import { MASTER_ASPECT_RATIO, aspectRatioFor, type AssetDetailDto } from "@enmo/shared";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { quickConversationHref } from "@/components/chat/conversation-model";
import { PostTypeChip } from "@/components/post/PlatformChips";
import { Button, ButtonLink } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { FormAlert } from "@/components/ui/Field";
import { Name } from "@/components/ui/Name";
import { LoadingRegion, Skeleton, SkeletonText } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { designHref } from "@/components/lab/design-model";
import { downloadTake } from "@/components/lab/download";
import { useAsset, useRegenerateAsset } from "@/hooks/useAssets";
import { errorMessage } from "@/lib/api";
import { useCan, useSession } from "@/lib/auth";
import { LineageTimeline } from "./LineageTimeline";
import { frameSizeOf, playableVideoUrl } from "./media";
import { RegenerateForm } from "./RegenerateForm";
import { RevisionChat } from "./RevisionChat";
import { MockChip, ProviderChip, TakeStatusPill, VersionBadge, VideoBadge } from "./TakeBadges";
import { Detail, TakeDetails } from "./TakeDetails";
import { TakeFrame } from "./TakeFrame";
import {
  canRegenerate,
  instructionOf,
  lineageInFlight,
  lineageSteps,
  pendingTakeId,
  providerLabel,
  revisionTurns,
  selectedTake,
  shotLabel,
} from "./vault-model";

/*
 * One take in a side sheet (DESIGN §G vault/AssetDrawer): the large preview with Download, the
 * lineage of its shot, the revision chat (each version answering the request that made it, then
 * the box for the next one), the prompt and review. Built on the native <dialog> like
 * PostDetailDrawer. A picture made in a quick conversation opens here too, with its versions and
 * a link back to its conversation; it has no shot to regenerate and no review, so neither is shown.
 * After a Regenerate the stage follows the new version: it shimmers while it renders and swaps to
 * the image when asset.updated (over SSE) refreshes the lineage.
 */

export function AssetDrawer({ assetId, onClose }: { assetId: string | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const open = assetId !== null;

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
      {assetId ? (
        <DrawerBody key={assetId} assetId={assetId} titleId={titleId} onClose={onClose} />
      ) : null}
    </dialog>
  );
}

function DrawerBody({
  assetId,
  titleId,
  onClose,
}: {
  assetId: string;
  titleId: string;
  onClose: () => void;
}) {
  const asset = useAsset(assetId);

  if (asset.isPending) {
    return (
      <Panel titleId={titleId} title={t("Loading take…")} onClose={onClose}>
        <LoadingRegion label={t("Loading take")}>
          <Skeleton className="h-[min(58vh,600px)] w-full rounded-xl" />
          <SkeletonText className="mt-8" lines={4} />
        </LoadingRegion>
      </Panel>
    );
  }
  if (asset.isError) {
    return (
      <Panel titleId={titleId} title={t("Take unavailable")} onClose={onClose}>
        <div className="flex flex-col items-start gap-4">
          <FormAlert>{errorMessage(asset.error)}</FormAlert>
          <Button onClick={() => void asset.refetch()}>{t("Try again")}</Button>
        </div>
      </Panel>
    );
  }
  return <TakeView detail={asset.data} titleId={titleId} onClose={onClose} />;
}

function TakeView({
  detail,
  titleId,
  onClose,
}: {
  detail: AssetDetailDto;
  titleId: string;
  onClose: () => void;
}) {
  const toast = useToast();
  const session = useSession();
  const mayRegenerate = useCan("assets.regenerate");
  const regenerate = useRegenerateAsset();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [downloading, setDownloading] = useState(false);
  // The file host refused the page; its own link still opens on a click.
  const [unreadableId, setUnreadableId] = useState<string | null>(null);

  const take = selectedTake(detail, selectedId);
  const steps = lineageSteps(detail);
  const ratio = take.post ? aspectRatioFor(take.post.type) : MASTER_ASPECT_RATIO;
  const current = take.id === detail.lineage.currentAssetId;
  const turns = revisionTurns(steps);
  const mayRevise = mayRegenerate && canRegenerate(take);

  async function download() {
    setDownloading(true);
    try {
      const how = await downloadTake(take);
      setUnreadableId(how === "unreadable" ? take.id : null);
    } catch (error) {
      toast.error(t("Download failed"), errorMessage(error));
    } finally {
      setDownloading(false);
    }
  }

  function startRegenerate() {
    const source = take;
    const instruction = instructionOf(note);
    // The stage follows the new version at once: its placeholder, then the API's take.
    setSelectedId(pendingTakeId(source.id));
    regenerate.mutate(
      {
        source,
        instruction,
        createdBy: { id: session.user.id, name: session.user.name },
      },
      {
        onSuccess: (created) => {
          setSelectedId(created.id);
          setNote("");
          toast.success(
            t("v{version} is rendering", { version: created.version }),
            instruction === null
              ? t("The Visual Director has the shot back.")
              : t("The Visual Director has the shot back, with your note word for word."),
          );
        },
        onError: () => setSelectedId(source.id),
      },
    );
  }

  return (
    <Panel
      titleId={titleId}
      title={
        <>
          <span className="tabular-nums text-base">
            {take.role === "STANDALONE"
              ? take.kind === "VIDEO"
                ? t("Video")
                : t("Picture")
              : shotLabel(take)}
          </span>{" "}
          <VersionBadge version={take.version} size="md" />
        </>
      }
      eyebrow={
        <>
          <Name>{take.client.name}</Name>
          {take.campaign ? (
            <>
              {" "}
              · <Name>{take.campaign.name}</Name>
            </>
          ) : null}
        </>
      }
      chips={
        <>
          <TakeStatusPill status={take.status} standIn={take.provider === "mock"} size="md" />
          {take.post ? <PostTypeChip type={take.post.type} /> : null}
          {playableVideoUrl(take) !== null ? (
            <VideoBadge durationSec={take.durationSec} size="md" />
          ) : null}
          <ProviderChip label={providerLabel(take)} size="md" />
          {take.provider === "mock" ? <MockChip size="md" /> : null}
        </>
      }
      onClose={onClose}
    >
      <div className="flex flex-col gap-8">
        <TakeFrame
          take={take}
          size={frameSizeOf(take, ratio)}
          alt={take.prompt}
          dimmed={take.status === "REJECTED"}
          playable
          labelled
          eager
          className="h-[min(58vh,600px)] w-full rounded-xl border border-line bg-void/60"
          frameClassName="rounded-md"
        >
          {current || take.status === "REJECTED" ? (
            <span
              className={cx(
                "pointer-events-none absolute top-3 start-3 inline-flex h-6 items-center rounded-full px-2.5 text-xs font-medium",
                current ? "bg-paper/90 text-void" : "border border-line bg-void/75 text-steel",
              )}
            >
              {!current
                ? t("Rejected take")
                : take.role === "STANDALONE"
                  ? t("Newest version")
                  : t("Current take")}
            </span>
          ) : null}
        </TakeFrame>

        {take.status === "READY" && take.url ? (
          <div className="-mt-4 flex flex-wrap items-center justify-end gap-3">
            {unreadableId === take.id ? (
              <p className="text-xs text-steel">
                {rich(
                  "The file host didn't allow a direct download. <link>Open the file</link> and save it from there.",
                  {
                    link: (text) => (
                      <a
                        href={take.url ?? undefined}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-paper underline underline-offset-4"
                      >
                        {text}
                      </a>
                    ),
                  },
                )}
              </p>
            ) : null}
            <Button
              variant="secondary"
              size="sm"
              loading={downloading}
              onClick={() => void download()}
            >
              {t("Download")}
            </Button>
          </div>
        ) : null}

        <Detail
          label={tPlural(steps.length, {
            one: "Lineage · {count} version",
            other: "Lineage · {count} versions",
          })}
        >
          <LineageTimeline
            steps={steps}
            selectedId={take.id}
            fallbackRatio={ratio}
            onSelect={setSelectedId}
          />
        </Detail>

        {mayRevise || turns.length > 0 ? (
          <Detail
            label={
              turns.length > 0 ? t("Revisions · {count}", { count: turns.length }) : t("Revisions")
            }
          >
            <RevisionChat turns={turns} />
          </Detail>
        ) : null}

        {mayRevise ? (
          <Detail label={t("Ask for a revision")}>
            <RegenerateForm
              note={note}
              onNoteChange={setNote}
              blockedReason={
                lineageInFlight(detail)
                  ? t("A take of this shot is still rendering. Regenerate once it lands.")
                  : null
              }
              pending={regenerate.isPending}
              error={regenerate.isError ? regenerate.error : null}
              onSubmit={startRegenerate}
              designHref={take.params.origin === "design" ? designHref(take.client.id) : null}
            />
          </Detail>
        ) : null}

        <TakeDetails take={take} />

        {take.campaign ? (
          <Link
            href={`/brief/${encodeURIComponent(take.campaign.id)}`}
            className="self-start text-sm text-steel underline decoration-steel/40 underline-offset-4 transition-colors duration-200 hover:text-paper"
          >
            {t("Open the campaign thread")}
          </Link>
        ) : null}
        {take.threadId ? (
          <ButtonLink href={quickConversationHref(take.threadId)} size="sm" className="self-start">
            {t("Ask for a change in its conversation")}
          </ButtonLink>
        ) : null}
      </div>
    </Panel>
  );
}

function Panel({
  titleId,
  title,
  eyebrow,
  chips,
  onClose,
  children,
}: {
  titleId: string;
  title: ReactNode;
  eyebrow?: ReactNode;
  chips?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="flex h-full flex-col border-s border-line bg-panel shadow-[0_40px_120px_-40px_rgb(0_0_0/0.9)]">
      <header className="flex items-start justify-between gap-3 border-b border-line px-4 pt-[calc(0.75rem+var(--safe-top))] pb-3 sm:gap-6 sm:px-6 sm:pt-5 sm:pb-4">
        <div className="flex min-w-0 flex-col gap-2">
          <p className="truncate text-xs text-steel font-medium">{eyebrow || t("EnmoLab")}</p>
          <h2
            id={titleId}
            className="flex items-center gap-2.5 font-display text-xl font-medium tracking-tight"
          >
            {title}
          </h2>
          {chips ? <div className="flex flex-wrap items-center gap-2">{chips}</div> : null}
        </div>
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
      </header>
      <div className="flex-1 overflow-y-auto overscroll-contain px-4 pt-5 pb-[calc(1.5rem+var(--safe-bottom))] [--pinned-inset:calc(1.5rem+var(--safe-bottom))] sm:px-6 sm:pt-6">
        {children}
      </div>
    </div>
  );
}
