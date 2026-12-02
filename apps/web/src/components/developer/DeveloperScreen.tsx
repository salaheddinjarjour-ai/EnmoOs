"use client";

import { intlLocale, t } from "@/i18n";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ProviderUsageCard } from "@/components/command/ProviderUsageCard";
import { RuntimeProblem } from "@/components/command/RuntimeProblem";
import { SystemCard } from "@/components/command/SystemCard";
import { IntegrationsScreen } from "@/components/integrations/IntegrationsScreen";
import { PageHeader } from "@/components/shell/PageHeader";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormAlert } from "@/components/ui/Field";
import { LoadingRegion, Skeleton, SkeletonText } from "@/components/ui/Skeleton";
import { Tabs, type TabItem } from "@/components/ui/Tabs";
import { useCan } from "@/lib/auth";
import { CHANGELOG, type ChangeKind } from "@/lib/changelog";
import { runtimeView, useRuntimeCapabilities } from "@/lib/capabilities";
import {
  DEVELOPER_TABS,
  developerTabOf,
  KEYS_NOTE,
  readinessCards,
  runningBuildLine,
  runtimeRows,
  type Readiness,
} from "./developer-model";
import { HealthTab } from "./HealthTab";

/*
 * Developer: everything about the system from an IT and development point of view, so the work
 * screens stay about work. Status (how it runs), Health (what is stopped or wrong, and this
 * server's build and settings), Integrations (the outside services), Usage (what each provider was
 * used for) and Updates (the changelog). The sub-tab is kept in the address (`?tab=`); Status is
 * the one it opens on, and /integrations redirects to ?tab=integrations. Shown to those who hold
 * integrations.read, the capability the Integrations screen has always needed. Status opens with
 * what is ready and what isn't (milestone 8): image generation, video generation, publishing and
 * analytics, from what the server reports; keys stay in the server's settings and never show here.
 */

const READINESS_TONE: Record<Readiness, BadgeTone> = {
  "set-up": "neutral",
  partly: "warning",
  limited: "warning",
  "stand-in": "warning",
};

const KIND_TONE: Record<ChangeKind, BadgeTone> = {
  new: "positive",
  improved: "neutral",
  fixed: "muted",
  security: "warning",
};

const KIND_LABEL: Record<ChangeKind, string> = {
  new: t("new##change"),
  improved: t("improved##change"),
  fixed: t("fixed##change"),
  security: t("security##change"),
};

const DAY = new Intl.DateTimeFormat(intlLocale("en-US"), {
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
        <PageHeader hidden title={t("Developer")} />
        <EmptyState
          title={t("Developer isn't open to your role.")}
          description={t(
            "It holds the system's status, its outside connections, usage and updates. Ask an admin or manager.",
          )}
        />
      </>
    );
  }

  const content: Record<(typeof DEVELOPER_TABS)[number]["id"], React.ReactNode> = {
    status: (
      <div className="flex flex-col gap-6">
        <ReadinessCards />
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          <SystemCard />
          <RuntimeCard />
        </div>
      </div>
    ),
    health: <HealthTab />,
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
        title={t("Developer")}
        description={t(
          "How the system runs, what it is connected to, what it uses, and what changed.",
        )}
      />
      <Tabs
        label={t("Developer")}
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

/** Status's four cards: what is ready and what isn't, from GET /v1/capabilities. */
function ReadinessCards() {
  const runtime = useRuntimeCapabilities();
  const view = runtimeView(runtime);
  return (
    <section aria-labelledby="readiness" className="flex flex-col gap-3">
      <h2 id="readiness" className="text-xs font-medium text-steel">
        {t("What is ready")}
      </h2>
      {view === "loading" ? (
        <LoadingRegion label={t("Loading what is ready")}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((slot) => (
              <Skeleton key={slot} className="h-28 w-full rounded-2xl" />
            ))}
          </div>
        </LoadingRegion>
      ) : view === "failed" || runtime.data === undefined ? (
        <div className="flex flex-col items-start gap-3">
          <FormAlert>
            {t("The server didn't say what is ready. Check that the API is up, then try again.")}
          </FormAlert>
          <Button
            size="sm"
            loading={runtime.fetchStatus === "fetching"}
            onClick={() => void runtime.refetch()}
          >
            {t("Try again")}
          </Button>
        </div>
      ) : (
        <ul
          aria-label={t("What is ready")}
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
        >
          {readinessCards(runtime.data).map((card) => (
            <li
              key={card.id}
              aria-label={card.title}
              className="card-shadow flex min-w-0 flex-col gap-2.5 rounded-2xl border border-line bg-panel p-4"
            >
              <h3 className="text-sm font-medium text-paper">{card.title}</h3>
              <Badge tone={READINESS_TONE[card.readiness]} className="self-start">
                {card.badge}
              </Badge>
              <p className="text-xs leading-relaxed text-steel">{card.note}</p>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-steel">{KEYS_NOTE}</p>
    </section>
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
        {t("Runtime")}
      </h2>
      {runtime.data !== undefined ? (
        <dl className="flex flex-col gap-2">
          {runtimeRows(runtime.data).map((row) => (
            <div
              key={row.label}
              className="flex items-baseline justify-between gap-4 rounded-xl bg-raised px-3 py-2.5"
            >
              <dt className="shrink-0 text-xs font-medium text-steel">{row.label}</dt>
              <dd className="min-w-0 text-end text-[13px] text-paper">{row.value}</dd>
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

/**
 * The changelog, newest first, under the build the API runs: GET /v1/capabilities reports it, and
 * an API from before it did shows no line. Health has both builds, the API's and this web app's.
 */
function Updates() {
  const runtime = useRuntimeCapabilities();
  const running = runningBuildLine(runtime.data);
  return (
    <div className="flex flex-col gap-4">
      {running ? <p className="text-xs font-medium text-steel">{running}</p> : null}
      <ol aria-label={t("Updates")} className="flex flex-col gap-4">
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
                    {KIND_LABEL[item.kind]}
                  </Badge>
                  <span className="min-w-0 text-sm leading-relaxed text-paper/90">{item.text}</span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </div>
  );
}
