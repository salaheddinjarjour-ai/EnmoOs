import { z } from "zod";
import { compileBannedWords } from "../banned-words";
import { IsoDate } from "../dto/common";
import { Platform } from "../enums";
import { BrandContext, Brief, PostContext, PostRef } from "./common";
import type { Issue } from "./issues";

/*
 * MEDIA_BUYER.plan contract (Phase 2, unit H). The Media Buyer reads a campaign's brief, the
 * client's discovery answers and profile, the planned posts and the teammate's request, and drafts
 * the paid-media plan: the budget split by platform with the reason, audiences, placements, flight
 * dates, a KPI per platform, which posts to put money behind, a test matrix and the ad copy for
 * those posts. It is advice: a manager approves it and a person applies it by hand in the ad
 * accounts. Nothing here talks to an ad platform.
 *
 * The model proposes and explains; code checks every number (validateMediaPlan): the platform
 * budgets add up to the budget to the cent, nothing is zero or negative, dates fall inside the
 * campaign window, platforms are ones the client has enabled. Money is whole minor units (cents).
 * Output follows the structured-output rules in ./common.ts.
 */

export const MEDIA_PLAN_LIMITS = {
  /** Largest budget, in minor units: Prisma stores it in a 32-bit column. */
  budgetMaxMinor: 1_000_000_000,
  requestMax: 2000,
  feedbackMax: 1500,
  /** The request as stored, with the feedback of every version appended. */
  storedRequestMax: 10_000,
  summaryMax: 900,
  audiencesMax: 4,
  placementsMax: 6,
  boostedMax: 12,
  testsMax: 6,
  testVariantsMax: 4,
  copyVariantsMax: 3,
  assumptionsMax: 6,
  /** What fits on screen before an ad platform cuts it off. */
  headlineMax: 40,
  primaryTextMax: 125,
  callToActionMax: 30,
} as const;

/** Currencies written with two decimals, so "to the cent" means the same everywhere. */
export const MEDIA_PLAN_CURRENCIES = [
  "USD",
  "EUR",
  "GBP",
  "AED",
  "SAR",
  "QAR",
  "EGP",
  "CAD",
  "AUD",
] as const;
export const MediaPlanCurrency = z.enum(MEDIA_PLAN_CURRENCIES);
export type MediaPlanCurrency = z.infer<typeof MediaPlanCurrency>;

export const MediaGoal = z.enum(["AWARENESS", "TRAFFIC", "ENGAGEMENT", "LEADS", "SALES"]);
export type MediaGoal = z.infer<typeof MediaGoal>;

export const MEDIA_GOAL_LABEL: Readonly<Record<MediaGoal, string>> = {
  AWARENESS: "Awareness",
  TRAFFIC: "Traffic",
  ENGAGEMENT: "Engagement",
  LEADS: "Leads",
  SALES: "Sales",
};

export const MediaKpiMetric = z.enum([
  "REACH",
  "IMPRESSIONS",
  "VIDEO_VIEWS",
  "LINK_CLICKS",
  "ENGAGEMENTS",
  "LEADS",
  "PURCHASES",
  "CTR",
  "CPM",
  "CPC",
  "CPA",
  "ROAS",
]);
export type MediaKpiMetric = z.infer<typeof MediaKpiMetric>;

/** What a KPI target means: a count, a percentage, an amount in the plan's currency, or a multiple. */
export type MediaKpiKind = "count" | "percent" | "money" | "ratio";

export const MEDIA_KPI: Readonly<Record<MediaKpiMetric, { label: string; kind: MediaKpiKind }>> = {
  REACH: { label: "Reach", kind: "count" },
  IMPRESSIONS: { label: "Impressions", kind: "count" },
  VIDEO_VIEWS: { label: "Video views", kind: "count" },
  LINK_CLICKS: { label: "Link clicks", kind: "count" },
  ENGAGEMENTS: { label: "Engagements", kind: "count" },
  LEADS: { label: "Leads", kind: "count" },
  PURCHASES: { label: "Purchases", kind: "count" },
  CTR: { label: "Click-through rate (%)", kind: "percent" },
  CPM: { label: "Cost per 1,000 impressions", kind: "money" },
  CPC: { label: "Cost per click", kind: "money" },
  CPA: { label: "Cost per result", kind: "money" },
  ROAS: { label: "Return on ad spend (times)", kind: "ratio" },
};

