"use client";

import { rich, t, tPlural } from "@/i18n";
import type { CampaignDto, ClientListItem } from "@enmo/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PageHeader } from "@/components/shell/PageHeader";
import { Button, ButtonLink } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormAlert } from "@/components/ui/Field";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { UserText } from "@/components/ui/UserText";
import { RelativeTime } from "@/components/ui/time";
import { useApprovals } from "@/hooks/useApprovals";
import { useCampaigns } from "@/hooks/useCampaigns";
import { useClients } from "@/hooks/useClients";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import { takeBriefHandoff } from "@/lib/brief-handoff";
import { withClient } from "@/lib/client-param";
import { useShownClient } from "@/lib/current-client";
import { NEW_CLIENT_PATH, setupPath } from "@/lib/welcome";
import { groupByClient } from "./brief-model";
import { CampaignStatusBadge } from "./CampaignStatusBadge";
import {
  campaignHref,
  chosenClientId,
  intentFromStart,
  newConversationHref,
  START_TEXT,
} from "./conversation-model";
import { NewConversation } from "./NewConversation";
import { PLAN_STATUS_WORD } from "./plan-model";

/*
 * The Brief's first page, "New conversation", for the client chosen in the client bar (`?client=`,
 * or the only client there is): three ways to start and the composer. With several clients and
 * none chosen there is nothing to send to, so the page asks which client it is for and lists every
 * client's campaigns below. The client's own conversations are in the rail beside the page (a
 * disclosure above it on phones), not repeated here. A `?text=` in the address (What we learned's
 * "Use in a new Brief") starts the composer with that text: read once, taken out of the address
 * at once, and never sent until the person sends it.
 */

export function BriefScreen({
  clientId,
  start,
  text,
}: {
  clientId?: string;
  start?: string;
  /** The composer's starting text from the address, read once. */
  text?: string;
}) {
  const clients = useClients();
  const canBrief = useCan("campaigns.create");
  const canAddClient = useCan("clients.create");
  const waiting = useApprovals().data?.filter((request) => request.canDecide).length ?? 0;

  // Text another screen handed over (Brainstorm, a transcript): taken once, on arrival. It is a
  // brief, so it starts a campaign unless the person chooses otherwise.
  const [handoff] = useState(takeBriefHandoff);
  const [addressText] = useState(() => (text?.trim() ? text : null));
  const router = useRouter();
  // The text has been read: the address no longer carries it, so a reload or a shared link never
  // fills the composer again.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("text")) return;
    url.searchParams.delete("text");
    router.replace(`${url.pathname}${url.search}`, { scroll: false });
  }, [router]);
  const starting = handoff?.text ?? addressText;
  // What the address asked to start with (Home's "Start a campaign"), kept while a client is
  // being chosen.
  const [arrival] = useState(() => {
    const intent = intentFromStart(start);
    const text = intent ? START_TEXT[intent] : undefined;
    return { intent, insert: text ? { key: "1", text } : null };
  });

  const roster = clients.data ?? [];
  const chosen = chosenClientId(clientId ?? handoff?.clientId, clients.data);
  const client = roster.find((item) => item.id === chosen) ?? null;
  // With one client the Brief works on it without being told; the client bar says so.
  useShownClient(clientId === undefined ? (client?.id ?? null) : null);

  return (
    <>
      <PageHeader
        title={t("New conversation")}
        description={
          client ? (
            <>
              {rich(
                "Say what you want for {client} in your own words. Nothing goes out until you approve it.",
                { client: <UserText>{client.name}</UserText> },
              )}
            </>
          ) : (
            t("Say what you want in your own words. Nothing goes out until you approve it.")
          )
        }
      />
      {clients.isPending ? (
        <LoadingRegion label={t("Loading the Brief")}>
          <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-16 w-full rounded-xl" />
          </div>
          <Skeleton className="h-32 w-full rounded-2xl" />
        </LoadingRegion>
      ) : clients.isError ? (
        <div className="flex flex-col items-start gap-4">
          <FormAlert>{errorMessage(clients.error)}</FormAlert>
          <Button onClick={() => void clients.refetch()}>{t("Try again")}</Button>
        </div>
      ) : (
        <div className="flex flex-col gap-8">
          {waiting > 0 ? (
            <Link
              href={withClient("/approvals", client?.id)}
              className="flex items-center justify-between gap-4 rounded-xl border border-line-strong bg-raised px-4 py-3 text-sm font-medium text-paper hover:bg-panel"
            >
              <span>
                {tPlural(waiting, {
                  one: "1 post is waiting for you to approve",
                  other: "{count} posts are waiting for you to approve",
                })}
              </span>
              <span aria-hidden className="flip-rtl">
                →
              </span>
            </Link>
          ) : null}
          {client ? (
            <section aria-labelledby="start-conversation" className="flex flex-col gap-3">
              <h2 id="start-conversation" className="sr-only">
                {rich("Start a conversation for {client}", {
                  client: <UserText>{client.name}</UserText>,
                })}
              </h2>
              {client.inSetup ? (
                <div
                  role="status"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line-strong bg-raised px-4 py-3"
                >
                  <p className="text-sm text-paper">
                    {rich(
                      "{client} is still being set up. Open its project first, then start a conversation.",
                      { client: <UserText>{client.name}</UserText> },
                    )}
                  </p>
                  <ButtonLink href={setupPath(client.id)} variant="primary" size="sm">
                    {t("Continue setup")}
                  </ButtonLink>
                </div>
              ) : canBrief ? (
                <NewConversation
                  client={client}
                  initialIntent={starting ? "campaign" : arrival.intent}
                  initialText={starting ?? undefined}
                  insert={starting ? null : arrival.insert}
                  autoFocus={starting !== null || arrival.insert !== null}
                />
              ) : (
                <p className="rounded-xl border border-line px-4 py-3 text-sm text-steel">
                  {t("Your account can look at work here, but can't start something new.")}
                </p>
              )}
              <BriefHints />
            </section>
          ) : roster.length === 0 ? (
            <EmptyState
              title={t("No clients yet.")}
              description={t(
                "Every conversation belongs to a client. Create a client project first, then come back and say what you want.",
              )}
              action={
                canAddClient ? (
                  <ButtonLink href={NEW_CLIENT_PATH} variant="primary" size="lg">
                    {t("Create a client project")}
                  </ButtonLink>
                ) : null
              }
            />
          ) : (
            <>
              <ChooseClient clients={roster} start={start} canAddClient={canAddClient} />
              <AllCampaigns />
            </>
          )}
        </div>
      )}
    </>
  );
}

