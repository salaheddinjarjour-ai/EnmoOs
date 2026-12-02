"use client";

import { t, tMessage } from "@/i18n";
import type { IntegrationDto } from "@enmo/shared";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormAlert } from "@/components/ui/Field";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { useIntegrations } from "@/hooks/useIntegrations";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import { CONNECTION_FIELD_INFO } from "./connection-fields";
import {
  clientFillText,
  groupIntegrations,
  overviewLine,
  settingMark,
  settingsSummary,
  stageLabel,
  statusLabel,
  statusTone,
} from "./integrations-model";

/*
 * Integrations: every outside service in one place, grouped, with what it is for, where it shows
 * up, what the owners must obtain and which of its settings the server has. Keys are never typed
 * here: they live in the server's environment, and this screen only reports whether each is present.
 * It is the Developer page's Integrations tab (/integrations redirects there), so the page's own
 * header names it: a second date and "Integrations" title would repeat inside the tab.
 */

export function IntegrationsScreen() {
  const canRead = useCan("integrations.read");
  const integrations = useIntegrations(canRead);

  if (!canRead) {
    return (
      <EmptyState
        title={t("Integrations are for Managers and Admins.")}
        description={t("Ask one of them which services are connected, or what is still needed.")}
      />
    );
  }

  return (
    <>
      <div className="mb-10 flex max-w-3xl flex-col gap-3">
        <p className="text-[15px] leading-relaxed text-pretty text-paper">
          {t(
            "Keys and tokens are set in the server's environment (the host's dashboard), never typed into this screen. This screen only shows whether each one is present.",
          )}
        </p>
        <p className="text-sm leading-relaxed text-pretty text-steel">
          {t(
            "What each service asks for changes: check the provider's current terms before applying. A reserved service is a place waiting for its account; nothing calls it yet.",
          )}
        </p>
        {integrations.data ? (
          <p className="text-xs font-medium text-steel">{overviewLine(integrations.data.items)}</p>
        ) : null}
      </div>

      {integrations.data ? (
        <div className="flex flex-col gap-12">
          {groupIntegrations(integrations.data.items).map(({ group, items }) => (
            <section key={group} aria-labelledby={groupId(items)}>
              <h2
                id={groupId(items)}
                className="mb-4 font-display text-xl font-medium tracking-tight text-paper"
              >
                {group}
              </h2>
              <ul className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {items.map((item) => (
                  <li key={item.id} className="flex min-w-0">
                    <IntegrationCard
                      integration={item}
                      clientsTotal={integrations.data.clientsTotal}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : integrations.isError ? (
        <div className="flex flex-col items-start gap-4">
          <FormAlert>{errorMessage(integrations.error)}</FormAlert>
          <Button onClick={() => void integrations.refetch()}>{t("Try again")}</Button>
        </div>
      ) : (
        <LoadingRegion label={t("Loading integrations")}>
          <Skeleton className="mb-4 h-6 w-32" />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Skeleton className="h-72 w-full rounded-xl" />
            <Skeleton className="h-72 w-full rounded-xl" />
          </div>
        </LoadingRegion>
      )}
    </>
  );
}

/** "group-ai-and-media": from the API's own name for the group, the same in both languages. */
const groupId = (items: readonly IntegrationDto[]) =>
  `group-${(items[0]?.group ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;

function IntegrationCard({
  integration,
  clientsTotal,
}: {
  integration: IntegrationDto;
  clientsTotal: number;
}) {
  const reserved = stageLabel(integration.stage);
  return (
    <article
      aria-labelledby={`integration-${integration.id}`}
      className="flex w-full min-w-0 flex-col gap-5 rounded-xl border border-line bg-panel/60 p-5"
    >
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <h3
            id={`integration-${integration.id}`}
            className="min-w-0 font-display text-lg font-medium tracking-tight text-balance text-paper"
          >
            {tMessage(integration.name)}
          </h3>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge
              tone={statusTone(integration.status, integration.stage)}
              dot
              title={settingsSummary(integration.settings)}
            >
              {statusLabel(integration.status, integration.stage)}
            </Badge>
            {reserved ? (
              <Badge tone="muted" title={t("The place is ready; nothing calls this service yet")}>
                {reserved}
              </Badge>
            ) : null}
          </div>
        </div>
        <p className="text-sm leading-relaxed text-pretty text-paper/90">
          {tMessage(integration.usedFor)}
        </p>
      </header>

      <Detail label={t("Shows up in")}>
        <p className="text-sm text-paper/90">{integration.showsUpIn.map(tMessage).join(" · ")}</p>
      </Detail>

      <Detail label={t("What you need")}>
        <ul className="flex flex-col gap-1.5 text-sm leading-relaxed text-paper/90">
          {integration.needs.map((need) => (
            <li key={need} className="flex gap-2">
              <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-steel" />
              <span className="min-w-0 text-pretty">{tMessage(need)}</span>
            </li>
          ))}
        </ul>
      </Detail>

      <Detail label={t("Server settings")} aside={settingsSummary(integration.settings)}>
        <ul className="flex flex-col gap-1.5">
          {integration.settings.map((setting) => (
            <li
              key={setting.name}
              className="flex items-center justify-between gap-3 rounded-md border border-line bg-void/40 px-3 py-1.5"
            >
              <code className="min-w-0 break-all font-mono text-xs text-paper/90">
                {setting.name}
              </code>
              <span
                className={cx(
                  "flex shrink-0 items-center gap-1.5 text-xs font-medium",
                  setting.set ? "text-enmo" : "text-steel",
                )}
              >
                <span
                  aria-hidden
                  className={cx(
                    "size-1.5 rounded-full",
                    setting.set ? "bg-enmo" : "border border-steel",
                  )}
                />
                {settingMark(setting)}
              </span>
            </li>
          ))}
        </ul>
      </Detail>

      {integration.clientFields.length > 0 ? (
        <Detail label={t("Per client")}>
          <ul className="flex flex-col gap-1.5 text-sm text-paper/90">
            {integration.clientFields.map(({ field, filled }) => (
              <li key={field} className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span>{CONNECTION_FIELD_INFO[field].label}</span>
                <span className="text-xs text-steel">{clientFillText(filled, clientsTotal)}</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-steel">{t("Filled in on each client's Connections tab.")}</p>
        </Detail>
      ) : null}

      {integration.note ? (
        <p className="border-s-2 border-amber-300/40 ps-3 text-sm leading-relaxed text-pretty text-amber-100/90">
          <span className="font-medium">{t("The catch:")} </span>
          {tMessage(integration.note)}
        </p>
      ) : null}

      <a
        href={integration.docsUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-auto inline-flex w-fit items-center gap-1.5 text-xs font-medium text-steel underline-offset-4 transition-colors duration-200 hover:text-paper hover:underline"
      >
        {t("Official docs")}{" "}
        <span aria-hidden className="flip-rtl">
          ↗
        </span>
        <span className="sr-only">{t("(opens in a new tab)")}</span>
      </a>
    </article>
  );
}

function Detail({
  label,
  aside,
  children,
}: {
  label: string;
  aside?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h4 className="text-xs font-medium tracking-wide text-steel">{label}</h4>
        {aside ? <span className="text-xs text-steel">{aside}</span> : null}
      </div>
      {children}
    </div>
  );
}
