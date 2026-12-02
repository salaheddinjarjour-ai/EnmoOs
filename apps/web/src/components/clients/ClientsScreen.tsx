"use client";

import { rich, richPlural, t, tPlural } from "@/i18n";
import type { ClientListItem } from "@enmo/shared";
import { useRouter } from "next/navigation";
import { useDeferredValue, useState } from "react";
import { PageHeader } from "@/components/shell/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { useApprovals } from "@/hooks/useApprovals";
import { useArchivedClientCount, useClients } from "@/hooks/useClients";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import { NEW_CLIENT_PATH } from "@/lib/welcome";
import { ProjectCard } from "./ProjectCard";
import { CreateClientDialog } from "./CreateClientDialog";
import { clientPath, createdNotice } from "./new-client";
import { OAuthResultNotice } from "./OAuthResultNotice";

function matches(client: ClientListItem, query: string): boolean {
  const needle = query.trim().toLocaleLowerCase();
  return !needle || `${client.name} ${client.slug}`.toLocaleLowerCase().includes(needle);
}

export function ClientsScreen() {
  const router = useRouter();
  const toast = useToast();
  // Managers and admins fill in a client's details in the dialog; everyone else starts one with
  // a name on the guided page (anyone on the team may create a client).
  const canWrite = useCan("clients.write");
  const canCreate = useCan("clients.create");
  const [showArchived, setShowArchived] = useState(false);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [creating, setCreating] = useState(false);
  const clients = useClients({ includeArchived: showArchived });
  // What waits on the viewer, per client: the same read as Home's project cards.
  const approvals = useApprovals();

  const visible = clients.data?.filter((client) => matches(client, deferredQuery)) ?? [];
  // With an empty roster the empty state carries the single green call to action instead.
  const rosterEmpty = clients.data?.length === 0;
  // No active clients isn't the same as no clients: archived ones are one checkbox away.
  const archivedCount = useArchivedClientCount(rosterEmpty && !showArchived);

  return (
    <>
      {/* An OAuth sign-in that lost track of its client comes back here with its error. */}
      <OAuthResultNotice />
      <PageHeader
        hidden
        title={t("Clients")}
        description={t(
          "Each client's discovery answers, brand voice, visual style, words to avoid, accounts and approvers.",
        )}
        actions={
          rosterEmpty ? null : canWrite ? (
            <Button variant="primary" onClick={() => setCreating(true)}>
              {t("New client")}
            </Button>
          ) : canCreate ? (
            <ButtonLink href={NEW_CLIENT_PATH} variant="primary">
              {t("New client")}
            </ButtonLink>
          ) : null
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 sm:mb-6">
        <Input
          label={t("Search clients")}
          labelHidden
          type="search"
          placeholder={t("Search by name or slug")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="w-full sm:max-w-xs"
        />
        <Checkbox
          label={t("Show archived")}
          checked={showArchived}
          onChange={(event) => setShowArchived(event.target.checked)}
        />
      </div>

      {clients.isPending || (rosterEmpty && !showArchived && archivedCount === undefined) ? (
        <LoadingRegion label={t("Loading clients")}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 3 }, (_, index) => (
              <Skeleton key={index} className="h-48 rounded-xl" />
            ))}
          </div>
        </LoadingRegion>
      ) : clients.isError ? (
        <div className="flex flex-col items-start gap-4">
          <FormAlert>{errorMessage(clients.error)}</FormAlert>
          <Button onClick={() => void clients.refetch()}>{t("Try again")}</Button>
        </div>
      ) : clients.data.length === 0 && archivedCount ? (
        <EmptyState
          title={t("No active clients.")}
          description={tPlural(archivedCount, {
            one: "1 archived client is hidden. Archived clients stay readable but can't be changed.",
            other:
              "{count} archived clients are hidden. Archived clients stay readable but can't be changed.",
          })}
          action={
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Button variant="secondary" size="lg" onClick={() => setShowArchived(true)}>
                {t("Show archived")}
              </Button>
              {canWrite ? (
                <Button variant="primary" size="lg" onClick={() => setCreating(true)}>
                  {t("New client")}
                </Button>
              ) : canCreate ? (
                <ButtonLink href={NEW_CLIENT_PATH} variant="primary" size="lg">
                  {t("New client")}
                </ButtonLink>
              ) : null}
            </div>
          }
        />
      ) : clients.data.length === 0 ? (
        <EmptyState
          title={t("No clients yet.")}
          description={
            canWrite
              ? t(
                  "Add a client with the answers from its discovery questionnaire: voice, look, words to avoid and approvers.",
                )
              : t("Start a client project with its name. You add what you know about it next.")
          }
          action={
            canWrite ? (
              <Button variant="primary" size="lg" onClick={() => setCreating(true)}>
                {t("New client")}
              </Button>
            ) : canCreate ? (
              <ButtonLink href={NEW_CLIENT_PATH} variant="primary" size="lg">
                {t("New client")}
              </ButtonLink>
            ) : null
          }
        />
      ) : visible.length === 0 ? (
        <p className="py-16 text-center text-sm text-steel">
          {rich("No client matches <name>“{query}”</name>.", {
            name: (text) => <span className="text-paper">{text}</span>,
            query: deferredQuery.trim(),
          })}
        </p>
      ) : (
        <ul className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          {visible.map((client) => (
            <li key={client.id} className="min-w-0">
              <ProjectCard
                client={client}
                headingLevel={2}
                waiting={
                  approvals.isPending
                    ? "loading"
                    : approvals.isError
                      ? "error"
                      : approvals.data.filter(
                          (request) => request.canDecide && request.client.id === client.id,
                        ).length
                }
              />
            </li>
          ))}
        </ul>
      )}

      {clients.data && clients.data.length > 0 ? (
        <p className="mt-8 flex items-center gap-2 text-xs text-steel font-medium">
          {/* The number in its badge, and the word beside it. */}
          {showArchived
            ? richPlural(
                clients.data.length,
                {
                  one: "<badge>{count}</badge>client including archived",
                  other: "<badge>{count}</badge>clients including archived",
                },
                { badge: (text) => <Badge tone="muted">{text}</Badge> },
              )
            : richPlural(
                clients.data.length,
                { one: "<badge>{count}</badge>client", other: "<badge>{count}</badge>clients" },
                { badge: (text) => <Badge tone="muted">{text}</Badge> },
              )}
        </p>
      ) : null}

      {canWrite ? (
        <CreateClientDialog
          open={creating}
          onClose={() => setCreating(false)}
          onCreated={(client) => {
            setCreating(false);
            // The new client's page, where its profile is refined and its website scan lands.
            const notice = createdNotice(client);
            toast.success(notice.title, notice.description);
            router.push(clientPath(client.id));
          }}
        />
      ) : null}
    </>
  );
}