/** With several clients and none chosen: who is this conversation for? */
function ChooseClient({
  clients,
  start,
  canAddClient,
}: {
  clients: readonly ClientListItem[];
  start: string | undefined;
  canAddClient: boolean;
}) {
  const sorted = [...clients].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <section
      aria-labelledby="choose-client"
      className="flex flex-col gap-4 rounded-2xl border border-line bg-panel p-5"
    >
      <div className="flex flex-col gap-1">
        <h2
          id="choose-client"
          className="font-display text-lg font-semibold tracking-tight text-paper"
        >
          {t("Choose a client")}
        </h2>
        <p className="text-sm leading-relaxed text-steel">
          {t(
            "Every conversation belongs to one client. Choose who this one is for, here or in the bar at the top.",
          )}
        </p>
      </div>
      <ul className="flex flex-wrap gap-2">
        {sorted.map((client) => (
          <li key={client.id} className="max-w-full min-w-0">
            <ButtonLink href={newConversationHref(client.id, start)} className="max-w-full">
              <span dir="auto" className="truncate text-app-start">
                {client.name}
              </span>
              {client.inSetup ? (
                <span className="text-xs font-normal text-steel">{t("In setup")}</span>
              ) : null}
            </ButtonLink>
          </li>
        ))}
      </ul>
      {canAddClient ? (
        <Link
          href={NEW_CLIENT_PATH}
          className="w-fit text-sm text-steel underline underline-offset-4 transition-colors duration-200 hover:text-paper"
        >
          {t("Create a new client project")}
        </Link>
      ) : null}
    </section>
  );
}

