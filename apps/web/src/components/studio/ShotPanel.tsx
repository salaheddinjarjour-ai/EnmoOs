"use client";

import { rich, t, tMessage } from "@/i18n";
import { aspectRatioFor, type AssetThumbDto, type PostDto } from "@enmo/shared";
import Link from "next/link";
import { useState } from "react";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { LineageTimeline } from "@/components/vault/LineageTimeline";
import { frameSizeOf } from "@/components/vault/media";
import { RegenerateForm } from "@/components/vault/RegenerateForm";
import { TakeFrame } from "@/components/vault/TakeFrame";
import {
  canRegenerate,
  instructionOf,
  lineageInFlight,
  lineageSteps,
  pendingTakeId,
  selectedTake,
  shotLabel,
  vaultTakeHref,
} from "@/components/vault/vault-model";
import { useAsset, useRegenerateAsset } from "@/hooks/useAssets";
import { errorMessage } from "@/lib/api";
import { useCan, useSession } from "@/lib/auth";
import { placeLabel, takeAt, type StudioMode, type StudioPlace } from "./studio-model";

/*
 * Shot: the picked place's current take, its versions (the lineage strip is the options row: any
 * version can be looked at), the Visual Director's verdict on it, and "Another take": the same
 * Regenerate the Lab's drawer makes, with an optional instruction. The new version renders beside
 * the current one and goes through review before the post shows it.
 */

export function ShotPanel({
  post,
  place,
  mode,
}: {
  post: PostDto;
  place: StudioPlace;
  mode: StudioMode;
}) {
  const take = takeAt(post.currentAssets, place);
  if (place.kind === "caption") {
    return (
      <p className="text-sm leading-relaxed text-steel">
        {t(
          "Pick a scene, a slide or the image under the canvas to see its shot and ask for another take of it.",
        )}
      </p>
    );
  }
  if (!take) {
    return (
      <p className="text-sm leading-relaxed text-steel">
        {t("The Visual Director hasn't planned this shot yet.")}
      </p>
    );
  }
  return <Shot key={take.id} post={post} take={take} place={place} mode={mode} />;
}

function Shot({
  post,
  take,
  place,
  mode,
}: {
  post: PostDto;
  take: AssetThumbDto;
  place: StudioPlace;
  mode: StudioMode;
}) {
  const detail = useAsset(take.id);
  const toast = useToast();
  const { user } = useSession();
  const mayRegenerate = useCan("assets.regenerate");
  const regenerate = useRegenerateAsset();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [note, setNote] = useState("");

  if (detail.isPending) {
    return (
      <LoadingRegion label={t("Loading the shot")}>
        <Skeleton className="mx-auto aspect-[9/16] w-40 rounded-lg" />
        <Skeleton className="mt-4 h-16 w-full rounded-lg" />
      </LoadingRegion>
    );
  }
  if (detail.isError) {
    return <p className="text-sm text-red-300">{errorMessage(detail.error)}</p>;
  }

  const data = detail.data;
  const steps = lineageSteps(data);
  const shown = selectedTake(data, selectedId);
  const ratio = aspectRatioFor(post.type);
  const blockedReason =
    !mayRegenerate || !canRegenerate(data)
      ? t("This shot can't be regenerated from here.")
      : lineageInFlight(data)
        ? t("A take of this shot is still rendering.")
        : mode.kind === "working"
          ? t("The team is working on this post; ask once it is back for review.")
          : mode.kind === "out"
            ? mode.notPosted
              ? t("This post finished a test run.")
              : t("This post has gone out.")
            : mode.kind === "attention"
              ? t("This post needs a person first.")
              : null;

  function submit() {
    setSelectedId(pendingTakeId(data.id));
    regenerate.mutate(
      {
        source: data,
        instruction: instructionOf(note),
        createdBy: { id: user.id, name: user.name },
      },
      {
        onSuccess: (created) => {
          setSelectedId(created.id);
          setNote("");
          toast.success(
            t("Another take of {shotLabel} is rendering", { shotLabel: shotLabel(data) }),
            t("It lands here; the post keeps its current take until the new one passes review."),
          );
        },
        onError: () => setSelectedId(null),
      },
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-paper">
          {placeLabel(place)} · {shotLabel(data)}
        </h3>
        <Link
          href={vaultTakeHref(data.id)}
          className="text-xs text-steel underline decoration-steel/40 underline-offset-4 transition-colors duration-200 hover:text-paper"
        >
          {t("Open in the Lab")}
        </Link>
      </div>
      <div className="mx-auto w-40">
        <TakeFrame
          take={shown}
          size={frameSizeOf(shown, ratio)}
          alt={t("{placeLabel}, take v{version}", {
            placeLabel: placeLabel(place),
            version: shown.version,
          })}
          labelled
        />
      </div>
      <LineageTimeline
        steps={steps}
        selectedId={shown.id}
        fallbackRatio={ratio}
        onSelect={setSelectedId}
      />
      {shown.review ? (
        <p className="text-xs leading-relaxed text-steel">
          {shown.review.verdict === "accept"
            ? shown.review.issues[0]
              ? rich("Visual Director: accepted · {score}/10 · {issues}", {
                  score: shown.review.score,
                  issues: shown.review.issues[0],
                })
              : rich("Visual Director: accepted · {score}/10", { score: shown.review.score })
            : shown.review.issues[0]
              ? rich("Visual Director: asked for another take · {score}/10 · {issues}", {
                  score: shown.review.score,
                  issues: shown.review.issues[0],
                })
              : rich("Visual Director: asked for another take · {score}/10", {
                  score: shown.review.score,
                })}
        </p>
      ) : null}
      <details className="text-xs text-steel">
        <summary className="cursor-pointer font-medium">{t("Prompt")}</summary>
        <pre dir="auto" className="mt-2 whitespace-pre-wrap text-paper/80 text-app-start">
          {tMessage(shown.prompt)}
        </pre>
      </details>
      <RegenerateForm
        note={note}
        onNoteChange={setNote}
        blockedReason={blockedReason}
        pending={regenerate.isPending}
        error={regenerate.error}
        onSubmit={submit}
      />
    </div>
  );
}
