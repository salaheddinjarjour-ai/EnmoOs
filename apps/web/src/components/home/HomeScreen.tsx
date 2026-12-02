"use client";

import { rich, t, apart } from "@/i18n";
import { TEAM_TASK_DONE_DAYS_DEFAULT, type CampaignDto, type ClientListItem } from "@enmo/shared";
import Link from "next/link";
import type { ReactNode } from "react";
import { CampaignStatusBadge } from "@/components/chat/CampaignStatusBadge";
import { ProjectCard } from "@/components/clients/ProjectCard";
import { PageHeader } from "@/components/shell/PageHeader";
import { TaskRows } from "@/components/tasks/TaskRows";
import { openTasks } from "@/components/tasks/task-lists";
import { localDay } from "@/components/tasks/tasks-model";
import { clientOf, nextDateLabel, projectsNeedingMe } from "@/components/projects/projects-model";
import { Button, ButtonLink } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { FormAlert } from "@/components/ui/Field";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { UserText } from "@/components/ui/UserText";
import { RelativeTime } from "@/components/ui/time";
import { useApprovals } from "@/hooks/useApprovals";
import { useCampaigns } from "@/hooks/useCampaigns";
import { useClients } from "@/hooks/useClients";
import { useProjects } from "@/hooks/useProjects";
import { useTeamTasks } from "@/hooks/useTeamTasks";
import { errorMessage } from "@/lib/api";
import { useCan, useSession } from "@/lib/auth";
import { withClient } from "@/lib/client-param";
import { NEW_CLIENT_PATH } from "@/lib/welcome";
import { nextStep, recentWork, reviewTitle, type NextStep } from "./home-model";

/*
 * Home: the action hub. One card for the next decision waiting on the person, two ways to start
 * something new, the person's open tasks from the team's board, then the client projects and the
 * latest work. It shows every client, or the one
 * the client bar is on (`?client=`). Everything on it is read from the API as it stands: a count
 * is a real count and "nothing is waiting" means the queues are empty.
 */

export function HomeScreen({ clientId }: { clientId?: string }) {
  const clients = useClients();
  const campaigns = useCampaigns();
  const approvals = useApprovals();
  const canAddClient = useCan("clients.create");
  const canBrief = useCan("campaigns.create");
  const canApprovePlan = useCan("plan.approve");
  const canSeeTasks = useCan("teamTasks.read");

  const loading = clients.isPending || campaigns.isPending || approvals.isPending;
  const error = clients.error ?? campaigns.error ?? approvals.error;
  const roster = clients.data ?? [];
  const client = roster.find((item) => item.id === clientId) ?? null;
  const scope = client?.id ?? null;
  const projects = client ? [client] : roster;

  return (
    <>
      <PageHeader
        hidden
        title={t("Your work, at a glance")}
        description={t("Pick up the next decision or start a new request for a client.")}
      />
      {loading ? (
        <LoadingRegion label={t("Loading your work")}>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Skeleton className="h-40 rounded-2xl" />
            <Skeleton className="h-40 rounded-2xl" />
            <Skeleton className="h-40 rounded-2xl" />
          </div>
          <Skeleton className="mt-8 h-28 w-full rounded-2xl" />
        </LoadingRegion>
      ) : error ? (
        <div className="flex flex-col items-start gap-4">
          <FormAlert>{errorMessage(error)}</FormAlert>
          <Button
            onClick={() => {
              void clients.refetch();
              void campaigns.refetch();
              void approvals.refetch();
            }}
          >
            {t("Try again")}
          </Button>
        </div>
      ) : roster.length === 0 ? (
        <div className="flex flex-col gap-10">
          <FirstClient canAddClient={canAddClient} />
          {canSeeTasks ? <YourTasks client={null} /> : null}
        </div>
      ) : (
        <div className="flex flex-col gap-8 sm:gap-10">
          {/* On a phone: what is waiting across the top, the two ways to start side by side. */}
          <section
            aria-label={t("Start here")}
            className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 max-md:[&>:first-child]:col-span-2"
          >
            <NextStepCard
              step={nextStep({
                approvals: approvals.data ?? [],
                campaigns: campaigns.data ?? [],
                clientId: scope,
                canApprovePlan,
              })}
            />
            {canBrief ? (
              <>
                <ActionCard
                  half
                  eyebrow={t("Create")}
                  title={t("Ask for something")}
                  body={t("Describe a post, an image or a video in Brief, in your own words.")}
                  action={
                    <ButtonLink href={withClient("/brief", scope)} variant="secondary">
                      {t("Open Brief")}{" "}
                      <span aria-hidden className="flip-rtl">
                        →
                      </span>
                    </ButtonLink>
                  }
                />
                <ActionCard
                  half
                  eyebrow={t("Plan##verb")}
                  title={t("Start a campaign")}
                  body={t("Describe the goal. You get a plan to read before the work is made.")}
                  action={
                    <ButtonLink
                      href={withClient("/brief?start=campaign", scope)}
                      variant="secondary"
                    >
                      <span>
                        {rich("Start<span> a campaign</span>", {
                          span: (text) => <span className="max-md:sr-only">{text}</span>,
                        })}
                      </span>
                      <span aria-hidden className="flip-rtl">
                        →
                      </span>
                    </ButtonLink>
                  }
                />
              </>
            ) : null}
          </section>

          {canSeeTasks ? <YourTasks client={client} /> : null}
          {canSeeTasks ? <YourProjects client={client} /> : null}

          <section aria-labelledby="home-projects" className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2
                id="home-projects"
                className="font-display text-xl font-semibold tracking-tight text-paper"
              >
                {t("Client projects")}
              </h2>
              <div className="flex items-center gap-2">
                {client ? (
                  <ButtonLink href="/home" variant="ghost" size="sm">
                    {t("Show all clients")}
                  </ButtonLink>
                ) : null}
                {canAddClient ? (
                  <ButtonLink href={NEW_CLIENT_PATH} variant="secondary" size="sm">
                    <span aria-hidden>+</span> {t("Add client")}
                  </ButtonLink>
                ) : null}
              </div>
            </div>
            <ul className="flex flex-col gap-3">
              {projects.map((project) => (
                <li key={project.id} className="min-w-0">
                  <ProjectCard
                    client={project}
                    waiting={
                      (approvals.data ?? []).filter(
                        (request) => request.canDecide && request.client.id === project.id,
                      ).length
                    }
                  />
                </li>
              ))}
            </ul>
          </section>

          <RecentWork campaigns={recentWork(campaigns.data ?? [], scope)} />
        </div>
      )}
    </>
  );
}

