"use client";

import type { CampaignDto, ClientListItem } from "@enmo/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PageHeader } from "@/components/shell/PageHeader";
import { Button, ButtonLink } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { Select, type SelectOption } from "@/components/ui/Select";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { RelativeTime } from "@/components/ui/time";
import { useApprovals } from "@/hooks/useApprovals";
import { useCampaigns } from "@/hooks/useCampaigns";
import { useClients } from "@/hooks/useClients";
import { errorMessage } from "@/lib/api";
import { takeBriefHandoff } from "@/lib/brief-handoff";
import { useCan } from "@/lib/auth";
import { withClient } from "@/lib/client-param";
import { useShownClient } from "@/lib/current-client";
import { setupPath } from "@/lib/welcome";
import { useBriefWorkspace, type BriefDraft } from "./BriefLayout";
import { groupByClient } from "./brief-model";
import { CampaignStatusBadge } from "./CampaignStatusBadge";
import { NewBriefForm } from "./NewBriefForm";

/*
 * The Brief (MASTER_PLAN §03, UI revision R8–R14): pick the client (or add one), brief the Manager
 * in plain words, then that client's briefs, newest first, or every brief grouped by client. The
 * picked client lives in the address (`?client=`), so the sidebar, the composer and the list
 * agree, and a link can open the Brief on one client.
 */

const ANY_CLIENT = "";

/** Ways to start for someone who doesn't know what to type. */
const STARTERS: readonly { label: string; text?: string; href?: string }[] = [
  { label: "A social post", text: "Make one Instagram post about " },
  { label: "A carousel", text: "Make one Instagram carousel about " },
  { label: "A short video", text: "Make one 15-second video about " },
  { label: "A logo idea", href: "/logo" },
];

/** What Home's "Start a campaign" opens the composer with (`/brief?start=campaign`). */
const START_TEXT: Readonly<Record<string, string>> = {
  campaign: "Plan a campaign about ",
};

