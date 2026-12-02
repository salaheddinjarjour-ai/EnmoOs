"use client";

import { rich, t } from "@/i18n";
import { formatMinor } from "@enmo/shared";
import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { UserText } from "@/components/ui/UserText";
import { RelativeTime } from "@/components/ui/time";
import { useMediaPlans } from "@/hooks/useMediaPlans";

/*
 * Media plans waiting for a manager's decision (Phase 2, unit H), for the Approvals' Plans tab.
 * Each opens its campaign thread, where the plan is read and approved or sent back. Nothing is
 * shown when none is waiting.
 */

export function MediaPlansWaiting({ clientId }: { clientId: string | null }) {
  const plans = useMediaPlans({ status: "PROPOSED", ...(clientId ? { clientId } : {}) });
  const items = plans.data ?? [];
  if (items.length === 0) return null;
  return (
    <section
      aria-label={t("Media plans waiting for approval")}
      className="flex flex-col gap-3 rounded-xl border border-paper/25 bg-panel/60 p-5"
    >
      <div className="flex flex-col gap-1">
        <h2 className="font-display text-base font-medium text-paper">
          {t("Media plans waiting for approval")}
        </h2>
        <p className="text-sm text-steel">
          {t(
            "Open the campaign to read a plan and approve it or ask for changes. Someone other than the person who asked for it approves it.",
          )}
        </p>
      </div>
      <ul className="flex flex-col gap-2">
        {items.map((plan) => (
          <li key={plan.id} className="flex flex-wrap items-center justify-between gap-3">
            <Link
              dir="auto"
              href={`/brief/${encodeURIComponent(plan.campaign.id)}`}
              className="min-w-0 truncate text-[15px] text-paper underline decoration-steel/40 underline-offset-4 hover:decoration-paper text-app-start"
            >
              {plan.campaign.name}
            </Link>
            <span className="flex items-center gap-3 text-xs text-steel">
              {/* One span, so the names' <bdi>s don't each become a flex item. */}
              <span>
                {rich("{client} · version {version} · {minor}{detail} ·", {
                  client: <UserText>{plan.client.name}</UserText>,
                  version: plan.version,
                  minor: formatMinor(plan.totalBudgetMinor, plan.currency),
                  detail: plan.requestedBy ? (
                    <>
                      {" "}
                      {rich("· asked for by {requestedBy}", {
                        requestedBy: <UserText>{plan.requestedBy.name}</UserText>,
                      })}
                    </>
                  ) : null,
                })}
              </span>
              <RelativeTime iso={plan.createdAt} />
              <Badge tone="warning">{t("Waiting for approval")}</Badge>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
