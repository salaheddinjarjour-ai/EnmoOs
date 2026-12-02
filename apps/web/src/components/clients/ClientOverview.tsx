"use client";

import { rich, t } from "@/i18n";
import {
  TEAM_TASK_DONE_DAYS_DEFAULT,
  TEAM_TASK_TITLE_MAX_LENGTH,
  type ClientDto,
} from "@enmo/shared";
import Link from "next/link";
import { useState, type FormEvent, type ReactNode } from "react";
import { CampaignStatusBadge } from "@/components/chat/CampaignStatusBadge";
import { TaskRows } from "@/components/tasks/TaskRows";
import { openTasks } from "@/components/tasks/task-lists";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Skeleton } from "@/components/ui/Skeleton";
import { UserText } from "@/components/ui/UserText";
import { RelativeTime } from "@/components/ui/time";
import { useToast } from "@/components/ui/Toast";
import { formatBytes } from "@/components/uploads/upload-model";
import { useCampaigns } from "@/hooks/useCampaigns";
import { useOnboarding } from "@/hooks/useClientOnboarding";
import { useCreateTeamTask, useTeamTasks } from "@/hooks/useTeamTasks";
import { useUploads } from "@/hooks/useUploads";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import { withClient } from "@/lib/client-param";
import { overviewProfile, sourceLibrary, type ProfileFact } from "./client-overview-model";
import { PlatformBadges } from "./platforms";

/*
 * The client's project at a glance (full experience plan, milestone 2): what the profile says
 * now, the work going on, the team's open tasks about it, and the files and website it was read
 * from. Everything here is read from the client as it stands; a field nobody filled in says so.
 */

