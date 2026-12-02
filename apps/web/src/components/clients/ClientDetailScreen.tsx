"use client";

import { rich, t } from "@/i18n";
import type { ClientDto } from "@enmo/shared";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { PageHeader } from "@/components/shell/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormAlert } from "@/components/ui/Field";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/Toast";
import { UserText } from "@/components/ui/UserText";
import { brandKitNotice } from "@/components/profile/profile-model";
import { useOnboarding } from "@/hooks/useClientOnboarding";
import { useBrandKits } from "@/hooks/useClientProfile";
import { useArchiveClient, useClient } from "@/hooks/useClients";
import { useTeamDirectory } from "@/hooks/useTeam";
import { ApiError, errorMessage } from "@/lib/api";
import { useCan, useSession } from "@/lib/auth";
import { setupPath } from "@/lib/welcome";
import { usePageTools } from "@/lib/page-tools";
import { withClient } from "@/lib/client-param";
import { ApprovalChainEditor } from "./ApprovalChainEditor";
import { BannedWordsEditor } from "./BannedWordsEditor";
import { BrandVoiceForm } from "./BrandVoiceForm";
import { chainTeamIssues } from "./chain-health";
import { clientToolOf } from "./client-overview-model";
import { ClientOverview } from "./ClientOverview";
import { ConnectedAccounts } from "./ConnectedAccounts";
import { DiscoveryPanel } from "./Discovery";
import { proposalToReview } from "./onboarding-model";
import { PlatformBadges } from "./platforms";
import { VisualStyleEditor } from "./VisualStyleEditor";
import { ClientAccessTab } from "./tabs/ClientAccessTab";
import { ConnectionsTab } from "./tabs/ConnectionsTab";
import { ContractsTab } from "./tabs/ContractsTab";
import { ProfileTab } from "./tabs/ProfileTab";
import { zoneName } from "@/lib/zone-name";

export function ClientDetailScreen({ clientId }: { clientId: string }) {
  const client = useClient(clientId);

  if (client.data) return <ClientDetail client={client.data} />;

  if (client.isError) {
    if (client.error instanceof ApiError && client.error.status === 404) {
      return (
        <EmptyState
          title={t("Client not found.")}
          description={t("It may have been removed, or the link is wrong.")}
          action={
            <ButtonLink href="/clients" variant="secondary">
              {t("Back to clients")}
            </ButtonLink>
          }
        />
      );
    }
    return (
      <div className="flex flex-col items-start gap-4">
        <FormAlert>{errorMessage(client.error)}</FormAlert>
        <Button onClick={() => void client.refetch()}>{t("Try again")}</Button>
      </div>
    );
  }

  return (
    <LoadingRegion label={t("Loading client")}>
      <Skeleton className="mb-4 h-3 w-24" />
      <Skeleton className="mb-3 h-10 w-72" />
      <Skeleton className="mb-12 h-4 w-48" />
      <Skeleton className="h-96 w-full rounded-xl" />
    </LoadingRegion>
  );
}

/** Remount an editor (dropping its draft) only when its own slice of the client changes. */
const sliceKey = (value: unknown) => JSON.stringify(value);

