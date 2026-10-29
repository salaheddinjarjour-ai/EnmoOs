"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ProviderUsageCard } from "@/components/command/ProviderUsageCard";
import { RuntimeProblem } from "@/components/command/RuntimeProblem";
import { SystemCard } from "@/components/command/SystemCard";
import { IntegrationsScreen } from "@/components/integrations/IntegrationsScreen";
import { PageHeader } from "@/components/shell/PageHeader";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { SkeletonText } from "@/components/ui/Skeleton";
import { Tabs, type TabItem } from "@/components/ui/Tabs";
import { useCan } from "@/lib/auth";
import { CHANGELOG, type ChangeKind } from "@/lib/changelog";
import { runtimeView, useRuntimeCapabilities } from "@/lib/capabilities";
import { DEVELOPER_TABS, developerTabOf, runtimeRows } from "./developer-model";

/*
 * Developer: everything about the system from an IT and development point of view, so the work
 * screens stay about work. Status (how it runs), Integrations (the outside services), Usage (what
 * each provider was used for) and Updates (the changelog). The sub-tab is kept in the address
 * (`?tab=`); /integrations redirects to ?tab=integrations. Shown to those who hold
 * integrations.read, the capability the Integrations screen has always needed.
 */

const KIND_TONE: Record<ChangeKind, BadgeTone> = {
  new: "positive",
  improved: "neutral",
  fixed: "muted",
  security: "warning",
};

const DAY = new Intl.DateTimeFormat("en-US", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

export function DeveloperScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const allowed = useCan("integrations.read");
  const tab = developerTabOf(params.get("tab"));

  if (!allowed) {
    return (
      <>
        <PageHeader hidden title="Developer" />
        <EmptyState
          title="Developer isn't open to your role."
          description="It holds the system's status, its outside connections, usage and updates. Ask an admin or manager."
        />
      </>
    );
  }

  const content: Record<(typeof DEVELOPER_TABS)[number]["id"], React.ReactNode> = {
    status: (
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <SystemCard />
        <RuntimeCard />
      </div>
    ),
    integrations: <IntegrationsScreen />,
    usage: <ProviderUsageCard />,
    updates: <Updates />,
  };
  const items: TabItem[] = DEVELOPER_TABS.map((item) => ({
    id: item.id,
    label: item.label,
    content: content[item.id],
  }));

  return (
    <>
      <PageHeader
        hidden
        title="Developer"
        description="How the system runs, what it is connected to, what it uses, and what changed."
      />
      <Tabs
        label="Developer"
        value={tab}
        onValueChange={(id) =>
          router.replace(`${pathname}?tab=${developerTabOf(id)}`, { scroll: false })
        }
        items={items}
        panelClassName="pt-5"
      />
    </>
  );
}

/** What GET /v1/capabilities reports, in plain rows. */
function RuntimeCard() {
  const runtime = useRuntimeCapabilities();
  return (
    <section
      aria-labelledby="runtime-card"
      className="card-shadow flex flex-col gap-4 rounded-2xl border border-line bg-panel p-5"
    >
      <h2
        id="runtime-card"
        className="font-display text-[15px] font-semibold tracking-tight text-paper"
      >
        Runtime
      </h2>
      {runtime.data !== undefined ? (
        <dl className="flex flex-col gap-2">
          {runtimeRows(runtime.data).map((row) => (
            <div
              key={row.label}
              className="flex items-baseline justify-between gap-4 rounded-xl bg-raised px-3 py-2.5"
            >
              <dt className="shrink-0 text-xs font-medium text-steel">{row.label}</dt>
              <dd className="min-w-0 text-right text-[13px] text-paper">{row.value}</dd>
            </div>
          ))}
        </dl>
      ) : runtimeView(runtime) === "failed" ? (
        <RuntimeProblem runtime={runtime} />
      ) : (
        <SkeletonText lines={6} />
      )}
    </section>
  );
}

/** The changelog, newest first. No running version is shown: nothing in the app exposes one. */
function Updates() {
  return (
    <ol aria-label="Updates" className="flex flex-col gap-4">
      {CHANGELOG.map((entry) => (
        <li key={entry.date} className="card-shadow rounded-2xl border border-line bg-panel p-5">
          <header className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="font-display text-[15px] font-semibold tracking-tight text-paper">
              {entry.title}
            </h2>
            <time dateTime={entry.date} className="text-xs font-medium text-steel">
              {DAY.format(new Date(`${entry.date}T00:00:00Z`))}
            </time>
          </header>
          <ul className="flex flex-col gap-2">
            {entry.items.map((item, index) => (
              <li key={index} className="flex items-start gap-3">
                <Badge
                  tone={KIND_TONE[item.kind]}
                  className="mt-0.5 w-20 justify-center capitalize"
                >
                  {item.kind}
                </Badge>
                <span className="min-w-0 text-sm leading-relaxed text-paper/90">{item.text}</span>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}