const CARD = "card-shadow flex flex-col rounded-2xl border border-line bg-panel p-4 sm:p-5";
const EYEBROW = "text-xs font-semibold tracking-[0.12em] text-steel uppercase";
const CARD_TITLE =
  "font-display text-lg font-semibold tracking-tight text-balance text-paper sm:text-xl";

function ActionCard({
  eyebrow,
  title,
  body,
  action,
  half = false,
}: {
  eyebrow: string;
  title: string;
  body: ReactNode;
  action: ReactNode;
  /** Half the width on a phone: the title and the button, without the sentence. */
  half?: boolean;
}) {
  return (
    <article className={CARD}>
      <p className={EYEBROW}>{eyebrow}</p>
      <h2 className={`${CARD_TITLE} mt-2`}>{title}</h2>
      <p className={cx("mt-1.5 text-sm leading-relaxed text-steel", half && "max-md:hidden")}>
        {body}
      </p>
      <div className="mt-auto pt-4 max-md:[&>a]:w-full max-md:[&>a]:px-2">{action}</div>
    </article>
  );
}

function NextStepCard({ step }: { step: NextStep }) {
  if (step.kind === "review") {
    return (
      <ActionCard
        eyebrow={t("Continue")}
        title={reviewTitle(step.count)}
        body={step.context}
        action={
          <ButtonLink href={step.href} variant="primary">
            {t("Review in EnmoLab")}{" "}
            <span aria-hidden className="flip-rtl">
              →
            </span>
          </ButtonLink>
        }
      />
    );
  }
  if (step.kind === "plan") {
    return (
      <ActionCard
        eyebrow={t("Continue")}
        title={step.mine ? t("A plan is waiting for you") : t("A plan is waiting for a manager")}
        body={`${apart(step.campaignName)} · ${step.context}`}
        action={
          <ButtonLink href={step.href} variant={step.mine ? "primary" : "secondary"}>
            {step.mine ? t("Read the plan") : t("Open the plan")}{" "}
            <span aria-hidden className="flip-rtl">
              →
            </span>
          </ButtonLink>
        }
      />
    );
  }
  return (
    <ActionCard
      eyebrow={t("Continue")}
      title={t("Nothing is waiting on you")}
      body={t("New work shows up here the moment it needs your decision.")}
      action={
        <ButtonLink href={step.href} variant="secondary">
          {t("Open EnmoLab")}{" "}
          <span aria-hidden className="flip-rtl">
            →
          </span>
        </ButtonLink>
      }
    />
  );
}

const TASKS_SHOWN = 5;

/**
 * The viewer's open tasks on the team's board, the most pressing first; only the client's when
 * the client bar is on one. The same query as the board and the Tasks tab, so it is read once.
 */
function YourTasks({ client }: { client: ClientListItem | null }) {
  const { user } = useSession();
  const tasks = useTeamTasks(TEAM_TASK_DONE_DAYS_DEFAULT);
  const list = openTasks(
    tasks.data?.items ?? [],
    { assigneeId: user.id, clientId: client?.id },
    TASKS_SHOWN,
  );
  return (
    <section aria-labelledby="home-tasks" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2
          id="home-tasks"
          className="font-display text-xl font-semibold tracking-tight text-paper"
        >
          {t("Your tasks")}
        </h2>
        <ButtonLink href={withClient("/tasks?view=mine", client?.id)} variant="secondary" size="sm">
          {list.total > TASKS_SHOWN
            ? t("See all {count} open", { count: list.total })
            : t("Open the board")}{" "}
          <span aria-hidden className="flip-rtl">
            →
          </span>
        </ButtonLink>
      </div>
      {tasks.isPending ? (
        <Skeleton className="h-20 w-full rounded-2xl" />
      ) : tasks.isError ? (
        <FormAlert>{errorMessage(tasks.error)}</FormAlert>
      ) : list.total === 0 ? (
        <p className="rounded-2xl border border-line px-5 py-6 text-sm text-steel">
          {client
            ? rich(
                "Nothing on your list for {client}. A task a teammate gives you shows up here.",
                {
                  client: <UserText>{client.name}</UserText>,
                },
              )
            : t("Nothing on your list. A task a teammate gives you shows up here.")}
        </p>
      ) : (
        <TaskRows tasks={list.items} show="client" framed />
      )}
    </section>
  );
}

