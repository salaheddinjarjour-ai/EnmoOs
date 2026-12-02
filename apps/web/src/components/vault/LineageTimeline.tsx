import { t } from "@/i18n";
import type { AspectRatio, AssetStatus } from "@enmo/shared";
import { cx } from "@/components/ui/cx";
import { frameSizeOf } from "./media";
import { TakeFrame } from "./TakeFrame";
import type { LineageStep } from "./vault-model";

/*
 * v1 → v2 → v3: every version of one shot, oldest first. Takes the Visual Director rejected (or
 * that failed to render) stay in the line, dimmed; the version posts use now is marked current;
 * the one on the stage is outlined. A regenerate in flight is the shimmering last step. A version
 * brought in from Design says so under its number.
 */

/** A version's state under its number… */
const STATUS_SHOWN: Readonly<Record<AssetStatus, string>> = {
  QUEUED: t("QUEUED"),
  RENDERING: t("RENDERING"),
  READY: t("READY"),
  FAILED: t("FAILED"),
  REJECTED: t("REJECTED"),
};

/** …and in its button's name. */
const STATUS_SAID: Readonly<Record<AssetStatus, string>> = {
  QUEUED: t("queued"),
  RENDERING: t("rendering"),
  READY: t("ready"),
  FAILED: t("failed"),
  REJECTED: t("rejected"),
};

/** "v2, current, ready, brought in from Design" */
function versionName({ take, current, pending }: LineageStep): string {
  const fromDesign = take.params.origin === "design";
  const values = { version: take.version, status: STATUS_SAID[take.status] };
  if (current)
    return fromDesign
      ? t("v{version}, current, {status}, brought in from Design", values)
      : t("v{version}, current, {status}", values);
  return fromDesign && !pending && take.status === "READY"
    ? t("v{version}, from design, {status}", values)
    : t("v{version}, {status}", values);
}

export function LineageTimeline({
  steps,
  selectedId,
  fallbackRatio,
  onSelect,
}: {
  steps: readonly LineageStep[];
  selectedId: string;
  fallbackRatio: AspectRatio;
  onSelect: (id: string) => void;
}) {
  return (
    <ol aria-label={t("Versions")} className="flex items-start gap-2 overflow-x-auto pb-1">
      {steps.map((step, index) => {
        const { take } = step;
        const selected = take.id === selectedId;
        // The word under the frame.
        const shown = step.current
          ? t("Current##version")
          : step.pending || take.status !== "READY"
            ? STATUS_SHOWN[take.status]
            : take.params.origin === "design"
              ? t("From Design")
              : "";
        return (
          <li key={take.id} className="flex shrink-0 items-start gap-2">
            {index > 0 ? (
              <span aria-hidden className="mt-9 flip-rtl tabular-nums text-xs text-steel">
                →
              </span>
            ) : null}
            <button
              type="button"
              onClick={() => onSelect(take.id)}
              aria-pressed={selected}
              aria-label={versionName(step)}
              className={cx(
                "flex flex-col items-center gap-1.5 rounded-lg border p-1.5 transition duration-200 ease-enmo",
                selected ? "border-paper/50 bg-paper/[0.05]" : "border-line hover:border-paper/25",
              )}
            >
              <TakeFrame
                take={take}
                size={frameSizeOf(take, fallbackRatio)}
                alt=""
                dimmed={step.dimmed}
                className="h-20 w-14"
                frameClassName="rounded-sm"
              />
              <span
                className={cx(
                  "tabular-nums text-xs leading-none",
                  step.dimmed ? "text-steel" : "text-paper",
                )}
              >
                v{take.version}
              </span>{" "}
              <span
                aria-hidden
                className={cx(
                  "h-4 text-xs leading-4 font-medium",
                  step.current ? "rounded-sm bg-paper/90 px-1 text-void" : "text-steel",
                )}
              >
                {shown}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