export const MediaAudienceKind = z.enum(["BROAD", "INTEREST", "LOOKALIKE", "RETARGETING"]);
export type MediaAudienceKind = z.infer<typeof MediaAudienceKind>;

export const MEDIA_AUDIENCE_LABEL: Readonly<Record<MediaAudienceKind, string>> = {
  BROAD: "Broad",
  INTEREST: "Interest",
  LOOKALIKE: "Lookalike",
  RETARGETING: "Retargeting",
};

/* ─── Money ─────────────────────────────────────────────────────────────────────────────────── */

/** 123456 → "1,234.56 USD". Fixed locale, so the same text shows on the server and the screen. */
export function formatMinor(minor: number, currency: string): string {
  const major = (minor / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${major} ${currency}`;
}

/** 123456 → "1234.56": a plain number a spreadsheet can add up. */
export function plainMajor(minor: number): string {
  return (minor / 100).toFixed(2);
}

/* ─── Output ────────────────────────────────────────────────────────────────────────────────── */

export const MediaAudience = z.object({
  /** "Women 25 to 40 in Riyadh who follow home-organising accounts". */
  name: z.string().min(1),
  kind: MediaAudienceKind,
  /** Who they are and why they should care, from the brief and the discovery answers. */
  description: z.string().min(1),
});
export type MediaAudience = z.infer<typeof MediaAudience>;

export const MediaKpi = z.object({
  metric: MediaKpiMetric,
  /** In the metric's own unit (MEDIA_KPI): a count, a percentage, an amount in the plan's currency or a multiple. */
  target: z.number(),
});
export type MediaKpi = z.infer<typeof MediaKpi>;

export const MediaPlatformPlan = z.object({
  platform: Platform,
  /** This platform's share of the budget, in minor units. */
  budgetMinor: z.int(),
  /** Why this much goes here. */
  reason: z.string().min(1),
  audiences: z.array(MediaAudience).min(1).max(MEDIA_PLAN_LIMITS.audiencesMax),
  /** "Instagram Reels", "Facebook Feed", "TikTok For You". */
  placements: z.array(z.string().min(1)).min(1).max(MEDIA_PLAN_LIMITS.placementsMax),
  flightStart: IsoDate,
  flightEnd: IsoDate,
  kpi: MediaKpi,
});
export type MediaPlatformPlan = z.infer<typeof MediaPlatformPlan>;

export const MediaBoostedPost = z.object({
  postRef: PostRef,
  platform: Platform,
  budgetMinor: z.int(),
  reason: z.string().min(1),
});
export type MediaBoostedPost = z.infer<typeof MediaBoostedPost>;

export const MediaTest = z.object({
  name: z.string().min(1),
  platform: Platform,
  hypothesis: z.string().min(1),
  /** The one thing that differs between the variants. */
  variable: z.string().min(1),
  variants: z.array(z.string().min(1)).min(2).max(MEDIA_PLAN_LIMITS.testVariantsMax),
  budgetMinor: z.int(),
  /** What result decides it, and how long to wait. */
  successMeasure: z.string().min(1),
});
export type MediaTest = z.infer<typeof MediaTest>;

export const MediaAdCopyVariant = z.object({
  headline: z.string().min(1),
  primaryText: z.string().min(1),
  callToAction: z.string().min(1),
});
export type MediaAdCopyVariant = z.infer<typeof MediaAdCopyVariant>;

export const MediaAdCopy = z.object({
  postRef: PostRef,
  platform: Platform,
  variants: z.array(MediaAdCopyVariant).min(1).max(MEDIA_PLAN_LIMITS.copyVariantsMax),
});
export type MediaAdCopy = z.infer<typeof MediaAdCopy>;

/** What is stored on MediaPlan.plan. */
export const MediaPlanBody = z.object({
  goal: MediaGoal,
  /** What the money is for, in a sentence or two. */
  objective: z.string().min(1),
  platforms: z.array(MediaPlatformPlan).min(1).max(Platform.options.length),
  boostedPosts: z.array(MediaBoostedPost).max(MEDIA_PLAN_LIMITS.boostedMax),
  tests: z.array(MediaTest).max(MEDIA_PLAN_LIMITS.testsMax),
  adCopy: z.array(MediaAdCopy).max(MEDIA_PLAN_LIMITS.boostedMax),
  /** What the plan took for granted because the brief or the request did not say. */
  assumptions: z.array(z.string().min(1)).max(MEDIA_PLAN_LIMITS.assumptionsMax),
});
export type MediaPlanBody = z.infer<typeof MediaPlanBody>;

export const MediaPlanOutput = MediaPlanBody.extend({
  /** What the manager reads first: the split in a few plain sentences. Stored on MediaPlan.summary. */
  summary: z.string().min(1),
});
export type MediaPlanOutput = z.infer<typeof MediaPlanOutput>;

/* ─── Input ─────────────────────────────────────────────────────────────────────────────────── */

export const MediaPlanInput = z.object({
  brand: BrandContext,
  brief: Brief,
  posts: z.array(PostContext),
  /** The whole budget in minor units. */
  totalBudgetMinor: z.int(),
  currency: z.string(),
  /** What the teammate asked for, with the feedback on earlier versions appended. */
  request: z.string(),
  version: z.int(),
  /** The version this one answers, when feedback asked for another; null for a first plan. */
  previous: MediaPlanBody.nullable(),
});
export type MediaPlanInput = z.infer<typeof MediaPlanInput>;

/* ─── Validation ────────────────────────────────────────────────────────────────────────────── */

function pairKey(postRef: string, platform: string): string {
  return `${postRef}/${platform}`;
}

/**
 * MEDIA_BUYER.plan business rules; [] when the plan can be shown. The platform budgets add up to
 * the budget to the cent, every amount is above zero, platforms are enabled for the client, every
 * flight sits inside the campaign window, boosted posts exist and are published on the platform
 * they are boosted on, what a platform spends on boosts and tests fits its budget, ad copy is for
 * the boosted posts and fits the platforms' limits, and no banned word appears.
 */
export function validateMediaPlan(input: MediaPlanInput, output: MediaPlanOutput): Issue[] {
  const issues: Issue[] = [];
  const { currency } = input;
  const window = input.brief.window;
  const enabled = new Set<string>(input.brand.platforms);
  const posts = new Map(input.posts.map((post) => [post.ref, post]));

  const planned = new Map<string, MediaPlatformPlan>();
  output.platforms.forEach((entry, index) => {
    const at = `platforms[${index}]`;
    if (planned.has(entry.platform)) {
      issues.push({ path: `${at}.platform`, message: `${entry.platform} is planned twice.` });
    }
    planned.set(entry.platform, entry);
    if (!enabled.has(entry.platform)) {
      issues.push({
        path: `${at}.platform`,
        message: `${entry.platform} is not enabled for this client; use only: ${[...enabled].join(", ") || "none"}.`,
      });
    }
    if (entry.budgetMinor <= 0) {
      issues.push({
        path: `${at}.budgetMinor`,
        message: "Is zero or negative; give every platform you list a positive amount.",
      });
    }
    if (entry.flightStart > entry.flightEnd) {
      issues.push({
        path: `${at}.flightEnd`,
        message: `The flight ends (${entry.flightEnd}) before it starts (${entry.flightStart}).`,
      });
    }
    if (entry.flightStart < window.start || entry.flightEnd > window.end) {
      issues.push({
        path: `${at}.flightStart`,
        message: `The flight ${entry.flightStart} to ${entry.flightEnd} is outside the campaign window ${window.start} to ${window.end}.`,
      });
    }
    const { target, metric } = entry.kpi;
    if (!Number.isFinite(target) || target <= 0) {
      issues.push({ path: `${at}.kpi.target`, message: "The target must be above zero." });
    } else if (MEDIA_KPI[metric].kind === "percent" && target > 100) {
      issues.push({
        path: `${at}.kpi.target`,
        message: "A percentage target cannot be above 100.",
      });
    }
  });

  const sum = output.platforms.reduce((total, entry) => total + entry.budgetMinor, 0);
  if (sum !== input.totalBudgetMinor) {
    issues.push({
      path: "platforms",
      message: `The platform budgets add up to ${formatMinor(sum, currency)} but the budget is ${formatMinor(input.totalBudgetMinor, currency)}. They must add up to exactly the budget (difference ${formatMinor(Math.abs(input.totalBudgetMinor - sum), currency)}).`,
    });
  }

  // What each platform spends on boosts and tests, against what it was given.
  const committed = new Map<string, number>();
  const spend = (platform: string, minor: number) =>
    committed.set(platform, (committed.get(platform) ?? 0) + minor);

  const boosted = new Set<string>();
  output.boostedPosts.forEach((boost, index) => {
    const at = `boostedPosts[${index}]`;
    const key = pairKey(boost.postRef, boost.platform);
    const post = posts.get(boost.postRef);
    if (boosted.has(key)) {
      issues.push({ path: at, message: `${boost.postRef} is boosted twice on ${boost.platform}.` });
    }
    boosted.add(key);
    if (!post) {
      issues.push({
        path: `${at}.postRef`,
        message: `${boost.postRef} is not a post of this campaign.`,
      });
    } else if (!post.platforms.includes(boost.platform)) {
      issues.push({
        path: `${at}.platform`,
        message: `${boost.postRef} is not published on ${boost.platform}.`,
      });
    }
    const flight = planned.get(boost.platform);
    if (!flight) {
      issues.push({
        path: `${at}.platform`,
        message: `${boost.platform} has no budget in the split, so a post cannot be boosted there.`,
      });
    } else if (post && post.targetDate > flight.flightEnd) {
      issues.push({
        path: `${at}.postRef`,
        message: `${boost.postRef} goes out on ${post.targetDate}, after the ${boost.platform} flight ends (${flight.flightEnd}).`,
      });
    }
    if (boost.budgetMinor <= 0) {
      issues.push({ path: `${at}.budgetMinor`, message: "Is zero or negative." });
    } else spend(boost.platform, boost.budgetMinor);
  });

  output.tests.forEach((test, index) => {
    const at = `tests[${index}]`;
    if (!planned.has(test.platform)) {
      issues.push({
        path: `${at}.platform`,
        message: `${test.platform} has no budget in the split, so a test cannot run there.`,
      });
    }
    if (test.budgetMinor <= 0) {
      issues.push({ path: `${at}.budgetMinor`, message: "Is zero or negative." });
    } else spend(test.platform, test.budgetMinor);
  });

  for (const [platform, used] of committed) {
    const entry = planned.get(platform);
    if (entry && used > entry.budgetMinor) {
      issues.push({
        path: "boostedPosts",
        message: `Boosts and tests on ${platform} come to ${formatMinor(used, currency)}, more than its budget of ${formatMinor(entry.budgetMinor, currency)}.`,
      });
    }
  }

  const copied = new Set<string>();
  output.adCopy.forEach((copy, index) => {
    const at = `adCopy[${index}]`;
    const key = pairKey(copy.postRef, copy.platform);
    if (copied.has(key)) {
      issues.push({
        path: at,
        message: `Ad copy for ${copy.postRef} on ${copy.platform} is listed twice.`,
      });
    }
    copied.add(key);
    if (!boosted.has(key)) {
      issues.push({
        path: at,
        message: `${copy.postRef} is not boosted on ${copy.platform}; write ad copy only for boosted posts.`,
      });
    }
    copy.variants.forEach((variant, v) => {
      const limits = [
        ["headline", variant.headline, MEDIA_PLAN_LIMITS.headlineMax],
        ["primaryText", variant.primaryText, MEDIA_PLAN_LIMITS.primaryTextMax],
        ["callToAction", variant.callToAction, MEDIA_PLAN_LIMITS.callToActionMax],
      ] as const;
      for (const [field, text, max] of limits) {
        if (text.length > max) {
          issues.push({
            path: `${at}.variants[${v}].${field}`,
            message: `Is ${text.length} characters; keep it under ${max}.`,
          });
        }
      }
    });
  });
  for (const key of boosted) {
    if (!copied.has(key)) {
      const [postRef, platform] = key.split("/");
      issues.push({
        path: "adCopy",
        message: `${postRef} is boosted on ${platform} but has no ad copy.`,
      });
    }
  }

  if (output.summary.length > MEDIA_PLAN_LIMITS.summaryMax) {
    issues.push({
      path: "summary",
      message: `Is ${output.summary.length} characters; keep it under ${MEDIA_PLAN_LIMITS.summaryMax}.`,
    });
  }

  for (const hit of compileBannedWords(input.brand.bannedWords).scan(output)) {
    const as = hit.match.toLowerCase() === hit.term.toLowerCase() ? "" : ` (as "${hit.match}")`;
    issues.push({
      path: hit.path,
      message: `Uses the banned word "${hit.term}"${as}. Rewrite without it.`,
    });
  }
  return issues;
}