const CARD = "card-shadow flex flex-col gap-4 rounded-2xl border border-line bg-panel p-6";
const CARD_TITLE = "font-display text-lg font-semibold tracking-tight text-paper";
const RECENT = 5;
const SOURCES_SHOWN = 6;
const TASKS_SHOWN = 5;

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
  const canSeeTasks = useCan("teamTasks.read");

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="flex min-w-0 flex-col gap-5">
        <section aria-labelledby="overview-profile" className={CARD}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="overview-profile" className={CARD_TITLE}>
              {t("Project profile")}
            </h2>
            <Button variant="secondary" size="sm" onClick={() => onShowTab("brand-voice")}>
              {t("Open the brand settings")}
            </Button>
          </div>
          <dl className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            {profile.facts.map((fact) => (
              <Fact key={fact.label} fact={fact} />
            ))}
            <div className="flex flex-col gap-1.5">
              <dt className="text-xs font-medium text-steel">{t("Platforms")}</dt>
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
              {t("Work in this project")}
            </h2>
            {client.inSetup || client.archivedAt ? null : (
              <ButtonLink href={withClient("/brief", client.id)} variant="secondary" size="sm">
                {t("New conversation")}
              </ButtonLink>
            )}
          </div>
          {campaigns.isPending ? (
            <Skeleton className="h-16 w-full rounded-xl" />
          ) : work.length === 0 ? (
            <p className="text-sm text-steel">
              {rich("Nothing yet. What is asked for in Brief for {client} shows up here.", {
                client: <UserText>{client.name}</UserText>,
              })}
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {work.slice(0, RECENT).map((campaign) => (
                <li key={campaign.id}>
                  <Link
                    href={`/brief/${encodeURIComponent(campaign.id)}`}
                    className="flex items-center justify-between gap-3 py-3 transition-colors hover:text-enmo"
                  >
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span
                        dir="auto"
                        className="truncate text-sm font-medium text-paper text-app-start"
                      >
                        {campaign.name}
                      </span>
                      <span className="text-xs text-steel">
                        {rich("Updated {time}", {
                          time: <RelativeTime iso={campaign.updatedAt} />,
                        })}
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
              {rich("All {count} conversations", { count: work.length })}
            </Link>
          ) : null}
        </section>

        {canSeeTasks ? <ClientTasks client={client} /> : null}
      </div>

      <section aria-labelledby="overview-sources" className={`${CARD} self-start`}>
        <h2 id="overview-sources" className={CARD_TITLE}>
          {t("Source library")}
        </h2>
        {uploads.isPending ? (
          <Skeleton className="h-16 w-full rounded-xl" />
        ) : library.length === 0 ? (
          <p className="text-sm text-steel">
            {t("No files or website yet. Add them and the profile is proposed from what they say.")}
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {library.slice(0, SOURCES_SHOWN).map((source) => (
              <li key={source.id} className="flex items-center justify-between gap-3 py-2.5">
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span
                    dir="auto"
                    className="truncate text-sm font-medium text-paper text-app-start"
                  >
                    {source.label}
                  </span>
                  <span className="text-xs text-steel">
                    {source.kind === "website" ? t("Website") : formatBytes(source.bytes ?? 0)}
                  </span>
                </span>
                <Badge tone={source.tone}>{source.state}</Badge>
              </li>
            ))}
          </ul>
        )}
        {library.length > SOURCES_SHOWN ? (
          <p className="text-xs text-steel">
            {rich("and {count} more", { count: library.length - SOURCES_SHOWN })}
          </p>
        ) : null}
        <p className="rounded-xl border border-line bg-raised px-4 py-3 text-sm leading-relaxed text-steel">
          {t(
            "New files propose an update to the profile for someone to review. They never change what was accepted on their own.",
          )}
        </p>
        <div>
          <Button variant="secondary" size="sm" onClick={() => onShowTab("profile")}>
            {t("Manage sources")}
          </Button>
        </div>
      </section>
    </div>
  );
}

/**
 * The team's open tasks about this client, from the Tasks board (the most pressing first), and a
 * one-line way to add one: it lands in To do for the client, given to nobody yet.
 */
function ClientTasks({ client }: { client: ClientDto }) {
  const canWrite = useCan("teamTasks.write");
  const tasks = useTeamTasks(TEAM_TASK_DONE_DAYS_DEFAULT);
  const create = useCreateTeamTask();
  const toast = useToast();
  const [title, setTitle] = useState("");
  const list = openTasks(tasks.data?.items ?? [], { clientId: client.id }, TASKS_SHOWN);
  const board = withClient("/tasks", client.id);

  const add = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = title.trim();
    if (!text) return;
    try {
      const made = await create.mutateAsync({ title: text, clientId: client.id });
      setTitle("");
      toast.success(
        t("#{number} added", { number: made.number }),
        t("In To do for {client}, not given to anyone yet.", { client: client.name }),
      );
    } catch (error) {
      toast.error(t("The task wasn't added"), errorMessage(error));
    }
  };

  return (
    <section aria-labelledby="overview-tasks" className={CARD}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="overview-tasks" className={CARD_TITLE}>
          {t("Tasks")}
        </h2>
        {client.archivedAt ? null : (
          <ButtonLink href={board} variant="secondary" size="sm">
            {t("Open the board")}
          </ButtonLink>
        )}
      </div>
      {tasks.isPending ? (
        <Skeleton className="h-16 w-full rounded-xl" />
      ) : tasks.isError ? (
        <p className="text-sm text-steel">{errorMessage(tasks.error)}</p>
      ) : list.total === 0 ? (
        <p className="text-sm text-steel">
          {rich("No open tasks for {client}.", { client: <UserText>{client.name}</UserText> })}
        </p>
      ) : (
        <TaskRows tasks={list.items} show="assignee" />
      )}
      {list.total > TASKS_SHOWN && !client.archivedAt ? (
        <Link
          href={board}
          className="text-sm font-medium text-steel underline underline-offset-4 hover:text-paper"
        >
          {rich("All {count} open tasks", { count: list.total })}
        </Link>
      ) : null}
      {canWrite && !client.archivedAt ? (
        <form
          onSubmit={(event) => void add(event)}
          className="flex items-end gap-2 border-t border-line pt-4"
        >
          <Input
            className="min-w-0 flex-1"
            label={t("New task for {client}", { client: client.name })}
            labelHidden
            placeholder={t("What needs doing?")}
            value={title}
            maxLength={TEAM_TASK_TITLE_MAX_LENGTH}
            disabled={create.isPending}
            onChange={(event) => setTitle(event.target.value)}
          />
          <Button type="submit" loading={create.isPending} disabled={!title.trim()}>
            {t("Add")}
          </Button>
        </form>
      ) : null}
    </section>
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
        {fact.value ?? t("Not set yet")}
      </dd>
    </div>
  );
}
