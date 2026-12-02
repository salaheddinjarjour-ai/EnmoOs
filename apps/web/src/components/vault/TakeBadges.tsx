import { t } from "@/i18n";
import type { AssetStatus } from "@enmo/shared";
import { formatSeconds } from "@/components/post/format";
import { cx } from "@/components/ui/cx";
import { isStandInReady, STAND_IN_READY } from "./media";

/*
 * The small mono marks a take wears (MASTER_PLAN §04: the machines speak mono). Only a take in
 * the render loop gets Enmo Green, as the pulsing activity dot; failures are red, rejected takes
 * muted. `onMedia` gives a mark a dark backing so it reads over an image; `md` matches the size of
 * the post StatusPill for headers.
 */

export type MarkSize = "sm" | "md";

interface MarkProps {
  onMedia?: boolean;
  size?: MarkSize;
  className?: string;
}

const SIZE: Readonly<Record<MarkSize, string>> = {
  sm: "h-5 px-2 text-xs",
  md: "h-6 px-2.5 text-xs",
};

function markClass(
  { onMedia = false, size = "sm", className }: MarkProps,
  tone: string,
  /** A two-word mark over a small picture: it may break onto a second line instead of being cut. */
  wrap = false,
): string {
  return cx(
    "inline-flex items-center gap-1 border tabular-nums",
    wrap
      ? "max-w-full rounded-xl px-1.5 py-0.5 text-[11px] leading-tight"
      : "shrink-0 rounded-full leading-none whitespace-nowrap",
    !wrap && SIZE[size],
    tone,
    onMedia && "bg-void/75 backdrop-blur-sm",
    className,
  );
}

const STATUS_LABEL: Readonly<Record<AssetStatus, string>> = {
  QUEUED: t("Queued"),
  RENDERING: t("Rendering"),
  READY: t("Ready"),
  FAILED: t("Failed##render"),
  REJECTED: t("Rejected"),
};

const STATUS_TONE: Readonly<Record<AssetStatus, string>> = {
  QUEUED: "border-line text-steel",
  RENDERING: "border-line text-paper",
  READY: "border-paper/25 text-paper/90",
  FAILED: "border-red-400/40 text-red-300",
  REJECTED: "border-line text-steel line-through decoration-steel/60",
};

export function TakeStatusPill({
  status,
  standIn = false,
  ...mark
}: MarkProps & {
  status: AssetStatus;
  /** The take is the test server's stand-in (MockProvider): "Ready" would say too much. */
  standIn?: boolean;
}) {
  const standInReady = isStandInReady(status, standIn);
  return (
    // Over a Lab tile "Stand-in ready" is wider than the picture: there it wraps.
    <span className={markClass(mark, STATUS_TONE[status], standInReady && mark.onMedia === true)}>
      {status === "RENDERING" || status === "QUEUED" ? (
        <span
          aria-hidden
          className={cx(
            "size-1.5 rounded-full",
            status === "RENDERING" ? "animate-agent-pulse bg-enmo" : "bg-steel/70",
          )}
        />
      ) : null}
      {standInReady ? <StandInReady /> : STATUS_LABEL[status]}
    </span>
  );
}

/**
 * Over a picture the test server drew, where a render (or a clip) was planned: the same words
 * EnmoLab puts on a conversation's test picture.
 */
export function TestPictureChip(mark: MarkProps) {
  return (
    <span
      title={t("Drawn by the test server, not a real render")}
      className={markClass(mark, "border-paper/30 font-semibold text-paper")}
    >
      {t("Test picture")}
    </span>
  );
}

export function VersionBadge({ version, ...mark }: MarkProps & { version: number }) {
  return (
    <span
      title={t("Version {version}", { version })}
      className={markClass(mark, "border-line text-paper")}
    >
      v{version}
    </span>
  );
}

/**
 * Which renderer made the take: the provider's name ("Higgsfield", "Mock", "Sharp"), with the full
 * label ("higgsfield · higgsfield-ai/soul/v2/standard") on hover. A version from Design was made
 * by a person in OpenDesign, not rendered: its hover says so. It never runs past its card.
 */
export function ProviderChip({ label, ...mark }: MarkProps & { label: string }) {
  const provider = label.split("·")[0]!.trim();
  return (
    <span
      title={
        provider === "OpenDesign"
          ? t("Made by a person in OpenDesign and brought into EnmoLab")
          : t("Made by {label}", { label })
      }
      className={markClass(mark, "max-w-full truncate border-line text-steel")}
    >
      {provider.charAt(0).toUpperCase() + provider.slice(1)}
    </span>
  );
}

/**
 * MockChip's short form, for a small tile: a take of the test server that isn't ready (queued,
 * rendering, failed, rejected), whose status chip can't say "Stand-in ready".
 */
export function StandInChip(mark: MarkProps) {
  return (
    <span
      title={t("A branded placeholder from MockProvider, not provider output")}
      className={markClass(mark, "border-dashed border-paper/30 text-paper/80")}
    >
      {t("Stand-in")}
    </span>
  );
}

/** A MockProvider placeholder, never mistaken for real output (like the Topbar's mode chips). */
export function MockChip(mark: MarkProps) {
  return (
    <span
      title={t("A branded placeholder from MockProvider, not provider output")}
      className={markClass(mark, "border-dashed border-paper/30 text-paper/80")}
    >
      {t("Placeholder")}
    </span>
  );
}

/** STAND_IN_READY as two words that may sit on two lines, never broken at the hyphen. */
function StandInReady() {
  const [first, ...rest] = STAND_IN_READY.split(" ");
  return (
    <span>
      <span className="whitespace-nowrap">{first}</span> {rest.join(" ")}
    </span>
  );
}

/** A real clip that plays, with its length when known. A poster in a clip's place never wears it. */
export function VideoBadge({ durationSec, ...mark }: MarkProps & { durationSec: number | null }) {
  return (
    <span className={markClass(mark, "border-line text-paper")}>
      <svg aria-hidden viewBox="0 0 8 8" className="size-2 fill-current">
        <path d="M1.5 1v6l5-3z" />
      </svg>
      <span className="sr-only">{t("Video")}</span>
      {durationSec === null ? null : (
        <span className="tabular-nums">{formatSeconds(durationSec)}</span>
      )}
    </span>
  );
}
