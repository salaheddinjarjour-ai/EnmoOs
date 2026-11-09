"use client";

import { TEAM_TASK_DONE_DAYS_DEFAULT, type CampaignDto, type ClientListItem } from "@enmo/shared";
import Link from "next/link";
import type { ReactNode } from "react";
import { CampaignStatusBadge } from "@/components/chat/CampaignStatusBadge";
import { PageHeader } from "@/components/shell/PageHeader";
import { TaskRows } from "@/components/tasks/TaskRows";
import { openTasks } from "@/components/tasks/task-lists";
import { initials } from "@/components/shell/UserMenu";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { RelativeTime } from "@/components/ui/time";
import { useApprovals } from "@/hooks/useApprovals";
import { useCampaigns } from "@/hooks/useCampaigns";
import { useClients } from "@/hooks/useClients";
import { useTeamTasks } from "@/hooks/useTeamTasks";
import { errorMessage } from "@/lib/api";
import { useCan, useSession } from "@/lib/auth";
import { withClient } from "@/lib/client-param";
import { NEW_CLIENT_PATH, setupPath } from "@/lib/welcome";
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
        title="Your work, at a glance"
        description="Pick up the next decision or start a new request for a client."
      />
      {loading ? (
        <LoadingRegion label="Loading your work">
          <div className="grid gap-4 md:grid-cols-3">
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
            Try again
          </Button>
        </div>
      ) : roster.length === 0 ? (
        <div className="flex flex-col gap-10">
          <FirstClient canAddClient={canAddClient} />
          {canSeeTasks ? <YourTasks client={null} /> : null}
        </div>
      ) : (
        <div className="flex flex-col gap-10">
          <section aria-label="Start here" className="grid gap-4 md:grid-cols-3">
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
                  eyebrow="Create"
                  title="Ask for something"
                  body="Describe a post, an image or a video in Brief, in your own words."
                  action={
                    <ButtonLink href={withClient("/brief", scope)} variant="secondary">
                      Open Brief <span aria-hidden>→</span>
                    </ButtonLink>
                  }
                />
                <ActionCard
                  eyebrow="Plan"
                  title="Start a campaign"
                  body="Describe the goal. You get a plan to read before the work is made."
                  action={
                    <ButtonLink
                      href={withClient("/brief?start=campaign", scope)}
                      variant="secondary"
                    >
                      Start a campaign <span aria-hidden>→</span>
                    </ButtonLink>
                  }
                />
              </>
            ) : null}
          </section>

          {canSeeTasks ? <YourTasks client={client} /> : null}

          <section aria-labelledby="home-projects" className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2
                id="home-projects"
                className="font-display text-xl font-semibold tracking-tight text-paper"
              >
                Client projects
              </h2>
              <div className="flex items-center gap-2">
                {client ? (
                  <ButtonLink href="/home" variant="ghost" size="sm">
                    Show all clients
                  </ButtonLink>
                ) : null}
                {canAddClient ? (
                  <ButtonLink href={NEW_CLIENT_PATH} variant="secondary" size="sm">
                    <span aria-hidden>+</span> Add client
                  </ButtonLink>
                ) : null}
              </div>
            </div>
            <ul className="flex flex-col gap-3">
              {projects.map((project) => (
                <li key={project.id}>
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

const CARD = "card-shadow flex flex-col rounded-2xl border border-line bg-panel p-5";
const EYEBROW = "text-xs font-semibold tracking-[0.12em] text-steel uppercase";
const CARD_TITLE = "font-display text-xl font-semibold tracking-tight text-balance text-paper";

function ActionCard({
  eyebrow,
  title,
  body,
  action,
}: {
  eyebrow: string;
  title: string;
  body: ReactNode;
  action: ReactNode;
}) {
  return (
    <article className={CARD}>
      <p className={EYEBROW}>{eyebrow}</p>
      <h2 className={`${CARD_TITLE} mt-2`}>{title}</h2>
      <p className="mt-1.5 text-sm leading-relaxed text-steel">{body}</p>
      <div className="mt-auto pt-4">{action}</div>
    </article>
  );
}

function NextStepCard({ step }: { step: NextStep }) {
  if (step.kind === "review") {
    return (
      <ActionCard
        eyebrow="Continue"
        title={reviewTitle(step.count)}
        body={step.context}
        action={
          <ButtonLink href={step.href} variant="primary">
            Review in EnmoLab <span aria-hidden>→</span>
          </ButtonLink>
        }
      />
    );
  }
  if (step.kind === "plan") {
    return (
      <ActionCard
        eyebrow="Continue"
        title={step.mine ? "A plan is waiting for you" : "A plan is waiting for a manager"}
        body={`${step.campaignName} · ${step.context}`}
        action={
          <ButtonLink href={step.href} variant={step.mine ? "primary" : "secondary"}>
            {step.mine ? "Read the plan" : "Open the plan"} <span aria-hidden>→</span>
          </ButtonLink>
        }
      />
    );
  }
  return (
    <ActionCard
      eyebrow="Continue"
      title="Nothing is waiting on you"
      body="New work shows up here the moment it needs your decision."
      action={
        <ButtonLink href={step.href} variant="secondary">
          Open EnmoLab <span aria-hidden>→</span>
        </ButtonLink>
      }
    />
  );
}

function ProjectCard({ client, waiting }: { client: ClientListItem; waiting: number }) {
  const { campaigns, posts } = client.counts;
  return (
    <article className={CARD}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden
            className="grid size-10 flex-none place-items-center rounded-full bg-enmo-soft text-sm font-semibold text-enmo"
          >
            {initials(client.name) || "·"}
          </span>
          <div className="min-w-0">
            <h3 dir="auto" className="truncate font-display text-base font-semibold text-paper">
              {client.name}
            </h3>
            <p className="text-xs font-medium text-steel">{client.timezone}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {client.inSetup ? (
            <>
              <Badge tone="warning">In setup</Badge>
              <ButtonLink href={setupPath(client.id)} variant="primary" size="sm">
                Continue setup
              </ButtonLink>
            </>
          ) : (
            <>
              <Badge tone="positive">Project open</Badge>
              <ButtonLink
                href={`/clients/${encodeURIComponent(client.id)}`}
                variant="secondary"
                size="sm"
              >
                Open project
              </ButtonLink>
            </>
          )}
        </div>
      </div>
      <dl className="mt-4 grid gap-4 border-t border-line pt-4 sm:grid-cols-3">
        <Fact label="Brief">
          <Link href={withClient("/brief", client.id)} className="hover:underline">
            {campaigns === 1 ? "1 conversation" : `${campaigns} conversations`}
          </Link>
        </Fact>
        <Fact label="EnmoLab">
          <Link href={withClient("/lab", client.id)} className="hover:underline">
            {posts === 1 ? "1 post" : `${posts} posts`}
          </Link>
        </Fact>
        <Fact label="Needs you">
          {waiting > 0 ? (
            <Link href={withClient("/approvals", client.id)} className="text-enmo hover:underline">
              {waiting === 1 ? "1 post to review" : `${waiting} posts to review`}
            </Link>
          ) : (
            <span className="font-normal text-steel">Nothing right now</span>
          )}
        </Fact>
      </dl>
    </article>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-xs font-medium text-steel">{label}</dt>
      <dd className="text-sm font-semibold text-paper">{children}</dd>
    </div>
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
          Your tasks
        </h2>
        <ButtonLink href={withClient("/tasks?view=mine", client?.id)} variant="secondary" size="sm">
          {list.total > TASKS_SHOWN ? `See all ${list.total} open` : "Open the board"}{" "}
          <span aria-hidden>→</span>
        </ButtonLink>
      </div>
      {tasks.isPending ? (
        <Skeleton className="h-20 w-full rounded-2xl" />
      ) : tasks.isError ? (
        <FormAlert>{errorMessage(tasks.error)}</FormAlert>
      ) : list.total === 0 ? (
        <p className="rounded-2xl border border-line px-5 py-6 text-sm text-steel">
          Nothing on your list
          {client ? (
            <>
              {" for "}
              <bdi>{client.name}</bdi>
            </>
          ) : null}
          . A task a teammate gives you shows up here.
        </p>
      ) : (
        <TaskRows tasks={list.items} show="client" framed />
      )}
    </section>
  );
}

function RecentWork({ campaigns }: { campaigns: readonly CampaignDto[] }) {
  return (
    <section aria-labelledby="home-recent" className="flex flex-col gap-4">
      <h2 id="home-recent" className="font-display text-xl font-semibold tracking-tight text-paper">
        Recent work
      </h2>
      {campaigns.length === 0 ? (
        <p className="rounded-2xl border border-line px-5 py-6 text-sm text-steel">
          Nothing yet. What you ask for in Brief shows up here.
        </p>
      ) : (
        <ul className="card-shadow divide-y divide-line rounded-2xl border border-line bg-panel">
          {campaigns.map((campaign) => (
            <li key={campaign.id}>
              <Link
                href={`/brief/${encodeURIComponent(campaign.id)}`}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 transition-colors hover:bg-raised"
              >
                <span className="flex min-w-0 flex-col gap-1">
                  <span dir="auto" className="truncate text-[15px] font-medium text-paper">
                    {campaign.name}
                  </span>
                  <span className="text-xs font-medium text-steel">
                    {campaign.client ? `${campaign.client.name} · ` : ""}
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
      <p className={EYEBROW}>Start here</p>
      <h2 id="home-first-client" className={CARD_TITLE}>
        Add your first client
      </h2>
      <p className="max-w-xl text-sm leading-relaxed text-steel">
        Everything in ENMO OS is made for a client: its briefs, its content, its calendar and its
        results. Give the client a name to begin.
      </p>
      {canAddClient ? (
        <ButtonLink href={NEW_CLIENT_PATH} variant="primary" size="lg">
          Add a client <span aria-hidden>→</span>
        </ButtonLink>
      ) : null}
    </section>
  );
}
