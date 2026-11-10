import type { ClientListItem } from "@enmo/shared";
import Link from "next/link";
import type { ReactNode } from "react";
import { initials } from "@/components/shell/UserMenu";
import { Badge } from "@/components/ui/Badge";
import { ButtonLink } from "@/components/ui/Button";
import { withClient } from "@/lib/client-param";
import { setupPath } from "@/lib/welcome";

/*
 * One client project, as Home and the Clients list both show it (milestone 8): its name (a link to
 * the project), where it stands (in setup, open, or archived) with the one next step, and three
 * plain facts: its Brief conversations, its posts in EnmoLab, and what needs the viewer.
 */

const CARD = "card-shadow flex flex-col rounded-2xl border border-line bg-panel p-5";

export function ProjectCard({
  client,
  waiting,
  headingLevel = 3,
}: {
  client: ClientListItem;
  /** Posts of this client waiting on the viewer's decision; or still being read, or unread. */
  waiting: number | "loading" | "error";
  /** h3 under Home's "Projects", h2 as the Clients list's own items. */
  headingLevel?: 2 | 3;
}) {
  const { campaigns, posts } = client.counts;
  const projectHref = `/clients/${encodeURIComponent(client.id)}`;
  const Heading = headingLevel === 2 ? "h2" : "h3";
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
            <Heading className="font-display text-base font-semibold text-paper">
              <Link
                href={projectHref}
                dir="auto"
                className="block truncate text-left underline-offset-4 hover:underline"
              >
                {client.name}
              </Link>
            </Heading>
            <p className="text-xs font-medium text-steel">{client.timezone}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {client.archivedAt ? (
            <>
              <Badge tone="muted">Archived</Badge>
              <ButtonLink href={projectHref} variant="secondary" size="sm">
                Open project
              </ButtonLink>
            </>
          ) : client.inSetup ? (
            <>
              <Badge tone="warning">In setup</Badge>
              <ButtonLink href={setupPath(client.id)} variant="primary" size="sm">
                Continue setup
              </ButtonLink>
            </>
          ) : (
            <>
              <Badge tone="positive">Project open</Badge>
              <ButtonLink href={projectHref} variant="secondary" size="sm">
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
          {waiting === "loading" ? (
            <span className="font-normal text-steel">Checking…</span>
          ) : waiting === "error" ? (
            <span className="font-normal text-steel">Couldn&apos;t be read just now</span>
          ) : waiting > 0 ? (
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
