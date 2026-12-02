import { intlLocale, t } from "@/i18n";
import {
  formatKpiTarget,
  MEDIA_PLAN_CURRENCIES,
  MEDIA_PLAN_LIMITS,
  mediaPlanCsv,
  type CampaignDto,
  type MediaKpi,
  type MediaPlanDto,
  type Platform,
} from "@enmo/shared";
import { MEDIA_KPI } from "@/i18n/shared";
import type { BadgeTone } from "@/components/ui/Badge";

/*
 * What the media plan screen decides, kept out of the components (Phase 2, unit H): when a
 * campaign can have a plan, how the budget a person types becomes whole cents, which version is in
 * force, and what the CSV download is called and contains.
 */

/** A campaign whose plan is approved: the same states the API accepts a request in. */
const PLANNABLE: ReadonlySet<CampaignDto["status"]> = new Set(["PRODUCING", "ACTIVE", "COMPLETED"]);

export function canPlanMedia(campaign: Pick<CampaignDto, "client" | "status">): boolean {
  return campaign.client !== null && PLANNABLE.has(campaign.status);
}

/** A version still drafting after this long lost its job; the API lets another be asked for. */
export const DRAFT_STALE_MS = 15 * 60_000;

export const CURRENCY_CHOICES = MEDIA_PLAN_CURRENCIES;
export const DEFAULT_CURRENCY = "USD";

/**
 * "5000", "5,000.50", "5 000" or "5000.5" → whole minor units, or null when it is not an amount a
 * plan can be made for: no more than two decimals, above zero, within the limit.
 */
export function parseBudget(text: string): number | null {
  const cleaned = text.trim().replace(/[\s,]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole = "0", fraction = ""] = cleaned.split(".");
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(minor) && minor >= 1 && minor <= MEDIA_PLAN_LIMITS.budgetMaxMinor
    ? minor
    : null;
}

/** What to tell someone whose budget is not usable yet; null when it is, or when nothing is typed. */
export function budgetProblem(text: string): string | null {
  if (!text.trim()) return null;
  if (parseBudget(text) !== null) return null;
  const maxMajor = (MEDIA_PLAN_LIMITS.budgetMaxMinor / 100).toLocaleString(intlLocale("en-US"));
  return t("Use an amount above zero with at most two decimals, up to {max}.", {
    max: maxMajor,
  });
}

/** 500000 → "5000.00": what a budget field starts with when it repeats a plan's budget. */
export function budgetText(minor: number): string {
  return (minor / 100).toFixed(2);
}

export function statusLabel(plan: Pick<MediaPlanDto, "status">): string {
  switch (plan.status) {
    case "DRAFTING":
      return t("Drafting");
    case "PROPOSED":
      return t("Waiting for approval");
    case "APPROVED":
      return t("Approved");
    case "SUPERSEDED":
      return t("Replaced");
    case "FAILED":
      return t("Failed");
  }
}

export function statusTone(plan: Pick<MediaPlanDto, "status">): BadgeTone {
  switch (plan.status) {
    case "APPROVED":
      return "positive";
    case "PROPOSED":
      return "warning";
    case "FAILED":
      return "negative";
    case "DRAFTING":
    case "SUPERSEDED":
      return "muted";
  }
}

/** A drafting version whose job is probably lost. */
export function draftIsStale(
  plan: Pick<MediaPlanDto, "status" | "createdAt">,
  now: number,
): boolean {
  return plan.status === "DRAFTING" && now - Date.parse(plan.createdAt) > DRAFT_STALE_MS;
}

export interface PlanView {
  /** The newest version, whatever its state. */
  latest: MediaPlanDto | null;
  /** The approved version in force, when it is not the newest one. */
  inForce: MediaPlanDto | null;
  /** Everything older than `latest`, newest first. */
  earlier: MediaPlanDto[];
}

/** Splits a campaign's plans (any order) into the one to show first, the one in force, and history. */
export function planView(plans: readonly MediaPlanDto[]): PlanView {
  const sorted = [...plans].sort((a, b) => b.version - a.version);
  const latest = sorted[0] ?? null;
  const inForce = sorted.find((plan) => plan.status === "APPROVED") ?? null;
  return {
    latest,
    inForce: inForce && inForce.id !== latest?.id ? inForce : null,
    earlier: sorted.slice(1),
  };
}

/** The budget and currency to start the next request from: the newest version's. */
export function nextRequestDefaults(plans: readonly MediaPlanDto[]): {
  budget: string;
  currency: string;
} {
  const latest = planView(plans).latest;
  return latest
    ? { budget: budgetText(latest.totalBudgetMinor), currency: latest.currency }
    : { budget: "", currency: DEFAULT_CURRENCY };
}

/** "qahwa-co-ramadan-iced-line-media-plan-v2.csv" */
export function csvFileName(plan: Pick<MediaPlanDto, "client" | "campaign" | "version">): string {
  const slug = `${plan.client.name} ${plan.campaign.name}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${slug || "campaign"}-media-plan-v${plan.version}.csv`;
}

/** U+FEFF: tells a spreadsheet the file is UTF-8. */
const BYTE_ORDER_MARK = String.fromCharCode(0xfeff);

/**
 * The CSV of a plan that has been written, with a byte-order mark so a spreadsheet reads Arabic and
 * other non-English text correctly; null for a plan that has no content yet.
 */
export function csvDownload(plan: MediaPlanDto): { name: string; content: string } | null {
  if (!plan.plan) return null;
  return {
    name: csvFileName(plan),
    content: `${BYTE_ORDER_MARK}${mediaPlanCsv({ ...plan, plan: plan.plan })}`,
  };
}

/** "Reach: 120,000", "Return on ad spend (times): 3 times": what a platform's spend aims at. */
export function targetLine(kpi: MediaKpi, currency: string): string {
  const { label, kind } = MEDIA_KPI[kpi.metric];
  const target =
    kind === "ratio" ? t("{count} times", { count: kpi.target }) : formatKpiTarget(kpi, currency);
  return `${label}: ${target}`;
}

export interface ApplyGroup {
  service: string;
  accountId: string;
  platforms: Platform[];
}

/** The saved ad accounts, one entry per account with the platforms that run in it. */
export function applyGroups(accounts: readonly MediaPlanDto["applyIn"][number][]): ApplyGroup[] {
  const groups = new Map<string, ApplyGroup>();
  for (const account of accounts) {
    const key = `${account.service}|${account.accountId}`;
    const group = groups.get(key) ?? {
      service: account.service,
      accountId: account.accountId,
      platforms: [],
    };
    group.platforms.push(account.platform);
    groups.set(key, group);
  }
  return [...groups.values()];
}

const DAY = new Intl.DateTimeFormat(intlLocale("en-GB"), {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** A calendar day ("2027-03-01") as "1 Mar 2027", the same in every time zone. */
export function formatDay(isoDate: string): string {
  return DAY.format(new Date(`${isoDate}T00:00:00Z`));
}