export function BriefScreen({ clientId, start }: { clientId?: string; start?: string }) {
  const router = useRouter();
  const campaigns = useCampaigns();
  const clients = useClients();
  const canBrief = useCan("campaigns.create");
  const canAddClient = useCan("clients.write");
  const workspace = useBriefWorkspace();
  const waiting = useApprovals().data?.filter((request) => request.canDecide).length ?? 0;

  const loading = campaigns.isPending || clients.isPending;
  const error = campaigns.error ?? clients.error;
  // The picked client answers at once; the address follows in the background, and a change of
  // address from elsewhere (the sidebar) moves the picker.
  // Text another screen handed over (Brainstorm, a transcript): taken once, on arrival.
  const [handoff] = useState(takeBriefHandoff);
  const [picked, setPicked] = useState<string | null>(handoff?.clientId ?? clientId ?? null);
  const [addressed, setAddressed] = useState(clientId);
  if (clientId !== addressed) {
    setAddressed(clientId);
    setPicked(clientId ?? null);
  }
  const roster = clients.data ?? [];
  // With one client there is nothing to choose.
  const client =
    roster.find((item) => item.id === picked) ?? (roster.length === 1 ? roster[0]! : null);

  // A new client's first brief (its notes and folder link) is taken once, then forgotten, so it
  // never comes back after it was sent; switching clients keeps whatever is typed.
  const [starter, setStarter] = useState<BriefDraft | null>(() =>
    handoff ? { clientId: handoff.clientId ?? "", text: handoff.text, nonce: 1 } : null,
  );
  const [begun, setBegun] = useState<{ key: string; text: string } | null>(() => {
    const text = start ? START_TEXT[start] : undefined;
    return text ? { key: "1", text } : null;
  });
  // With one client the Brief works on it without being told; the client bar says so.
  useShownClient(picked === null ? (client?.id ?? null) : null);
  const offered = workspace?.draft;
  if (offered && client?.id === offered.clientId && starter?.nonce !== offered.nonce) {
    setStarter(offered);
  }
  useEffect(() => {
    if (starter && workspace?.draft?.nonce === starter.nonce) workspace.clearDraft();
  }, [starter, workspace]);

  const pick = (id: string | null) => {
    setPicked(id);
    router.replace(withClient("/brief", id), { scroll: false });
  };

  return (
    <>
      <PageHeader
        title="What do you want to make?"
        description="Say it in your own words. The team makes it, and nothing goes out until you approve it."
      />
      {loading ? (
        <LoadingRegion label="Loading campaigns">
          <Skeleton className="mb-4 h-10 w-64 rounded-lg" />
          <Skeleton className="mb-10 h-32 w-full rounded-2xl" />
          <div className="flex flex-col gap-3">
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-16 w-full rounded-xl" />
          </div>
        </LoadingRegion>
      ) : error ? (
        <div className="flex flex-col items-start gap-4">
          <FormAlert>{errorMessage(error)}</FormAlert>
          <Button
            onClick={() => {
              void campaigns.refetch();
              void clients.refetch();
            }}
          >
            Try again
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-10">
          {waiting > 0 ? (
            <Link
              href={withClient("/approvals", client?.id)}
              className="flex items-center justify-between gap-4 rounded-xl border border-line-strong bg-raised px-4 py-3 text-sm font-medium text-paper hover:bg-panel"
            >
              <span>
                {waiting === 1 ? "1 post is" : `${waiting} posts are`} waiting for you to approve
              </span>
              <span aria-hidden>→</span>
            </Link>
          ) : null}
          <section aria-labelledby="new-brief" className="flex flex-col gap-3">
            <h2 id="new-brief" className="sr-only">
              Make something new
            </h2>
            {canBrief ? (
              <ul aria-label="Ways to start" className="flex flex-wrap gap-2">
                {STARTERS.map((starter_) => (
                  <li key={starter_.label}>
                    {starter_.href ? (
                      <ButtonLink href={starter_.href} variant="secondary" size="sm">
                        {starter_.label}
                      </ButtonLink>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          setBegun({ key: `${Date.now()}`, text: starter_.text ?? "" })
                        }
                      >
                        {starter_.label}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            ) : null}
            <ClientPicker
              clients={roster}
              clientId={client?.id ?? null}
              onPick={pick}
              onNewClient={canAddClient ? workspace?.openNewClient : undefined}
            />
            {client?.inSetup ? (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line-strong bg-raised px-4 py-3"
              >
                <p className="text-sm text-paper">
                  {client.name} is still being set up. Open its project first, then brief it.
                </p>
                <ButtonLink href={setupPath(client.id)} variant="primary" size="sm">
                  Continue setup
                </ButtonLink>
              </div>
            ) : canBrief ? (
              <NewBriefForm
                // Starts over only for a new client's draft: picking a client keeps what's typed.
                key={starter?.nonce ?? 0}
                clientId={client?.id ?? null}
                clientName={client?.name}
                initialText={starter?.text}
                insert={begun}
                autoFocus={starter !== null || (campaigns.data?.length ?? 0) === 0}
              />
            ) : (
              <p className="rounded-xl border border-line px-4 py-3 text-sm text-steel">
                Your account can look at work here, but can&apos;t start something new.
              </p>
            )}
            <BriefHints />
          </section>
          <BriefList campaigns={campaigns.data ?? []} client={client} />
        </div>
      )}
    </>
  );
}

function ClientPicker({
  clients,
  clientId,
  onPick,
  onNewClient,
}: {
  clients: readonly ClientListItem[];
  clientId: string | null;
  onPick: (clientId: string | null) => void;
  onNewClient?: () => void;
}) {
  const options: SelectOption[] = [
    { value: ANY_CLIENT, label: "Not sure yet" },
    ...clients.map((client) => ({ value: client.id, label: client.name })),
  ];
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Select
        label="Who is it for?"
        options={options}
        value={clientId ?? ANY_CLIENT}
        onChange={(event) => onPick(event.target.value || null)}
        className="w-full sm:w-72"
      />
      {onNewClient ? (
        <Button variant="secondary" onClick={onNewClient}>
          + New client
        </Button>
      ) : null}
    </div>
  );
}

/** What the Brief doesn't do, said up front (R12, R14). */
function BriefHints() {
  return (
    <ul className="flex flex-col gap-1 px-1 text-xs leading-relaxed text-steel">
      <li>
        We make social posts, videos, ads and logo ideas. Websites aren&apos;t built here: contact
        the ENMO team for those.
      </li>
      <li>
        Have your own video to cut into short posts? Add it in{" "}
        <Link href="/lab" className="text-paper underline underline-offset-4">
          EnmoLab
        </Link>
        .
      </li>
    </ul>
  );
}

function BriefList({
  campaigns,
  client,
}: {
  campaigns: readonly CampaignDto[];
  client: ClientListItem | null;
}) {
  if (campaigns.length === 0) {
    return (
      <section
        aria-labelledby="no-briefs"
        className="rounded-2xl border border-line px-6 py-10 text-center"
      >
        <h2 id="no-briefs" className="font-display text-lg font-medium tracking-tight text-paper">
          Nothing here yet.
        </h2>
        <p className="mt-2 text-sm text-steel">
          Tell us above what you want, and it shows up here.
        </p>
      </section>
    );
  }
  if (client) {
    const mine = groupByClient(campaigns).find((group) => group.id === client.id)?.campaigns ?? [];
    return (
      <section aria-labelledby="client-briefs" className="flex flex-col gap-3">
        <h2
          id="client-briefs"
          className="flex items-baseline gap-3 font-display text-lg font-medium tracking-tight text-paper"
        >
          {client.name}
          <span className="text-xs tabular-nums text-steel">{mine.length}</span>
        </h2>
        {mine.length === 0 ? (
          <p className="text-sm text-steel">
            Nothing for {client.name} yet. Tell us above what to make.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {mine.map((campaign) => (
              <li key={campaign.id}>
                <CampaignRow campaign={campaign} />
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }
  return (
    <div className="flex flex-col gap-10">
      {groupByClient(campaigns).map((group) => (
        <section
          key={group.id}
          aria-labelledby={`client-${group.id}`}
          className="flex flex-col gap-3"
        >
          <h2
            id={`client-${group.id}`}
            className="flex items-baseline gap-3 font-display text-lg font-medium tracking-tight text-paper"
          >
            {group.name}
            <span className="tabular-nums text-xs text-steel">{group.campaigns.length}</span>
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
      href={`/brief/${encodeURIComponent(campaign.id)}`}
      className="group flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-panel/60 px-5 py-4 transition duration-200 ease-enmo hover:-translate-y-px hover:border-paper/20 hover:bg-panel"
    >
      <span className="flex min-w-0 flex-col gap-1">
        <span className="truncate text-[15px] text-paper">{campaign.name}</span>
        <span className="text-xs font-medium text-steel">
          {campaign.brief ? `${campaign.brief.postCount} posts` : "Briefing"}
          {plan ? ` · plan v${plan.version} ${plan.status.toLowerCase()}` : ""}
          {" · "}
          <RelativeTime iso={campaign.createdAt} />
        </span>
      </span>
      <CampaignStatusBadge status={campaign.status} />
    </Link>
  );
}
