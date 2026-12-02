import { rich, richPlural, t, tPlural } from "@/i18n";
import type { ClientListItem } from "@enmo/shared";
import Link from "next/link";
import type { ReactNode } from "react";
import { initials } from "@/components/shell/UserMenu";
import { Badge } from "@/components/ui/Badge";
import { ButtonLink } from "@/components/ui/Button";
import { withClient } from "@/lib/client-param";
import { setupPath } from "@/lib/welcome";
import { zoneName } from "@/lib/zone-name";

/*
 * One client project, as Home and the Clients list both show it (milestone 8): its name (a link to
 * the project), where it stands (in setup, open, or archived) with the one next step, and three
 * plain facts: its Brief conversations, its posts in EnmoLab, and what needs the viewer.
 */

const CARD = "card-shadow flex flex-col rounded-2xl border border-line bg-panel p-4 sm:p-5";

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
        <div className="flex min-w-0 flex-1 items-center gap-3">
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
                className="block truncate text-app-start underline-offset-4 hover:underline"
              >
                {client.name}
              </Link>
            </Heading>
            <p className="text-xs font-medium text-steel">{zoneName(client.timezone)}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {client.archivedAt ? (
            <>
              <Badge tone="muted">{t("Archived")}</Badge>
              <ButtonLink href={projectHref} variant="secondary" size="sm">
                {t("Open project")}
              </ButtonLink>
            </>
          ) : client.inSetup ? (
            <>
              <Badge tone="warning" className="max-sm:hidden">
                {t("In setup")}
              </Badge>
              <ButtonLink href={setupPath(client.id)} variant="primary" size="sm">
                {t("Continue setup")}
              </ButtonLink>
            </>
          ) : (
            <>
              {/* An open project is the normal case: on a phone its button says it all. */}
              <Badge tone="positive" className="max-sm:hidden">
                {t("Project open")}
              </Badge>
              <ButtonLink href={projectHref} variant="secondary" size="sm">
                <span>
                  {rich("Open<span> project</span>", {
                    span: (text) => <span className="max-sm:sr-only">{text}</span>,
                  })}
                </span>
              </ButtonLink>
            </>
          )}
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-3 border-t border-line pt-3 sm:mt-4 sm:gap-4 sm:pt-4">
        <Fact label={t("Brief")}>
          <Link
            href={withClient("/brief", client.id)}
            className="relative hover:underline after:absolute after:-inset-x-1 after:-inset-y-2.5"
          >
            <span className="max-sm:hidden">
              {tPlural(campaigns, {
                one: "{count} conversation",
                other: "{count} conversations",
              })}
            </span>
            {/* A third of a phone's width: the short word, on one line. */}
            <span className="sm:hidden">
              {tPlural(campaigns, { one: "{count} chat", other: "{count} chats" })}
            </span>
          </Link>
        </Fact>
        <Fact label={t("EnmoLab")}>
          <Link
            href={withClient("/lab", client.id)}
            className="relative hover:underline after:absolute after:-inset-x-1 after:-inset-y-2.5"
          >
            {tPlural(posts, { one: "{count} post", other: "{count} posts" })}
          </Link>
        </Fact>
        <Fact label={t("Needs you")}>
          {waiting === "loading" ? (
            <span className="font-normal text-steel">{t("Checking…")}</span>
          ) : waiting === "error" ? (
            <span className="font-normal text-steel">{t("Couldn't be read just now")}</span>
          ) : waiting > 0 ? (
            <Link
              href={withClient("/approvals", client.id)}
              className="relative text-enmo hover:underline after:absolute after:-inset-x-1 after:-inset-y-2.5"
            >
              {/* A phone shows the short half alone. */}
              {richPlural(
                waiting,
                {
                  one: "{count}<span> post</span> to review",
                  other: "{count}<span> posts</span> to review",
                },
                { span: (text) => <span className="max-sm:hidden">{text}</span> },
              )}
            </Link>
          ) : (
            <span className="font-normal text-steel">
              {rich("Nothing<span> right now</span>", {
                span: (text) => <span className="max-sm:hidden">{text}</span>,
              })}
            </span>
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
      <dd className="text-[13px] leading-snug font-semibold text-paper sm:text-sm">{children}</dd>
    </div>
  );
}
