import { z } from "zod";
import {
  MEDIA_AUDIENCE_LABEL,
  MEDIA_GOAL_LABEL,
  MEDIA_KPI,
  MEDIA_PLAN_LIMITS,
  MediaPlanBody,
  MediaPlanCurrency,
  formatMinor,
  plainMajor,
  type MediaKpi,
} from "../contracts/media-buyer";
import { Platform, MediaPlanStatus, PLATFORM_LABEL } from "../enums";
import type { ClientConnections } from "./client-connections";
import { Id, IsoDateTime, NamedRef, listResponse } from "./common";

/*
 * The Media Buyer's advisory media plan (Phase 2, unit H). A plan belongs to one campaign and is
 * numbered per campaign: a new version supersedes the one before it once approved, or at once when
 * a manager asks for changes. It is advice: the screen says a person applies it by hand in the ad
 * accounts, and the plan only shows which account to open (`applyIn`); nothing calls an ad platform.
 * The plan itself (MediaPlanBody, ../contracts/media-buyer.ts) is checked by code before it is stored.
 */

/** An ad account the client has saved (Client.connections), for the platforms in the plan. */
export const MediaPlanApplyAccount = z.object({
  platform: Platform,
  /** "Meta ad account" or "TikTok advertiser". */
  service: z.string(),
  accountId: z.string(),
});
export type MediaPlanApplyAccount = z.infer<typeof MediaPlanApplyAccount>;