/** What the Brief doesn't do, said up front (R12, R14). */
function BriefHints() {
  return (
    <ul className="flex flex-col gap-1 px-1 text-xs leading-relaxed text-steel">
      <li>
        {rich(
          "We make images, social posts, videos, ads and <link>logo ideas</link>. Websites aren't built here: contact the ENMO team for those.",
          {
            link: (text) => (
              <Link href="/logo" className="text-paper underline underline-offset-4">
                {text}
              </Link>
            ),
          },
        )}
      </li>
      <li>
        {rich("Have your own video to cut into short posts? Add it in <link>EnmoLab</link>.", {
          link: (text) => (
            <Link href="/lab" className="text-paper underline underline-offset-4">
              {text}
            </Link>
          ),
        })}
      </li>
    </ul>
  );
}

/** Every client's campaigns, grouped by client, while no client is chosen. */
function AllCampaigns() {
  const campaigns = useCampaigns();
  if (campaigns.isPending) {
    return (
      <LoadingRegion label={t("Loading campaigns")}>
        <div className="flex flex-col gap-3">
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
        </div>
      </LoadingRegion>
    );
  }
  if (campaigns.isError) {
    return (
      <div className="flex flex-col items-start gap-4">
        <FormAlert>{errorMessage(campaigns.error)}</FormAlert>
        <Button onClick={() => void campaigns.refetch()}>{t("Try again")}</Button>
      </div>
    );
  }
  if (campaigns.data.length === 0) {
    return (
      <section
        aria-labelledby="no-campaigns"
        className="rounded-2xl border border-line px-6 py-10 text-center"
      >
        <h2
          id="no-campaigns"
          className="font-display text-lg font-medium tracking-tight text-paper"
        >
          {t("Nothing here yet.")}
        </h2>
        <p className="mt-2 text-sm text-steel">
          {t("Choose a client above and say what you want. Campaigns show up here.")}
        </p>
      </section>
    );
  }
  return (
    <div className="flex flex-col gap-8">
      <p className="text-xs font-medium text-steel">{t("Campaigns, by client")}</p>
      {groupByClient(campaigns.data).map((group) => (
        <section
          key={group.id}
          aria-labelledby={`client-${group.id}`}
          className="flex flex-col gap-3"
        >
          <h2
            id={`client-${group.id}`}
            className="flex items-baseline gap-3 font-display text-lg font-medium tracking-tight text-paper"
          >
            <span dir="auto">{group.name}</span>
            <span className="text-xs tabular-nums text-steel">{group.campaigns.length}</span>
          </h2>
          <ul className="flex flex-col gap-2">
            {group.campaigns.map((campaign) => (
              <li key={campaign.id}>
                <CampaignRow campaign={campaign} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function CampaignRow({ campaign }: { campaign: CampaignDto }) {
  const plan = campaign.latestGraph;
  return (
    <Link
      href={campaignHref(campaign.id)}
      className="group flex items-center justify-between gap-3 rounded-xl border border-line bg-panel/60 px-4 py-3.5 sm:gap-4 sm:px-5 sm:py-4 transition duration-200 ease-enmo hover:-translate-y-px hover:border-paper/20 hover:bg-panel"
    >
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span dir="auto" className="truncate text-[15px] text-paper text-app-start">
          {campaign.name}
        </span>
        <span className="text-xs font-medium text-steel">
          {campaign.brief
            ? plan
              ? rich("{count} posts · plan v{version} {status} · {time}", {
                  count: campaign.brief.postCount,
                  version: plan.version,
                  status: PLAN_STATUS_WORD[plan.status],
                  time: <RelativeTime iso={campaign.createdAt} />,
                })
              : rich("{count} posts · {time}", {
                  count: campaign.brief.postCount,
                  time: <RelativeTime iso={campaign.createdAt} />,
                })
            : plan
              ? rich("Briefing · plan v{version} {status} · {time}", {
                  version: plan.version,
                  status: PLAN_STATUS_WORD[plan.status],
                  time: <RelativeTime iso={campaign.createdAt} />,
                })
              : rich("Briefing · {time}", { time: <RelativeTime iso={campaign.createdAt} /> })}
        </span>
      </span>
      <CampaignStatusBadge status={campaign.status} />
    </Link>
  );
}
