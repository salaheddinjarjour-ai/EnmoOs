"use client";

import { rich, t } from "@/i18n";
import type { AssetDto, DesignArtifactDto, PostStatus } from "@enmo/shared";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { Dialog } from "@/components/ui/Dialog";
import { FormAlert } from "@/components/ui/Field";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { formatDateTime } from "@/components/ui/time";
import { useToast } from "@/components/ui/Toast";
import { playableVideoUrl, stillUrlOf } from "@/components/vault/media";
import { useAsset, useAssetList } from "@/hooks/useAssets";
import { useClients } from "@/hooks/useClients";
import { useApplyDesign, useDesignArtifacts, useDiscardDesign } from "@/hooks/useDesignArtifacts";
import { usePosts } from "@/hooks/usePosts";
import { errorMessage } from "@/lib/api";
import {
  applyOutcome,
  applyPreview,
  artifactPreview,
  artifactStatusLine,
  draftActions,
  draftDownloadUrl,
  fileSize,
  inUseLabel,
  kindLabel,
  lengthLabel,
  newPreview,
  nextVersionOf,
  pixelSize,
  setAsideNote,
  shortFingerprint,
  targetBlock,
  targetLabel,
  targetNote,
  targetsOf,
  usedAs,
  newUseLabel,
} from "./design-sync-model";
import { FileGlyph } from "./DesignGlyphs";

/*
 * One file brought in from Design (milestone 6), in a dialog: the copy ENMO holds, large, with what
 * is known about it, and what can be done with it. A picture or video draft can be used as a new
 * one of the client, or as the next version of something that is current now (a post's shot, a
 * picture on no post): a confirm step says what that will do before it is done, and a refusal
 * shows the server's reason as it was given. A target the server would refuse for what the page can
 * see (its post can't change any more, or the design isn't the shot's shape) is shown, but can't be
 * chosen, with the reason. A Design file is only downloaded or set aside. Once used, the draft says
 * which version it became, and opens it in the asset drawer. The client named is the draft's own,
 * whatever the client bar says; a draft someone else set aside meanwhile says it is gone.
 */

type Step =
  | { kind: "main" }
  | { kind: "pick" }
  | { kind: "confirm-version"; target: AssetDto }
  | { kind: "confirm-new" }
  | { kind: "set-aside" };

export function DesignDraftDialog({
  artifact,
  onClose,
  onOpenAsset,
}: {
  /** The draft to show (the newest known copy is read from the client's list); null for none. */
  artifact: DesignArtifactDto | null;
  onClose: () => void;
  /** Opens the asset version a used draft became. */
  onOpenAsset: (assetId: string) => void;
}) {
  const list = useDesignArtifacts(artifact?.clientId ?? null);
  const clients = useClients();
  const clientName =
    clients.data?.find((client) => client.id === artifact?.clientId)?.name ?? t("this client");
  // The list has loaded and no longer holds it: someone set it aside (or it fell off the list).
  const gone =
    artifact !== null &&
    list.isSuccess &&
    !list.isPlaceholderData &&
    !list.data.items.some((item) => item.id === artifact.id);
  const live = artifact
    ? (list.data?.items.find((item) => item.id === artifact.id) ?? artifact)
    : null;
  // While something is being saved, Escape and the backdrop don't close the dialog.
  const [busy, setBusy] = useState(false);

  return (
    <Dialog
      open={live !== null}
      onClose={onClose}
      size="lg"
      dismissible={!busy}
      title={
        <span dir="auto" className="[overflow-wrap:anywhere]">
          {live?.name}
        </span>
      }
      description={live ? (gone ? t("No longer available") : artifactStatusLine(live)) : undefined}
    >
      {live && gone && !busy ? (
        <p className="text-sm leading-relaxed text-steel">
          {t(
            "This draft is no longer available: someone set it aside. The file in OpenDesign is untouched. Bring it in again from Design to use it.",
          )}
        </p>
      ) : live ? (
        <DraftBody
          key={live.id}
          artifact={live}
          clientName={clientName}
          onBusy={setBusy}
          onClose={onClose}
          onOpenAsset={onOpenAsset}
        />
      ) : null}
    </Dialog>
  );
}