export const MediaPlanDto = z.object({
  id: Id,
  client: NamedRef,
  campaign: NamedRef,
  version: z.int(),
  status: MediaPlanStatus,
  currency: z.string(),
  /** The whole budget in minor units (cents). */
  totalBudgetMinor: z.int(),
  /** What the teammate asked for, with the feedback on earlier versions appended. */
  request: z.string(),
  summary: z.string(),
  /** Null until the Media Buyer's plan has passed its checks. */
  plan: MediaPlanBody.nullable(),
  /** Why a failed plan failed, in plain words. */
  error: z.string().nullable(),
  requestedBy: NamedRef.nullable(),
  approvedBy: NamedRef.nullable(),
  approvedAt: IsoDateTime.nullable(),
  /** Where to apply it by hand: the ids saved on the client for the plan's platforms. */
  applyIn: z.array(MediaPlanApplyAccount),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type MediaPlanDto = z.infer<typeof MediaPlanDto>;

export const MediaPlanListQuery = z.object({
  campaignId: Id.optional(),
  clientId: Id.optional(),
  status: MediaPlanStatus.optional(),
});
export type MediaPlanListQuery = z.infer<typeof MediaPlanListQuery>;

export const MediaPlanListResponse = listResponse(MediaPlanDto);
export type MediaPlanListResponse = z.infer<typeof MediaPlanListResponse>;

/** POST /v1/media-plans: the next version of the campaign's plan, drafted in the background. */
export const CreateMediaPlanRequest = z.object({
  campaignId: Id,
  /** The whole budget in minor units (cents). */
  totalBudgetMinor: z.int().min(1).max(MEDIA_PLAN_LIMITS.budgetMaxMinor),
  currency: MediaPlanCurrency,
  /** Markets, goal, limits: whatever the plan should take into account. */
  request: z.string().trim().max(MEDIA_PLAN_LIMITS.requestMax).optional(),
});
export type CreateMediaPlanRequest = z.infer<typeof CreateMediaPlanRequest>;

/** POST /v1/media-plans/:id/revise: not this plan; here is what to change in the next version. */
export const ReviseMediaPlanRequest = z.object({
  feedback: z.string().trim().min(1).max(MEDIA_PLAN_LIMITS.feedbackMax),
});
export type ReviseMediaPlanRequest = z.infer<typeof ReviseMediaPlanRequest>;

/* ─── Rules the server enforces and the screen repeats ──────────────────────────────────────── */

/** Starts every block of feedback that is appended to a request. */
export const MEDIA_PLAN_FEEDBACK_MARK = "Changes asked for after version";

/** The request a revision is drafted from: the original, then the feedback on the version it answers. */
export function requestWithFeedback(request: string, version: number, feedback: string): string {
  const base = request.trim();
  return `${base}${base ? "\n\n" : ""}${MEDIA_PLAN_FEEDBACK_MARK} ${version}:\n${feedback.trim()}`;
}

/** True when the request carries feedback on an earlier version. */
export function isRevisionRequest(request: string): boolean {
  return request.includes(MEDIA_PLAN_FEEDBACK_MARK);
}

/** A plan that failed or was replaced is not approved; a plan someone else asked for is. */
export function mediaPlanApprovalBlock(
  plan: Pick<MediaPlanDto, "status"> & { requestedBy: { id: string } | null },
  userId: string,
): string | null {
  if (plan.status !== "PROPOSED")
    return "Only a plan that is waiting for approval can be approved.";
  if (plan.requestedBy?.id === userId) {
    return "You asked for this plan, so someone else has to approve it.";
  }
  return null;
}

/** Plans that can still be answered with feedback. */
export function mediaPlanCanRevise(plan: Pick<MediaPlanDto, "status">): boolean {
  return plan.status === "PROPOSED";
}

/**
 * The ad accounts the client saved for the platforms in a plan: Instagram and Facebook run in the
 * Meta ad account, TikTok in its advertiser account. Ids only; nothing is called with them.
 */
export function applyAccountsFor(
  platforms: readonly Platform[],
  connections: ClientConnections,
): MediaPlanApplyAccount[] {
  const accounts: MediaPlanApplyAccount[] = [];
  for (const platform of platforms) {
    const accountId =
      platform === "TIKTOK" ? connections.tiktokAdvertiserId : connections.metaAdAccountId;
    if (!accountId) continue;
    accounts.push({
      platform,
      service: platform === "TIKTOK" ? "TikTok advertiser" : "Meta ad account",
      accountId,
    });
  }
  return accounts;
}

/* ─── Display ───────────────────────────────────────────────────────────────────────────────── */

/** "1.8%", "12.50 USD", "3 times" or "50,000", whatever the metric is counted in. */
export function formatKpiTarget(kpi: MediaKpi, currency: string): string {
  const { kind } = MEDIA_KPI[kpi.metric];
  if (kind === "percent") return `${kpi.target}%`;
  if (kind === "ratio") return `${kpi.target} times`;
  if (kind === "money") return formatMinor(Math.round(kpi.target * 100), currency);
  return kpi.target.toLocaleString("en-US");
}

/**
 * A budget's share of the whole: "40%", or "62.5%" when it isn't whole. Rounding each share to a
 * whole percent made 62.5% and 37.5% read as 63% and 38%, a column that added up to 101%.
 */
export function sharePercent(partMinor: number, totalMinor: number): string {
  if (totalMinor <= 0) return "0%";
  const tenths = Math.round((partMinor / totalMinor) * 1000) / 10;
  return `${Number.isInteger(tenths) ? tenths : tenths.toFixed(1)}%`;
}

/* ─── CSV export ────────────────────────────────────────────────────────────────────────────── */

export const MEDIA_PLAN_CSV_COLUMNS = [
  "Section",
  "Platform",
  "Item",
  "Budget",
  "Currency",
  "Start",
  "End",
  "Detail",
] as const;

/**
 * A text cell. A cell a spreadsheet would read as a formula (it starts with = + - @ or a control
 * character) gets a leading quote, so a plan can't run anything when it is opened.
 */
export function csvText(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

type CsvRow = Record<(typeof MEDIA_PLAN_CSV_COLUMNS)[number], string>;

function row(section: string, fields: Partial<CsvRow>): string[] {
  const cells: CsvRow = {
    Section: section,
    Platform: "",
    Item: "",
    Budget: "",
    Currency: "",
    Start: "",
    End: "",
    Detail: "",
    ...fields,
  };
  // The budget is a plain number, so a spreadsheet can add the column up.
  return MEDIA_PLAN_CSV_COLUMNS.map((column) =>
    column === "Budget" ? cells[column] : csvText(cells[column]),
  );
}

/**
 * The plan as CSV, one row per line item with a Section column (Plan, Platform, Audience, Boosted
 * post, Test, Ad copy, Assumption); amounts are plain numbers in the plan's currency. Lines end
 * with CRLF; a spreadsheet that needs a byte-order mark gets it from the download, not from here.
 */
export function mediaPlanCsv(
  plan: Pick<MediaPlanDto, "version" | "currency" | "totalBudgetMinor" | "summary"> & {
    plan: MediaPlanBody;
  },
): string {
  const { currency, plan: body } = plan;
  const money = (minor: number) => ({ Budget: plainMajor(minor), Currency: currency });
  const rows: string[][] = [
    row("Plan", {
      Item: `Version ${plan.version}: ${MEDIA_GOAL_LABEL[body.goal]}`,
      ...money(plan.totalBudgetMinor),
      Detail: `${body.objective} ${plan.summary}`.trim(),
    }),
  ];
  for (const entry of body.platforms) {
    const platform = PLATFORM_LABEL[entry.platform];
    rows.push(
      row("Platform", {
        Platform: platform,
        Item: `Target ${MEDIA_KPI[entry.kpi.metric].label}: ${formatKpiTarget(entry.kpi, currency)}`,
        ...money(entry.budgetMinor),
        Start: entry.flightStart,
        End: entry.flightEnd,
        Detail: `${entry.reason} Placements: ${entry.placements.join(", ")}.`,
      }),
    );
    for (const audience of entry.audiences) {
      rows.push(
        row("Audience", {
          Platform: platform,
          Item: audience.name,
          Detail: `${MEDIA_AUDIENCE_LABEL[audience.kind]}. ${audience.description}`,
        }),
      );
    }
  }
  for (const boost of body.boostedPosts) {
    rows.push(
      row("Boosted post", {
        Platform: PLATFORM_LABEL[boost.platform],
        Item: boost.postRef,
        ...money(boost.budgetMinor),
        Detail: boost.reason,
      }),
    );
  }
  for (const test of body.tests) {
    rows.push(
      row("Test", {
        Platform: PLATFORM_LABEL[test.platform],
        Item: test.name,
        ...money(test.budgetMinor),
        Detail: `${test.hypothesis} Change: ${test.variable}. Versions: ${test.variants.join(" / ")}. Decided by: ${test.successMeasure}`,
      }),
    );
  }
  for (const copy of body.adCopy) {
    copy.variants.forEach((variant, index) =>
      rows.push(
        row("Ad copy", {
          Platform: PLATFORM_LABEL[copy.platform],
          Item: `${copy.postRef} option ${index + 1}`,
          Detail: `${variant.headline} | ${variant.primaryText} | ${variant.callToAction}`,
        }),
      ),
    );
  }
  for (const assumption of body.assumptions) rows.push(row("Assumption", { Detail: assumption }));

  return [MEDIA_PLAN_CSV_COLUMNS.map(csvText), ...rows]
    .map((cells) => cells.join(","))
    .join("\r\n");
}
