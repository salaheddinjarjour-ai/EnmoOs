"use client";

import type { ClientDto } from "@enmo/shared";
import Link from "next/link";
import type { ReactNode } from "react";
import { CampaignStatusBadge } from "@/components/chat/CampaignStatusBadge";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { RelativeTime } from "@/components/ui/time";
import { formatBytes } from "@/components/uploads/upload-model";
import { useCampaigns } from "@/hooks/useCampaigns";
import { useOnboarding } from "@/hooks/useClientOnboarding";
import { useUploads } from "@/hooks/useUploads";
import { withClient } from "@/lib/client-param";
import { overviewProfile, sourceLibrary, type ProfileFact } from "./client-overview-model";
import { PlatformBadges } from "./platforms";

/*
 * The client's project at a glance (full experience plan, milestone 2): what the profile says
 * now, the work going on, and the files and website it was read from. Everything here is read
 * from the client as it stands; a field nobody filled in says so.
 */

const CARD = "card-shadow flex flex-col gap-4 rounded-2xl border border-line bg-panel p-6";
const CARD_TITLE = "font-display text-lg font-semibold tracking-tight text-paper";
const RECENT = 5;
const SOURCES_SHOWN = 6;

export function ClientOverview({
  client,
  onShowTab,
}: {
  client: ClientDto;
  /** Opens one of the page's other tabs ("profile" for the sources, "brand-voice"…). */
  onShowTab: (tab: string) => void;
}) {
  const campaigns = useCampaigns({ clientId: client.id });
  const proposals = useOnboarding(client.id);
  const uploads = useUploads({ clientId: client.id, limit: 50 });
  const profile = overviewProfile(client, proposals.data ?? []);
  const library = sourceLibrary(client, uploads.data ?? [], proposals.data ?? []);
  const work = (campaigns.data ?? []).filter((campaign) => campaign.status !== "ARCHIVED");

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="flex min-w-0 flex-col gap-5">
        <section aria-labelledby="overview-profile" className={CARD}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="overview-profile" className={CARD_TITLE}>
              Project profile
            </h2>
            <Button variant="secondary" size="sm" onClick={() => onShowTab("brand-voice")}>
              Open the brand settings
            </Button>
          </div>
          <dl className="grid gap-5 sm:grid-cols-2">
            {profile.facts.map((fact) => (
              <Fact key={fact.label} fact={fact} />
            ))}
            <div className="flex flex-col gap-1.5">
              <dt className="text-xs font-medium text-steel">Platforms</dt>
              <dd>
                <PlatformBadges platforms={client.enabledPlatforms} />
              </dd>
            </div>
          </dl>
          <p className="border-t border-line pt-4 text-sm text-steel">{profile.provenance}</p>
        </section>

        <section aria-labelledby="overview-work" className={CARD}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="overview-work" className={CARD_TITLE}>
              Work in this project
            </h2>
            {client.inSetup || client.archivedAt ? null : (
              <ButtonLink href={withClient("/brief", client.id)} variant="secondary" size="sm">
                New conversation
              </ButtonLink>
            )}
          </div>
          {campaigns.isPending ? (
            <Skeleton className="h-16 w-full rounded-xl" />
          ) : work.length === 0 ? (
            <p className="text-sm text-steel">
              Nothing yet. What is asked for in Brief for {client.name} shows up here.
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {work.slice(0, RECENT).map((campaign) => (
                <li key={campaign.id}>
                  <Link
                    href={`/brief/${encodeURIComponent(campaign.id)}`}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 transition-colors hover:text-enmo"
                  >
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span dir="auto" className="truncate text-sm font-medium text-paper">
                        {campaign.name}
                      </span>
                      <span className="text-xs text-steel">
                        Updated <RelativeTime iso={campaign.updatedAt} />
                      </span>
                    </span>
                    <CampaignStatusBadge status={campaign.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {work.length > RECENT ? (
            <Link
              href={withClient("/brief", client.id)}
              className="text-sm font-medium text-steel underline underline-offset-4 hover:text-paper"
            >
              All {work.length} conversations
            </Link>
          ) : null}
        </section>
      </div>

      <section aria-labelledby="overview-sources" className={`${CARD} self-start`}>
        <h2 id="overview-sources" className={CARD_TITLE}>
          Source library
        </h2>
        {uploads.isPending ? (
          <Skeleton className="h-16 w-full rounded-xl" />
        ) : library.length === 0 ? (
          <p className="text-sm text-steel">
            No files or website yet. Add them and the profile is proposed from what they say.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {library.slice(0, SOURCES_SHOWN).map((source) => (
              <li key={source.id} className="flex items-center justify-between gap-3 py-2.5">
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span dir="auto" className="truncate text-sm font-medium text-paper">
                    {source.label}
                  </span>
                  <span className="text-xs text-steel">
                    {source.kind === "website" ? "Website" : formatBytes(source.bytes ?? 0)}
                  </span>
                </span>
                <Badge tone={source.tone}>{source.state}</Badge>
              </li>
            ))}
          </ul>
        )}
        {library.length > SOURCES_SHOWN ? (
          <p className="text-xs text-steel">and {library.length - SOURCES_SHOWN} more</p>
        ) : null}
        <p className="rounded-xl border border-line bg-raised px-4 py-3 text-sm leading-relaxed text-steel">
          New files propose an update to the profile for someone to review. They never change what
          was accepted on their own.
        </p>
        <div>
          <Button variant="secondary" size="sm" onClick={() => onShowTab("profile")}>
            Manage sources
          </Button>
        </div>
      </section>
    </div>
  );
}

function Fact({ fact }: { fact: ProfileFact }): ReactNode {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <dt className="text-xs font-medium text-steel">{fact.label}</dt>
      <dd
        dir="auto"
        className={
          fact.value
            ? "line-clamp-4 text-sm leading-relaxed whitespace-pre-line text-paper"
            : "text-sm text-steel"
        }
      >
        {fact.value ?? "Not set yet"}
      </dd>
    </div>
  );
}