/** The person's projects that are late or due within two weeks; shown only to project owners. */
function YourProjects({ client }: { client: ClientListItem | null }) {
  const { user } = useSession();
  const projects = useProjects();
  const today = localDay();
  const owned = (projects.data ?? []).filter(
    (project) =>
      project.owner?.id === user.id &&
      project.status !== "DONE" &&
      (!client || project.client?.id === client.id),
  );
  if (owned.length === 0) return null;
  const due = projectsNeedingMe(owned, user.id, today).slice(0, 5);
  return (
    <section aria-labelledby="home-your-projects" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2
          id="home-your-projects"
          className="font-display text-xl font-semibold tracking-tight text-paper"
        >
          {t("Your projects")}
        </h2>
        <ButtonLink href="/projects?mine=1" variant="secondary" size="sm">
          {t("All {count} of yours", { count: owned.length })}{" "}
          <span aria-hidden className="flip-rtl">
            →
          </span>
        </ButtonLink>
      </div>
      {due.length === 0 ? (
        <p className="rounded-2xl border border-line px-5 py-6 text-sm text-steel">
          {t("Nothing late and no next step in the next two weeks.")}
        </p>
      ) : (
        <ul className="flex flex-col overflow-hidden rounded-2xl border border-line">
          {due.map((project) => {
            const next = nextDateLabel(project, today);
            return (
              <li key={project.id} className="border-b border-line last:border-0">
                <Link
                  href={`/projects?p=${encodeURIComponent(project.id)}`}
                  className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 hover:bg-raised"
                >
                  <span className="min-w-0 flex-1">
                    <span
                      dir="auto"
                      className="block truncate text-app-start text-sm font-medium text-paper"
                    >
                      {project.name}
                    </span>
                    <span className="block truncate text-xs text-steel">
                      <UserText>{clientOf(project) || t("No client yet")}</UserText>
                      {project.nextStep ? (
                        <>
                          {" · "}
                          <UserText>{project.nextStep}</UserText>
                        </>
                      ) : null}
                    </span>
                  </span>
                  {next ? (
                    <span
                      className={
                        next.late ? "text-xs font-semibold text-red-400" : "text-xs text-steel"
                      }
                    >
                      {next.label}
                    </span>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function RecentWork({ campaigns }: { campaigns: readonly CampaignDto[] }) {
  return (
    <section aria-labelledby="home-recent" className="flex flex-col gap-4">
      <h2 id="home-recent" className="font-display text-xl font-semibold tracking-tight text-paper">
        {t("Recent work")}
      </h2>
      {campaigns.length === 0 ? (
        <p className="rounded-2xl border border-line px-5 py-6 text-sm text-steel">
          {t("Nothing yet. What you ask for in Brief shows up here.")}
        </p>
      ) : (
        <ul className="card-shadow divide-y divide-line rounded-2xl border border-line bg-panel">
          {campaigns.map((campaign) => (
            <li key={campaign.id}>
              <Link
                href={`/brief/${encodeURIComponent(campaign.id)}`}
                className="flex items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-raised sm:px-5 sm:py-4"
              >
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span
                    dir="auto"
                    className="truncate text-[15px] font-medium text-paper text-app-start"
                  >
                    {campaign.name}
                  </span>
                  <span className="truncate text-xs font-medium text-steel">
                    {campaign.client ? (
                      <>
                        <UserText>{campaign.client.name}</UserText> ·{" "}
                      </>
                    ) : null}
                    <RelativeTime iso={campaign.updatedAt} />
                  </span>
                </span>
                <CampaignStatusBadge status={campaign.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function FirstClient({ canAddClient }: { canAddClient: boolean }) {
  return (
    <section
      aria-labelledby="home-first-client"
      className={`${CARD} items-start gap-3 px-6 py-8 sm:px-8`}
    >
      <p className={EYEBROW}>{t("Start here")}</p>
      <h2 id="home-first-client" className={CARD_TITLE}>
        {t("Add your first client")}
      </h2>
      <p className="max-w-xl text-sm leading-relaxed text-steel">
        {t(
          "Everything in ENMO OS is made for a client: its briefs, its content, its calendar and its results. Give the client a name to begin.",
        )}
      </p>
      {canAddClient ? (
        <ButtonLink href={NEW_CLIENT_PATH} variant="primary" size="lg">
          {t("Add a client")}{" "}
          <span aria-hidden className="flip-rtl">
            →
          </span>
        </ButtonLink>
      ) : null}
    </section>
  );
}
