import { rich, t } from "@/i18n";
import { formatKpiTarget, formatMinor, sharePercent, type MediaPlanDto } from "@enmo/shared";
import { MEDIA_AUDIENCE_LABEL, MEDIA_GOAL_LABEL, MEDIA_KPI, PLATFORM_LABEL } from "@/i18n/shared";
import Link from "next/link";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/Badge";
import { UserText } from "@/components/ui/UserText";
import { applyGroups, formatDay } from "./media-plan-model";

/*
 * What a written plan says (Phase 2, unit H): the objective, the split of the budget, then per
 * platform the audiences and placements, the posts to boost, the tests and the ad copy. Every
 * amount is shown in the plan's currency; the table's total is the budget it was asked for.
 */

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h4 className="text-xs font-medium tracking-wide text-steel">{title}</h4>
      {children}
    </section>
  );
}

const CELL = "px-3 py-2 align-top";
const HEAD = `${CELL} text-start text-xs font-medium text-steel`;

export function PlanBody({ plan }: { plan: MediaPlanDto }) {
  const body = plan.plan;
  if (!body) return null;
  const money = (minor: number) => formatMinor(minor, plan.currency);
  const groups = applyGroups(plan.applyIn);

  return (
    <div className="flex flex-col gap-5">
      <Block title={t("Objective")}>
        <p className="text-sm leading-relaxed text-paper/90">
          <Badge tone="neutral" className="me-2">
            {MEDIA_GOAL_LABEL[body.goal]}
          </Badge>
          {body.objective}
        </p>
      </Block>

      <Block title={t("How the budget is split")}>
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[34rem] border-collapse text-sm text-paper/90">
            <thead>
              <tr className="border-b border-line">
                <th className={HEAD}>{t("Platform")}</th>
                <th className={`${HEAD} text-end`}>{t("Budget")}</th>
                <th className={`${HEAD} text-end`}>{t("Share")}</th>
                <th className={HEAD}>{t("Runs")}</th>
                <th className={HEAD}>{t("Target")}</th>
              </tr>
            </thead>
            <tbody>
              {body.platforms.map((entry) => (
                <tr key={entry.platform} className="border-b border-line last:border-0">
                  <td className={CELL}>{PLATFORM_LABEL[entry.platform]}</td>
                  <td className={`${CELL} text-end tabular-nums`}>{money(entry.budgetMinor)}</td>
                  <td className={`${CELL} text-end tabular-nums`}>
                    {sharePercent(entry.budgetMinor, plan.totalBudgetMinor)}
                  </td>
                  <td className={CELL}>
                    {rich("{day} to {day2}", {
                      day: formatDay(entry.flightStart),
                      day2: formatDay(entry.flightEnd),
                    })}
                  </td>
                  <td className={CELL}>
                    {MEDIA_KPI[entry.kpi.metric].label}: {formatKpiTarget(entry.kpi, plan.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-line font-medium">
                <td className={CELL}>{t("Total")}</td>
                <td className={`${CELL} text-end tabular-nums`}>{money(plan.totalBudgetMinor)}</td>
                <td className={`${CELL} text-end tabular-nums`}>100%</td>
                <td className={CELL} colSpan={2} />
              </tr>
            </tfoot>
          </table>
        </div>
      </Block>

      <Block title={t("Platform by platform")}>
        <ul className="flex flex-col gap-3">
          {body.platforms.map((entry) => (
            <li key={entry.platform} className="rounded-xl border border-line p-4">
              <p className="text-sm font-medium text-paper">{PLATFORM_LABEL[entry.platform]}</p>
              <p className="mt-1 text-sm leading-relaxed text-paper/80">{entry.reason}</p>
              <p className="mt-3 text-xs font-medium tracking-wide text-steel">{t("Audiences")}</p>
              <ul className="mt-1 flex flex-col gap-1.5">
                {entry.audiences.map((audience) => (
                  <li key={audience.name} className="text-sm leading-relaxed text-paper/80">
                    <span className="font-medium text-paper">{audience.name}</span>{" "}
                    <Badge tone="muted" className="mx-1">
                      {MEDIA_AUDIENCE_LABEL[audience.kind]}
                    </Badge>
                    {audience.description}
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs font-medium tracking-wide text-steel">{t("Placements")}</p>
              <p className="mt-1 text-sm text-paper/80">{entry.placements.join(", ")}</p>
            </li>
          ))}
        </ul>
      </Block>

      {body.boostedPosts.length > 0 ? (
        <Block title={t("Posts to put money behind")}>
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full min-w-[30rem] border-collapse text-sm text-paper/90">
              <thead>
                <tr className="border-b border-line">
                  <th className={HEAD}>{t("Post")}</th>
                  <th className={HEAD}>{t("Platform")}</th>
                  <th className={`${HEAD} text-end`}>{t("Budget")}</th>
                  <th className={HEAD}>{t("Why")}</th>
                </tr>
              </thead>
              <tbody>
                {body.boostedPosts.map((boost) => (
                  <tr
                    key={`${boost.postRef}-${boost.platform}`}
                    className="border-b border-line last:border-0"
                  >
                    <td className={CELL}>{boost.postRef}</td>
                    <td className={CELL}>{PLATFORM_LABEL[boost.platform]}</td>
                    <td className={`${CELL} text-end tabular-nums`}>{money(boost.budgetMinor)}</td>
                    <td className={CELL}>{boost.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Block>
      ) : null}

      {body.tests.length > 0 ? (
        <Block title={t("What to test")}>
          <ul className="flex flex-col gap-3">
            {body.tests.map((test) => (
              <li
                key={`${test.platform}-${test.name}`}
                className="rounded-xl border border-line p-4"
              >
                <p className="text-sm font-medium text-paper">
                  {test.name}{" "}
                  <span className="font-normal text-steel">
                    {rich("on {platform}, {money}", {
                      platform: PLATFORM_LABEL[test.platform],
                      money: money(test.budgetMinor),
                    })}
                  </span>
                </p>
                <p className="mt-1 text-sm leading-relaxed text-paper/80">{test.hypothesis}</p>
                <p className="mt-2 text-sm leading-relaxed text-paper/80">
                  <span className="text-steel">{t("What changes:")}</span> {test.variable}.{" "}
                  <span className="text-steel">{t("Versions:")}</span> {test.variants.join(" or ")}.
                </p>
                <p className="mt-1 text-sm leading-relaxed text-paper/80">
                  <span className="text-steel">{t("Decided by:")}</span> {test.successMeasure}
                </p>
              </li>
            ))}
          </ul>
        </Block>
      ) : null}

      {body.adCopy.length > 0 ? (
        <Block title={t("Ad copy for the boosted posts")}>
          <ul className="flex flex-col gap-3">
            {body.adCopy.map((copy) => (
              <li
                key={`${copy.postRef}-${copy.platform}`}
                className="rounded-xl border border-line p-4"
              >
                <p className="text-sm font-medium text-paper">
                  {rich("{postRef} on {platform}", {
                    postRef: copy.postRef,
                    platform: PLATFORM_LABEL[copy.platform],
                  })}
                </p>
                <ol className="mt-2 flex flex-col gap-2">
                  {copy.variants.map((variant, index) => (
                    <li key={index} className="text-sm leading-relaxed text-paper/80">
                      <span className="text-steel">
                        {rich("Option {index}.", { index: index + 1 })}
                      </span>{" "}
                      <span className="font-medium text-paper">{variant.headline}</span>
                      <br />
                      {variant.primaryText}{" "}
                      <Badge tone="muted" className="ms-1">
                        {variant.callToAction}
                      </Badge>
                    </li>
                  ))}
                </ol>
              </li>
            ))}
          </ul>
        </Block>
      ) : null}

      {body.assumptions.length > 0 ? (
        <Block title={t("What this plan assumes")}>
          <ul className="list-disc ps-5 text-sm leading-relaxed text-paper/80">
            {body.assumptions.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Block>
      ) : null}

      <Block title={t("Apply in this account")}>
        {groups.length > 0 ? (
          <ul className="flex flex-col gap-1 text-sm text-paper/90">
            {groups.map((group) => (
              <li key={`${group.service}-${group.accountId}`}>
                {group.service} <span className="font-mono text-paper">{group.accountId}</span>
                <span className="text-steel">
                  {" "}
                  {rich("for {platforms}", {
                    platforms: group.platforms
                      .map((platform) => PLATFORM_LABEL[platform])
                      .join(" and "),
                  })}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm leading-relaxed text-steel">
            {rich(
              "No ad account id is saved for this client's platforms. Add it on {link} to see it here.",
              {
                link: (
                  <Link
                    href={`/clients/${encodeURIComponent(plan.client.id)}?tab=connections`}
                    className="text-paper underline underline-offset-4"
                  >
                    {rich("{client}'s Connections tab", {
                      client: <UserText>{plan.client.name}</UserText>,
                    })}
                  </Link>
                ),
              },
            )}
          </p>
        )}
        <p className="text-sm leading-relaxed text-steel">
          {t(
            "ENMO OS does not connect to ad accounts or spend anything. A person opens the account and sets the approved plan up by hand.",
          )}
        </p>
      </Block>
    </div>
  );
}