function ClientDetail({ client }: { client: ClientDto }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  // The open tab lives in the address (`?tab=`), so the rail's tools, a link and the page agree,
  // and Meta's sign-in can come back to `?tab=accounts` (OAuthResultNotice reads the rest).
  // Without one, the project's overview.
  const tab = params.get("tab") ?? "overview";
  // The address is rewritten in place (the router follows the History API), so the tab changes
  // at once instead of when a navigation commits, and unsaved edits in other tabs stay mounted.
  const setTab = (id: string) => {
    const next = new URLSearchParams(params.toString());
    next.set("tab", id);
    window.history.replaceState(null, "", `${pathname}?${next.toString()}`);
  };
  // The rail's tools for a client: its tabs, grouped (lib/context-tools).
  const base = `/clients/${encodeURIComponent(client.id)}`;
  const tool = clientToolOf(tab);
  usePageTools([
    {
      id: "overview",
      label: t("Overview"),
      icon: "command",
      href: `${base}?tab=overview`,
      active: tool === "overview",
    },
    {
      id: "sources",
      label: t("Sources"),
      icon: "sources",
      href: `${base}?tab=profile`,
      active: tool === "sources",
    },
    {
      id: "brand",
      label: t("Brand"),
      icon: "brand",
      href: `${base}?tab=brand-voice`,
      active: tool === "brand",
    },
    {
      id: "access",
      label: t("Access"),
      icon: "access",
      href: `${base}?tab=client-access`,
      active: tool === "access",
    },
    {
      id: "settings",
      label: t("Settings"),
      icon: "settings",
      href: `${base}?tab=approval-chain`,
      active: tool === "settings",
    },
  ]);
  const toast = useToast();
  const canWrite = useCan("clients.write");
  const canShapeProfile = useCan("clientProfile.write");
  const session = useSession();
  const canFinishSetup = canShapeProfile || client.createdById === session.user.id;
  const canArchive = useCan("clients.archive");
  const canManageAccounts = useCan("socialAccounts.manage");
  const archive = useArchiveClient(client.id);
  const team = useTeamDirectory();
  // A proposed profile waits on the Profile tab (roadmap item 2): a dot says so.
  const onboarding = useOnboarding(client.id);
  const profileToReview = proposalToReview(onboarding.data ?? []) !== null;
  const [confirmingArchive, setConfirmingArchive] = useState(false);
  const chainNeedsAttention =
    team.data !== undefined && chainTeamIssues(client.approvalChain, team.data).size > 0;
  // The Profile tab holds the website scan: say so up here while it reads and once it's ready.
  const kits = useBrandKits(client.id);

  const archived = client.archivedAt !== null;
  // A kit ready to review is said only to those who can apply it; that the site is being read,
  // to everyone.
  const kitFound = archived ? null : brandKitNotice(kits.data ?? []);
  const kitNotice = kitFound?.kind === "ready" && !canShapeProfile ? null : kitFound;
  // The Profile tab's dot: a proposed profile, a brand kit ready to review, or both.
  const kitReady = kitNotice?.kind === "ready";
  const profileReview =
    profileToReview && kitReady
      ? {
          title: t("A proposed profile and a brand kit wait for review"),
          label: t("proposal and brand kit to review"),
        }
      : profileToReview
        ? { title: t("A proposed profile waits for review"), label: t("proposal to review") }
        : kitReady
          ? { title: t("A brand kit is ready to review"), label: t("brand kit to review") }
          : null;
  const readOnlyReason = archived
    ? t("Archived · read-only")
    : canWrite
      ? null
      : t("View only · Managers and Admins edit client settings");

  const count = (value: number) => (
    <span aria-hidden className="tabular-nums text-xs text-steel ">
      {value}
    </span>
  );

  return (
    <>
      <Link
        href="/clients"
        className="mb-6 inline-flex items-center gap-2 text-xs font-medium text-steel transition-colors duration-200 hover:text-paper max-lg:hidden"
      >
        <span aria-hidden className="flip-rtl">
          ←
        </span>{" "}
        {t("Clients")}
      </Link>
      <PageHeader
        title={<UserText>{client.name}</UserText>}
        meta={
          <>
            <span className="tabular-nums text-xs text-steel">
              <bdi dir="ltr">/{client.slug}</bdi> · <bdi>{zoneName(client.timezone)}</bdi>
            </span>
            <PlatformBadges platforms={client.enabledPlatforms} />
            {archived ? (
              <Badge tone="muted">{t("Archived")}</Badge>
            ) : client.inSetup ? (
              <Badge tone="warning">{t("In setup")}</Badge>
            ) : (
              <Badge tone="positive">{t("Project open")}</Badge>
            )}
          </>
        }
        actions={
          <>
            {archived || client.inSetup ? null : (
              <ButtonLink href={withClient("/brief", client.id)} variant="primary" size="sm">
                {t("Open Brief")}
              </ButtonLink>
            )}
            {canArchive && !archived ? (
              <Button
                variant="danger"
                size="sm"
                // On a phone it is one thumb from "Open Brief": there it shows under Settings only.
                className={tool === "settings" ? undefined : "max-lg:hidden"}
                onClick={() => setConfirmingArchive(true)}
              >
                {t("Archive client")}
              </Button>
            ) : null}
          </>
        }
      />

      {client.inSetup && !archived ? (
        <div
          role="status"
          className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line-strong bg-raised px-4 py-3"
        >
          <p className="text-sm text-paper">
            {rich(
              "{client} is still being set up. Nothing can be briefed for it until its project is opened.",
              { client: <UserText>{client.name}</UserText> },
            )}
          </p>
          {canFinishSetup ? (
            <ButtonLink href={setupPath(client.id)} variant="primary" size="sm">
              {t("Continue setup")}
            </ButtonLink>
          ) : null}
        </div>
      ) : null}

      {kitNotice && tab !== "profile" ? (
        <div
          role="status"
          className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-paper/[0.03] px-4 py-3 text-sm text-steel"
        >
          <span>{kitNotice.text}</span>
          {kitNotice.kind === "ready" ? (
            <Button size="sm" variant="secondary" onClick={() => setTab("profile")}>
              {t("Review the brand kit")}
            </Button>
          ) : null}
        </div>
      ) : null}

      <Tabs
        label={t("Client settings")}
        listClassName="lg:flex-wrap"
        keepMounted
        value={tab}
        onValueChange={setTab}
        items={[
          {
            id: "overview",
            label: t("Overview"),
            content: <ClientOverview client={client} onShowTab={setTab} />,
          },
          {
            id: "discovery",
            label: t("Discovery"),
            badge: client.discovery ? count(client.discovery.answers.length) : undefined,
            content: <DiscoveryPanel client={client} readOnlyReason={readOnlyReason} />,
          },
          {
            id: "brand-voice",
            label: t("Brand voice"),
            content: (
              <BrandVoiceForm
                key={sliceKey([
                  client.name,
                  client.slug,
                  client.timezone,
                  client.enabledPlatforms,
                  client.brandVoice,
                ])}
                client={client}
                readOnlyReason={readOnlyReason}
              />
            ),
          },
          {
            id: "visual-style",
            label: t("Visual style"),
            content: (
              <VisualStyleEditor
                key={sliceKey(client.visualStyle)}
                client={client}
                readOnlyReason={readOnlyReason}
              />
            ),
          },
          {
            id: "banned-words",
            label: t("Banned words"),
            badge: count(client.bannedWords.length),
            content: (
              <BannedWordsEditor
                key={sliceKey(client.bannedWords)}
                client={client}
                readOnlyReason={readOnlyReason}
              />
            ),
          },
          {
            id: "accounts",
            label: t("Accounts"),
            content: (
              <ConnectedAccounts
                client={client}
                canManage={canManageAccounts && !archived}
                readOnlyReason={archived ? readOnlyReason : null}
              />
            ),
          },
          {
            id: "approval-chain",
            label: t("Approval chain"),
            badge: (
              <>
                {count(client.approvalChain.steps.length)}
                {chainNeedsAttention ? (
                  <span
                    title={t("The current team can't complete this chain")}
                    className="size-1.5 rounded-full bg-amber-300"
                  >
                    <span className="sr-only">{t("needs attention")}</span>
                  </span>
                ) : null}
              </>
            ),
            content: (
              <ApprovalChainEditor
                key={sliceKey(client.approvalChain)}
                client={client}
                readOnlyReason={readOnlyReason}
              />
            ),
          },
          // Phase 2 (docs/PHASE_2_PLAN.md): each tab is its unit's own component.
          {
            id: "profile",
            label: t("Profile"),
            badge: profileReview ? (
              <span title={profileReview.title} className="size-1.5 rounded-full bg-enmo">
                <span className="sr-only">{profileReview.label}</span>
              </span>
            ) : undefined,
            content: <ProfileTab client={client} readOnlyReason={readOnlyReason} />,
          },
          {
            id: "client-access",
            label: t("Client access"),
            content: <ClientAccessTab client={client} readOnlyReason={readOnlyReason} />,
          },
          {
            id: "contracts",
            label: t("Contracts"),
            content: <ContractsTab client={client} readOnlyReason={readOnlyReason} />,
          },
          // Unit J: the client's ids at services that are only reserved so far.
          {
            id: "connections",
            label: t("Connections"),
            content: (
              <ConnectionsTab
                client={client}
                readOnlyReason={archived ? readOnlyReason : null}
                onShowAccounts={() => setTab("accounts")}
              />
            ),
          },
        ].map((item) => ({ ...item, hiddenWhenNarrow: clientToolOf(item.id) !== tool }))}
      />

      <ConfirmDialog
        open={confirmingArchive}
        onClose={() => setConfirmingArchive(false)}
        title={t("Archive {client}?", { client: client.name })}
        description={t(
          "The client is hidden from the list and its settings become read-only. Its history (campaigns, posts, assets) is kept.",
        )}
        confirmLabel={t("Archive client")}
        pending={archive.isPending}
        error={archive.isError ? errorMessage(archive.error) : null}
        onConfirm={() =>
          archive.mutate(undefined, {
            onSuccess: () => {
              setConfirmingArchive(false);
              toast.success(t("{client} archived", { client: client.name }));
              router.push("/clients");
            },
          })
        }
      />
    </>
  );
}
