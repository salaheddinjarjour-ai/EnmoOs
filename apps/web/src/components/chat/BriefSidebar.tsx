"use client";

import type { CampaignDto } from "@enmo/shared";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cx } from "@/components/ui/cx";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { RelativeTime } from "@/components/ui/time";
import { useCampaigns } from "@/hooks/useCampaigns";
import { useClients } from "@/hooks/useClients";
import { useCan } from "@/lib/auth";
import { clientIdFromParams, withClient } from "@/lib/client-param";
import { usePageClient } from "@/lib/current-client";
import { briefProjects, openCampaignId, UNASSIGNED } from "./brief-model";
import { CAMPAIGN_STATUS_LABEL } from "./CampaignStatusBadge";

/*
 * The Brief's left column (UI revision R9), like a desktop chat app's projects: "All briefs", then
 * every client with the number of its briefs. The client you are on (picked, or the one whose
 * thread is open) unfolds into its briefs, newest first. "+ New client" sits at the bottom.
 */

/** Briefs listed under an open client before "all N briefs" takes over. */
const THREADS_SHOWN = 8;

const STATUS_DOT: Readonly<Record<CampaignDto["status"], string>> = {
  BRIEFING: "bg-amber-400",
  PLANNING: "bg-amber-400",
  PRODUCING: "bg-enmo",
  ACTIVE: "bg-enmo",
  COMPLETED: "bg-paper/40",
  ARCHIVED: "bg-steel/30",
};

export function BriefSidebar({ onNewClient }: { onNewClient: () => void }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const campaigns = useCampaigns();
  const clients = useClients();
  const canAddClient = useCan("clients.write");

  const threadId = openCampaignId(pathname);
  const thread = threadId
    ? campaigns.data?.find((campaign) => campaign.id === threadId)
    : undefined;
  const addressed = clientIdFromParams(params);
  const openProject = thread ? (thread.client?.id ?? UNASSIGNED) : addressed;
  const onAll = pathname === "/brief" && !addressed;
  // A thread's address names no client: tell the navigation which one it is on, once known.
  usePageClient(thread?.client?.id ?? null);
  const projects = briefProjects(clients.data ?? [], campaigns.data ?? []);

  return (
    <aside aria-label="Briefs" className="hidden lg:block">
      <div className="sticky top-24 flex max-h-[calc(100dvh-8rem)] flex-col gap-4 overflow-y-auto pr-1 pb-4">
        <Link
          href="/brief"
          aria-current={onAll ? "page" : undefined}
          className={cx(
            "flex items-center justify-between rounded-lg px-2.5 py-2 text-[13px] transition-colors duration-200",
            onAll
              ? "bg-paper/[0.07] text-paper"
              : "text-steel hover:bg-paper/[0.04] hover:text-paper",
          )}
        >
          All briefs
          {campaigns.data ? (
            <span className="text-xs tabular-nums text-steel">{campaigns.data.length}</span>
          ) : null}
        </Link>

        <div className="flex flex-col gap-1">
          <p className="px-2.5 text-xs font-medium text-steel">Clients</p>
          {campaigns.isPending || clients.isPending ? (
            <LoadingRegion label="Loading briefs">
              <div className="flex flex-col gap-1.5">
                {Array.from({ length: 4 }, (_, index) => (
                  <Skeleton key={index} className="h-8 w-full rounded-lg" />
                ))}
              </div>
            </LoadingRegion>
          ) : (
            <ul className="flex flex-col gap-0.5">
              {projects.map((project) => {
                const open = project.id === openProject;
                const href =
                  project.id === UNASSIGNED ? "/brief" : withClient("/brief", project.id);
                const shown = project.campaigns.slice(0, THREADS_SHOWN);
                return (
                  <li key={project.id}>
                    <Link
                      href={href}
                      aria-current={open && !thread ? "page" : undefined}
                      className={cx(
                        "flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[13px] transition-colors duration-200",
                        open
                          ? "bg-paper/[0.07] text-paper"
                          : "text-steel hover:bg-paper/[0.04] hover:text-paper",
                      )}
                    >
                      <span className="truncate">{project.name}</span>
                      <span className="text-xs tabular-nums text-steel">
                        {project.campaigns.length}
                      </span>
                    </Link>
                    {open && shown.length > 0 ? (
                      <ul className="mt-0.5 mb-1.5 ml-3 flex flex-col gap-0.5 border-l border-line pl-2">
                        {shown.map((campaign) => {
                          const current = campaign.id === threadId;
                          return (
                            <li key={campaign.id}>
                              <Link
                                href={`/brief/${encodeURIComponent(campaign.id)}`}
                                aria-current={current ? "page" : undefined}
                                className={cx(
                                  "flex flex-col gap-0.5 rounded-md px-2 py-1.5 transition-colors duration-200",
                                  current
                                    ? "bg-paper/[0.07] text-paper"
                                    : "text-steel hover:bg-paper/[0.04] hover:text-paper",
                                )}
                              >
                                <span className="flex items-center gap-2 text-[13px]">
                                  <span
                                    aria-hidden
                                    className={cx(
                                      "size-1.5 flex-none rounded-full",
                                      STATUS_DOT[campaign.status],
                                    )}
                                  />
                                  <span className="truncate">{campaign.name}</span>
                                </span>
                                <span className="pl-3.5 text-[11px] text-steel">
                                  {CAMPAIGN_STATUS_LABEL[campaign.status]} ·{" "}
                                  <RelativeTime iso={campaign.createdAt} />
                                </span>
                              </Link>
                            </li>
                          );
                        })}
                        {project.campaigns.length > shown.length ? (
                          <li>
                            <Link
                              href={href}
                              className="block px-2 py-1 text-xs text-steel hover:text-paper"
                            >
                              All {project.campaigns.length} briefs
                            </Link>
                          </li>
                        ) : null}
                      </ul>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {canAddClient ? (
          <button
            type="button"
            onClick={onNewClient}
            className="flex items-center gap-2 rounded-lg border border-dashed border-line px-2.5 py-2 text-[13px] text-steel transition-colors duration-200 hover:border-paper/25 hover:text-paper"
          >
            <span aria-hidden className="text-enmo">
              +
            </span>
            New client
          </button>
        ) : null}
      </div>
    </aside>
  );
}
