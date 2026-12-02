"use client";

import { t } from "@/i18n";
import { LiveStatus } from "@/components/dashboard/LiveStatus";
import { cx } from "@/components/ui/cx";
import { SkeletonText } from "@/components/ui/Skeleton";
import { modeChips, modeSummary, runtimeView, useRuntimeCapabilities } from "@/lib/capabilities";
import { RuntimeProblem } from "./RuntimeProblem";

/*
 * How this server runs (UI revision R5): the runtime modes the top bar used to carry as chips, in
 * plain words, so nobody mistakes test agents for Claude, a placeholder for a render or a dry run
 * for a live post, plus whether live updates are flowing.
 */

export function SystemCard() {
  const runtime = useRuntimeCapabilities();
  const view = runtimeView(runtime);
  const chips = runtime.data ? modeChips(runtime.data) : [];
  const summary = modeSummary(chips);

  return (
    <section
      aria-labelledby="system-card"
      className="card-shadow flex flex-col gap-4 rounded-2xl border border-line bg-panel p-5"
    >
      <header className="flex items-center justify-between gap-3">
        <h2
          id="system-card"
          className="font-display text-[15px] font-semibold tracking-tight text-paper"
        >
          {t("System")}
        </h2>
        <LiveStatus />
      </header>
      {view === "loading" ? (
        <SkeletonText lines={3} />
      ) : view === "failed" ? (
        <RuntimeProblem runtime={runtime} />
      ) : chips.length === 0 ? (
        <p className="text-sm leading-relaxed text-steel">
          {t(
            "Everything runs for real: Claude writes, the visual provider renders, and posts go live on the connected accounts.",
          )}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {chips.map((chip) => (
            <li
              key={`${chip.id}-${chip.label}`}
              className="flex gap-3 rounded-xl bg-raised px-3 py-2.5"
            >
              <span
                aria-hidden
                className={cx(
                  "mt-1.5 size-2 flex-none rounded-[3px]",
                  chip.kind === "simulated" && "bg-amber-400",
                  chip.kind === "limited" && "bg-steel/60",
                  chip.kind === "provider" && "bg-enmo",
                )}
              />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-[13px] font-medium text-paper">{chip.label}</span>
                <span className="text-xs leading-snug text-steel">{chip.description}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {summary === "simulated" ? (
        <p className="rounded-xl bg-amber-400/10 px-3 py-2 text-xs leading-snug text-amber-200">
          {t("Test mode: what you see here doesn't reach a real client account.")}
        </p>
      ) : null}
    </section>
  );
}
