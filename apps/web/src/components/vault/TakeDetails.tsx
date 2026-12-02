import { VariantFrameParams, type AssetDto, type AssetReview } from "@enmo/shared";
import Link from "next/link";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/Badge";
import { cx } from "@/components/ui/cx";
import { formatDateTime } from "@/components/ui/time";
import { shortFingerprint } from "@/components/lab/design-sync-model";
import { isRendering } from "./media";
import {
  designOriginOf,
  fileLine,
  formatScore,
  ORIGIN_LABEL,
  providerLabel,
  vaultTakeHref,
} from "./vault-model";

/*
 * Everything the drawer knows about one version: the prompt and negative prompt in mono (they are
 * what the provider read), the camera note, where it came from, the Visual Director's review, and
 * who made it with what. An Adapter frame instead says how it was cut: from which master, around
 * which focus point and zoom, and the words set on it. A version brought in from Design had no
 * prompt and no review: it says which OpenDesign file it is, its exact fingerprint and who brought
 * it in.
 */

export function TakeDetails({ take }: { take: AssetDto }) {
  const { shot, origin, instruction } = take.params;
  const file = fileLine(take);
  const cut = take.role === "VARIANT_FRAME" ? VariantFrameParams.safeParse(take.params) : null;
  const design = designOriginOf(take);
  const fromDesign = origin === "design";
  return (
    <div className="flex flex-col gap-7">
      {fromDesign ? null : (
        <Detail label="Prompt">
          <pre className="tabular-nums text-xs leading-relaxed whitespace-pre-wrap text-paper/90">
            {take.prompt}
          </pre>
        </Detail>
      )}
      {take.negativePrompt ? (
        <Detail label="Negative prompt">
          <pre className="tabular-nums text-xs leading-relaxed whitespace-pre-wrap text-steel">
            {take.negativePrompt}
          </pre>
        </Detail>
      ) : null}
      {shot?.cameraNote && !fromDesign ? (
        <Detail label="Camera">
          <p className="text-sm text-paper/90">{shot.cameraNote}</p>
        </Detail>
      ) : null}

      {cut ? (
        <Detail label="Cut">
          {cut.success ? (
            <CutBlock params={cut.data} />
          ) : (
            <p className="text-sm text-steel">
              The Adapter&apos;s plan for this frame is unreadable.
            </p>
          )}
        </Detail>
      ) : take.role === "STANDALONE" ? null : fromDesign ? (
        <Detail label="Review">
          <p className="text-sm leading-relaxed text-steel">
            Made in Design, so the Visual Director doesn&apos;t review it.
            {take.isCurrent && take.post ? " The post's approval covers this exact version." : null}
          </p>
        </Detail>
      ) : (
        // A conversation's picture is never reviewed by the Visual Director: nothing to report.
        <Detail label="Review">
          <ReviewBlock take={take} review={take.review} />
        </Detail>
      )}

      {origin ? (
        <Detail label="Origin">
          <p className="text-sm text-paper/90">{ORIGIN_LABEL[origin]}</p>
          {design ? (
            <dl className="mt-1 flex flex-col gap-1 text-sm">
              <div className="flex flex-wrap gap-x-2">
                <dt className="text-steel">In OpenDesign</dt>
                <dd className="tabular-nums text-xs leading-5 [overflow-wrap:anywhere] text-paper/90">
                  {design.path}
                </dd>
              </div>
              <div className="flex flex-wrap gap-x-2">
                <dt className="text-steel">Exact copy</dt>
                <dd title={design.digest} className="tabular-nums text-xs leading-5 text-paper/90">
                  {shortFingerprint(design.digest)}
                </dd>
              </div>
              <div className="flex flex-wrap gap-x-2">
                <dt className="text-steel">Brought in by</dt>
                <dd className="text-paper/90">{take.createdBy?.name ?? "Not recorded"}</dd>
              </div>
            </dl>
          ) : null}
          {instruction !== null ? (
            <blockquote
              dir="auto"
              className="mt-1 border-l-2 border-paper/20 pl-3 text-sm whitespace-pre-wrap text-paper/85"
            >
              {instruction}
            </blockquote>
          ) : null}
        </Detail>
      ) : null}

      <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
        <Fact label="Provider">{providerLabel(take)}</Fact>
        <Fact label="File">{file ?? "Not rendered yet"}</Fact>
        <Fact label={fromDesign ? "Brought in by" : "Created by"} mono={false}>
          {take.createdBy?.name ??
            (cut ? "Adapter" : take.role === "STANDALONE" ? "Not recorded" : "Visual Director")}
        </Fact>
        <Fact label="Created">
          <time dateTime={take.createdAt}>{formatDateTime(take.createdAt)}</time>
        </Fact>
        {shot ? (
          <Fact label="Shot">
            {[
              shot.shotId,
              shot.sceneIndex === null ? null : `scene ${shot.sceneIndex + 1}`,
              shot.slideIndex === null ? null : `slide ${shot.slideIndex + 1}`,
              shot.aspectRatio,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Fact>
        ) : null}
        {!fromDesign && shot?.seed !== undefined && shot.seed !== null ? (
          <Fact label="Seed">{shot.seed}</Fact>
        ) : null}
        <Fact label="Asset">{take.id}</Fact>
      </dl>
    </div>
  );
}

function CutBlock({ params }: { params: VariantFrameParams }) {
  const { crop, overlay } = params;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-paper/90">
        From{" "}
        <Link
          href={vaultTakeHref(params.sourceAssetId)}
          className="underline decoration-paper/30 underline-offset-4 transition-colors duration-200 hover:decoration-paper"
        >
          its master take
        </Link>
        <span className="text-steel">
          , centred on {Math.round(crop.focusX * 100)}% × {Math.round(crop.focusY * 100)}% at{" "}
          {crop.zoom.toFixed(2)}× zoom.
        </span>
      </p>
      {overlay ? (
        <blockquote
          dir="auto"
          className="border-l-2 border-paper/20 pl-3 text-sm whitespace-pre-wrap text-paper/85"
        >
          {overlay.text}
          <span className="mt-1 block text-xs text-steel font-medium">
            {overlay.style} · {overlay.position} · {overlay.align} · scrim {overlay.scrim}
          </span>
        </blockquote>
      ) : (
        <p className="text-sm text-steel">A clean frame: no words set on it.</p>
      )}
    </div>
  );
}

function ReviewBlock({ take, review }: { take: AssetDto; review: AssetReview | null }) {
  if (!review) {
    return (
      <p className="text-sm text-steel">
        {isRendering(take.status)
          ? "The Visual Director reviews every take once it renders."
          : take.status === "READY"
            ? "Awaiting the Visual Director's review."
            : "Not reviewed."}
      </p>
    );
  }
  const accepted = review.verdict === "accept";
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={accepted ? "positive" : "warning"}>
          {accepted ? "Accepted" : "Regenerate"}
        </Badge>
        <span className="tabular-nums text-xs text-paper ">{formatScore(review.score)}/10</span>
        <span className="tabular-nums text-xs text-steel">
          take {review.attempt} · {formatDateTime(review.reviewedAt)}
        </span>
      </div>
      {review.issues.length > 0 ? (
        <ul aria-label="Review issues" className="flex list-disc flex-col gap-1 pl-5">
          {review.issues.map((issue, index) => (
            <li key={index} className="text-sm text-paper/85">
              {issue}
            </li>
          ))}
        </ul>
      ) : null}
      {review.revisedPrompt ? (
        <div className="flex flex-col gap-1">
          <p className="text-xs text-steel font-medium">Revised prompt</p>
          <pre className="tabular-nums text-xs leading-relaxed whitespace-pre-wrap text-steel">
            {review.revisedPrompt}
          </pre>
        </div>
      ) : null}
    </div>
  );
}

export function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-xs text-steel font-medium">{label}</h3>
      {children}
    </section>
  );
}

/** Machine values (ids, sizes, timestamps) are set in mono; names aren't. */
function Fact({
  label,
  mono = true,
  children,
}: {
  label: string;
  mono?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-xs text-steel font-medium">{label}</dt>
      <dd className={cx("truncate text-paper/90", mono ? "tabular-nums text-xs" : "text-sm")}>
        {children}
      </dd>
    </div>
  );
}