function DraftBody({
  artifact,
  clientName,
  onBusy,
  onClose,
  onOpenAsset,
}: {
  artifact: DesignArtifactDto;
  clientName: string;
  onBusy: (busy: boolean) => void;
  onClose: () => void;
  onOpenAsset: (assetId: string) => void;
}) {
  const toast = useToast();
  const apply = useApplyDesign();
  const discard = useDiscardDesign();
  const busy = apply.isPending || discard.isPending;
  useEffect(() => {
    onBusy(busy);
  }, [busy, onBusy]);
  useEffect(() => () => onBusy(false), [onBusy]);
  const [step, setStep] = useState<Step>({ kind: "main" });
  const actions = draftActions(artifact);
  const used = inUseLabel(artifact);
  const download = actions.download ? draftDownloadUrl(artifact) : null;

  // Each step starts clean, with the focus on its first words rather than lost with the button
  // that led there.
  const stepRef = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  const { reset: resetApply } = apply;
  const { reset: resetDiscard } = discard;
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    stepRef.current?.focus();
  }, [step]);
  const go = (next: Step) => {
    resetApply();
    resetDiscard();
    setStep(next);
  };

  const use = (target: AssetDto | null) =>
    apply.mutate(
      {
        artifact,
        body: target ? { as: "version", assetId: target.id } : { as: "new" },
      },
      {
        onSuccess: (response) => {
          const outcome = applyOutcome(response);
          toast.success(outcome.title, outcome.description);
          setStep({ kind: "main" });
        },
      },
    );

  const setAside = () =>
    discard.mutate(artifact, {
      onSuccess: () => {
        toast.success(
          t("Set aside##state"),
          t("ENMO's copy of {artifact} is removed; the file in OpenDesign is untouched.", {
            artifact: artifact.name,
          }),
        );
        onClose();
      },
    });

  const main = step.kind === "main";
  return (
    <div ref={stepRef} tabIndex={-1} className="flex flex-col gap-5 outline-none">
      {/* The copy and what is known about it side by side where there is room, so the actions
          under them are in view without scrolling. */}
      <div className={cx(main && "grid grid-cols-1 gap-5 md:grid-cols-2 md:items-start")}>
        <Preview artifact={artifact} compact={!main} />
        {main ? <Facts artifact={artifact} /> : null}
      </div>

      <div className="flex flex-col gap-5 empty:hidden">
        {step.kind === "main" ? (
          <>
            {used ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-raised px-4 py-3">
                <p className="text-sm text-paper">
                  <span className="font-semibold">
                    {rich("In use as {usedAs}", { usedAs: usedAs(artifact) })}
                  </span>
                  {artifact.asset?.isCurrent === false ? (
                    <span className="text-steel"> {t("· replaced since by a newer version")}</span>
                  ) : null}
                </p>
                {actions.openAsset ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onOpenAsset(actions.openAsset!.id)}
                  >
                    {actions.openAsset.label}
                  </Button>
                ) : null}
              </div>
            ) : null}
            {artifact.kind === "FILE" && artifact.status === "STAGED" ? (
              <p className="text-sm leading-relaxed text-steel">
                {t(
                  "Only pictures and videos can be used in EnmoLab. This stays a Design file: download it, or set it aside.",
                )}
              </p>
            ) : null}
            {apply.isError ? <FormAlert>{errorMessage(apply.error)}</FormAlert> : null}
          </>
        ) : step.kind === "pick" ? (
          <TargetPicker
            artifact={artifact}
            clientName={clientName}
            onPick={(target) => go({ kind: "confirm-version", target })}
            onBack={() => go({ kind: "main" })}
          />
        ) : step.kind === "confirm-version" ? (
          <ConfirmVersion
            target={step.target}
            pending={apply.isPending}
            error={apply.isError ? apply.error : null}
            onBack={() => go({ kind: "pick" })}
            onConfirm={() => use(step.target)}
          />
        ) : step.kind === "confirm-new" ? (
          <Confirm
            title={newUseLabel(artifact.kind)}
            sentence={newPreview(artifact.kind, clientName)}
            confirmLabel={t("Use it")}
            pending={apply.isPending}
            error={apply.isError ? apply.error : null}
            onBack={() => go({ kind: "main" })}
            onConfirm={() => use(null)}
          />
        ) : (
          <Confirm
            title={t("Set aside this draft?")}
            sentence={setAsideNote(artifact.name)}
            confirmLabel={t("Set aside")}
            backLabel={t("Keep it")}
            tone="danger"
            pending={discard.isPending}
            error={discard.isError ? discard.error : null}
            onBack={() => go({ kind: "main" })}
            onConfirm={setAside}
          />
        )}
      </div>

      {/* What can be done, kept in view at the foot of the dialog while the rest scrolls. */}
      {main && (actions.useVersion || actions.useNew || download || actions.setAside) ? (
        <div className="sticky bottom-0 z-10 -mx-6 -mb-5 flex flex-wrap items-center gap-2 border-t border-line bg-panel px-6 pt-4 pb-5 max-sm:-mx-4 max-sm:-mb-[calc(1rem+var(--safe-bottom))] max-sm:px-4 max-sm:pt-3 max-sm:pb-[max(0.75rem,var(--safe-bottom))]">
          {actions.useVersion ? (
            <Button variant="primary" onClick={() => go({ kind: "pick" })}>
              {t("Use as the next version of…")}
            </Button>
          ) : null}
          {actions.useNew ? (
            <Button variant="secondary" onClick={() => go({ kind: "confirm-new" })}>
              {actions.useNew}
            </Button>
          ) : null}
          {download ? (
            <a href={download} download className={buttonClasses("secondary", "md")}>
              {t("Download")}
            </a>
          ) : null}
          {actions.setAside ? (
            <Button
              variant="ghost"
              className="sm:ms-auto"
              onClick={() => go({ kind: "set-aside" })}
            >
              {t("Set aside")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** The copy ENMO holds, as large as fits; smaller while a step below it asks something. */
function Preview({ artifact, compact }: { artifact: DesignArtifactDto; compact: boolean }) {
  const preview = artifactPreview(artifact);
  const box =
    "flex w-full items-center justify-center overflow-hidden rounded-xl border border-line bg-void/60";
  const frame = cx(box, compact ? "h-36" : "h-[min(30vh,16rem)] md:h-[min(50vh,25rem)]");
  switch (preview.mode) {
    case "image":
      return (
        <div className={frame}>
          {/* A private copy served by the API to signed-in members: no image optimiser in between. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={preview.src}
            alt={t("{artifact}, as brought in from Design", { artifact: artifact.name })}
            decoding="async"
            draggable={false}
            className="max-h-full max-w-full object-contain"
          />
        </div>
      );
    case "video":
      return (
        <div className={cx(frame, "relative")}>
          {/* Seen only where the browser can't draw the clip's first frame. */}
          <FileGlyph kind="VIDEO" className="absolute size-10 text-steel" />
          <video
            src={preview.src}
            aria-label={t("{artifact}, as brought in from Design", { artifact: artifact.name })}
            controls={!compact}
            muted
            playsInline
            preload="metadata"
            className="relative max-h-full max-w-full"
          />
        </div>
      );
    case "file":
      return (
        <div className="flex items-center gap-4 rounded-xl border border-line bg-raised px-4 py-4">
          <FileGlyph kind="FILE" className="size-10 flex-none text-steel" />
          <div className="flex min-w-0 flex-col gap-0.5">
            <p dir="auto" className="truncate text-sm font-semibold text-paper text-app-start">
              {artifact.name}
            </p>
            <p className="text-xs text-steel">{t("Design file · download only")}</p>
          </div>
        </div>
      );
    case "none":
      return (
        <p
          className={cx(
            box,
            "border-dashed px-4 py-8 text-center text-sm leading-relaxed text-steel",
          )}
        >
          {artifact.status === "FAILED"
            ? t("Nothing was kept of this file.")
            : t("There is no copy to show any more.")}
        </p>
      );
  }
}

function Facts({ artifact }: { artifact: DesignArtifactDto }) {
  const pixels = pixelSize(artifact.width, artifact.height);
  const length = lengthLabel(artifact.durationSec);
  const fingerprint = shortFingerprint(artifact.digest);
  const type =
    artifact.mimeType && artifact.kind !== "FILE" ? artifact.mimeType.split("/")[1] : null;
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-1">
      <Fact label={t("In OpenDesign")} wide>
        <span dir="ltr" className="tabular-nums text-xs [overflow-wrap:anywhere]">
          {artifact.path}
        </span>
      </Fact>
      <Fact label={t("Kind")}>
        {kindLabel(artifact.kind)}
        {type ? <span className="text-steel"> · {type.toUpperCase()}</span> : null}
      </Fact>
      {artifact.bytes !== null ? <Fact label={t("Size")}>{fileSize(artifact.bytes)}</Fact> : null}
      {pixels ? (
        <Fact label={t("Pixels")}>
          <bdi dir="ltr">{pixels}</bdi>
        </Fact>
      ) : null}
      {length ? <Fact label={t("Length")}>{length}</Fact> : null}
      <Fact label={t("Brought in")}>
        {artifact.createdBy?.name ?? t("Not recorded")}
        <span className="text-steel">
          {" · "}
          <time dateTime={artifact.createdAt}>{formatDateTime(artifact.createdAt)}</time>
        </span>
      </Fact>
      <Fact label={t("Last changed in OpenDesign")}>
        {artifact.modifiedAt ? (
          <time dateTime={artifact.modifiedAt}>{formatDateTime(artifact.modifiedAt)}</time>
        ) : (
          t("Not recorded")
        )}
      </Fact>
      {artifact.appliedAt ? (
        <Fact label={t("Used")}>
          {artifact.appliedBy?.name ?? t("Not recorded")}
          <span className="text-steel">
            {" · "}
            <time dateTime={artifact.appliedAt}>{formatDateTime(artifact.appliedAt)}</time>
          </span>
        </Fact>
      ) : null}
      {fingerprint ? (
        <Fact label={t("The exact copy ENMO holds")} wide>
          <span title={artifact.digest ?? undefined} className="tabular-nums text-xs">
            {fingerprint}
          </span>
        </Fact>
      ) : null}
    </dl>
  );
}

function Fact({
  label,
  wide = false,
  children,
}: {
  label: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={cx("flex min-w-0 flex-col gap-0.5", wide && "col-span-2 md:col-span-1")}>
      <dt className="text-xs font-medium text-steel">{label}</dt>
      <dd className="text-sm text-paper/90">{children}</dd>
    </div>
  );
}

/** A small picture of a target: its still, or its first frame for a clip with no still. */
function Thumb({ asset }: { asset: AssetDto }) {
  const still = stillUrlOf(asset);
  const clip = still ? null : playableVideoUrl(asset);
  return (
    <span className="flex h-16 w-12 flex-none items-center justify-center overflow-hidden rounded-md border border-line bg-void/60">
      {still ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={still}
          alt=""
          loading="lazy"
          decoding="async"
          className="max-h-full max-w-full object-contain"
        />
      ) : clip ? (
        <video src={clip} muted playsInline preload="metadata" className="max-h-full max-w-full" />
      ) : null}
    </span>
  );
}

/** Each of the client's posts' status, by post id; undefined until the posts have loaded. */
function usePostStatuses(clientId: string) {
  const posts = usePosts({ clientId });
  return {
    query: posts,
    statusOf: (postId: string | undefined): PostStatus | null =>
      (postId ? posts.data?.find((post) => post.id === postId)?.status : undefined) ?? null,
  };
}

/** The client's current versions of the same kind that the draft could become the next of. */
function TargetPicker({
  artifact,
  clientName,
  onPick,
  onBack,
}: {
  artifact: DesignArtifactDto;
  clientName: string;
  onPick: (target: AssetDto) => void;
  onBack: () => void;
}) {
  const kind = artifact.kind === "VIDEO" ? "VIDEO" : "IMAGE";
  const shots = useAssetList({ clientId: artifact.clientId, kind, role: "SHOT" });
  const loose = useAssetList({ clientId: artifact.clientId, kind, role: "STANDALONE" });
  const posts = usePostStatuses(artifact.clientId);
  const groups = [
    { id: "shots", title: t("Shots of posts"), query: shots },
    {
      id: "loose",
      title: kind === "VIDEO" ? t("Videos on no post") : t("Pictures on no post"),
      query: loose,
    },
  ].map((group) => ({
    ...group,
    items: targetsOf(group.query.data?.pages.flatMap((page) => page.items) ?? [], kind),
  }));
  const loading = groups.some((group) => group.query.isPending) || posts.query.isPending;
  const failed = groups.find((group) => group.query.isError);
  const empty = !loading && groups.every((group) => group.items.length === 0);

  return (
    <section aria-labelledby="design-target-title" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 id="design-target-title" className="text-sm font-semibold text-paper">
          {t("Use as the next version of…")}
        </h3>
        <p className="text-sm leading-relaxed text-steel">
          {kind === "VIDEO"
            ? rich(
                "{clientName}'s videos as they are now. The one you choose keeps its earlier versions; this becomes the newest.",
                { clientName },
              )
            : rich(
                "{clientName}'s pictures as they are now. The one you choose keeps its earlier versions; this becomes the newest.",
                { clientName },
              )}
        </p>
      </div>
      {loading ? (
        <LoadingRegion label={t("Loading what it can replace")}>
          <div className="flex flex-col gap-2">
            {Array.from({ length: 3 }, (_, index) => (
              <Skeleton key={index} className="h-20 w-full rounded-xl" />
            ))}
          </div>
        </LoadingRegion>
      ) : failed ? (
        <div className="flex flex-col items-start gap-3">
          <FormAlert>{errorMessage(failed.query.error)}</FormAlert>
          <Button size="sm" onClick={() => void failed.query.refetch()}>
            {t("Try again")}
          </Button>
        </div>
      ) : empty ? (
        <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-steel">
          {kind === "VIDEO"
            ? rich(
                "{clientName} has no finished video to replace yet. Use it as a new video instead.",
                { clientName },
              )
            : rich(
                "{clientName} has no finished picture to replace yet. Use it as a new picture instead.",
                { clientName },
              )}
        </p>
      ) : (
        groups.map((group) =>
          group.items.length === 0 ? null : (
            <div key={group.id} className="flex flex-col gap-2">
              <h4 className="text-xs font-medium text-steel">{group.title}</h4>
              <ul aria-label={group.title} className="flex flex-col gap-2">
                {group.items.map((asset) => {
                  const blocked = targetBlock(artifact, asset, posts.statusOf(asset.post?.id));
                  return (
                    <li key={asset.id}>
                      <button
                        type="button"
                        onClick={() => onPick(asset)}
                        disabled={blocked !== null}
                        className="flex w-full items-center gap-3 rounded-xl border border-line px-3 py-2 text-start transition-colors duration-200 ease-enmo enabled:hover:border-line-strong enabled:hover:bg-raised disabled:cursor-not-allowed"
                      >
                        <span className={cx(blocked && "opacity-50")}>
                          <Thumb asset={asset} />
                        </span>
                        <span className="flex min-w-0 flex-col gap-0.5">
                          <span
                            className={cx(
                              "truncate text-sm font-medium",
                              blocked ? "text-steel" : "text-paper",
                            )}
                          >
                            {targetLabel(asset)}
                          </span>
                          <span className="truncate text-xs text-steel">{targetNote(asset)}</span>
                          {blocked ? (
                            <span className="text-xs leading-snug text-paper/90">{blocked}</span>
                          ) : null}
                        </span>
                        {asset.provider === "mock" ? (
                          <Badge tone="muted" className="ms-auto">
                            {t("Stand-in")}
                          </Badge>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {group.query.hasNextPage ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className="self-start"
                  loading={group.query.isFetchingNextPage}
                  onClick={() => void group.query.fetchNextPage()}
                >
                  {t("Show more")}
                </Button>
              ) : null}
            </div>
          ),
        )
      )}
      <div className="flex justify-start border-t border-line pt-4">
        <Button variant="ghost" onClick={onBack}>
          {t("Back")}
        </Button>
      </div>
    </section>
  );
}

/** What using the draft on `target` will do, read from the lineage it joins, before it is done. */
function ConfirmVersion({
  target,
  pending,
  error,
  onBack,
  onConfirm,
}: {
  target: AssetDto;
  pending: boolean;
  error: unknown;
  onBack: () => void;
  onConfirm: () => void;
}) {
  const detail = useAsset(target.id);
  // Read live: the post may have moved on (into or out of approval) since it was chosen.
  const posts = usePostStatuses(target.client.id);
  return (
    <Confirm
      title={t("Use as the next version of {targetLabel}", { targetLabel: targetLabel(target) })}
      lead={
        <div className="flex items-center gap-3 rounded-xl border border-line px-3 py-2">
          <Thumb asset={target} />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate text-sm font-medium text-paper">{targetLabel(target)}</span>
            <span className="truncate text-xs text-steel">{targetNote(target)}</span>
          </span>
        </div>
      }
      sentence={applyPreview(target, nextVersionOf(detail.data), posts.statusOf(target.post?.id))}
      confirmLabel={t("Use it")}
      pending={pending}
      error={error}
      onBack={onBack}
      onConfirm={onConfirm}
    />
  );
}

function Confirm({
  title,
  lead,
  sentence,
  confirmLabel,
  backLabel = t("Back"),
  tone = "primary",
  pending,
  error,
  onBack,
  onConfirm,
}: {
  title: string;
  lead?: ReactNode;
  sentence: string;
  confirmLabel: string;
  backLabel?: string;
  tone?: "primary" | "danger";
  pending: boolean;
  error: unknown;
  onBack: () => void;
  onConfirm: () => void;
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-4">
      <h3 className="text-sm font-semibold text-paper">{title}</h3>
      {lead}
      <p role="note" className="text-sm leading-relaxed text-paper">
        {sentence}
      </p>
      {error ? <FormAlert>{errorMessage(error)}</FormAlert> : null}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4">
        <Button variant="ghost" onClick={onBack} disabled={pending}>
          {backLabel}
        </Button>
        <Button variant={tone} onClick={onConfirm} loading={pending}>
          {confirmLabel}
        </Button>
      </div>
    </section>
  );
}
