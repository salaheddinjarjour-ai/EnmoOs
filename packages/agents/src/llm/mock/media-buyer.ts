import {
  MEDIA_GOAL_LABEL,
  MEDIA_PLAN_FEEDBACK_MARK,
  PLATFORM_LABEL,
  compileBannedWords,
  formatMinor,
  type MediaAdCopy,
  type MediaBoostedPost,
  type MediaGoal,
  type MediaKpi,
  type MediaPlanInput,
  type MediaPlanOutput,
  type MediaPlatformPlan,
  type MediaTest,
  type Platform,
} from "@enmo/shared";
import { clip, joinList, scrubBannedWords, sentence } from "./text";

/*
 * media_buyer.plan for MockLlm: a sensible, deterministic plan written from the brief alone (no
 * model), so tests and the local demo show a real-looking plan without a key. The split always
 * adds up to the budget to the cent, flights are the campaign window, and boosts and tests fit
 * their platform's budget, so it passes the same checks a real reply faces. A later version
 * rotates the weights, so a revision visibly differs from the plan it answers.
 */

/** Who gets most of the money, in the order the client's platforms are listed. */
const WEIGHTS = [50, 30, 20] as const;
const TEST_SHARE = 0.15;
const BOOST_SHARE = 0.4;
const MAX_BOOSTS = 3;
const MAX_BOOSTS_PER_PLATFORM = 2;

const PLACEMENTS: Readonly<Record<Platform, string[]>> = {
  INSTAGRAM: ["Instagram Reels", "Instagram Feed", "Instagram Stories"],
  FACEBOOK: ["Facebook Feed", "Facebook Reels"],
  TIKTOK: ["TikTok For You feed"],
};

/** The same campaign and version, however often it is drafted. */
export function mediaPlanSubject(input: MediaPlanInput): unknown {
  return [input.brand.clientId, input.brief.title, input.totalBudgetMinor, input.version];
}

/** Splits `total` by `weights` in whole units; the left-over units go to the first shares. */
export function splitMinor(total: number, weights: readonly number[]): number[] {
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  const shares = weights.map((weight) => Math.floor((total * weight) / weightSum));
  let rest = total - shares.reduce((sum, share) => sum + share, 0);
  for (let i = 0; rest > 0; i = (i + 1) % shares.length, rest--) shares[i] = (shares[i] ?? 0) + 1;
  return shares;
}

function goalOf(input: MediaPlanInput): MediaGoal {
  const text = `${input.brief.objective} ${input.request}`.toLowerCase();
  if (/\b(leads?|sign.?ups?|book(ing)?s?|enquir\w+|inquir\w+)\b/.test(text)) return "LEADS";
  if (/\b(sales?|sell|buy|purchase|orders?|shop)\b/.test(text)) return "SALES";
  if (/\b(traffic|visits?|website|clicks?)\b/.test(text)) return "TRAFFIC";
  if (/\b(engag\w+|comments?|community)\b/.test(text)) return "ENGAGEMENT";
  return "AWARENESS";
}

/** A planning target from the platform's budget and a typical cost; the plan says so. */
function kpiFor(goal: MediaGoal, budgetMinor: number): MediaKpi {
  const major = budgetMinor / 100;
  const rounded = (value: number, step: number) => Math.max(step, Math.round(value / step) * step);
  switch (goal) {
    case "AWARENESS":
      return { metric: "REACH", target: rounded((major / 6) * 1000 * 0.7, 100) };
    case "TRAFFIC":
      return { metric: "LINK_CLICKS", target: rounded(major / 0.6, 10) };
    case "ENGAGEMENT":
      return { metric: "ENGAGEMENTS", target: rounded(major / 0.15, 10) };
    case "LEADS":
      return { metric: "LEADS", target: rounded(major / 8, 1) };
    case "SALES":
      return { metric: "ROAS", target: 3 };
  }
}

/** How many of the client's platforms get money: all, unless the budget is too small to split. */
function splitFor(input: MediaPlanInput, platforms: readonly Platform[]) {
  const rotation = (input.version - 1) % Math.max(1, platforms.length);
  for (let count = platforms.length; count >= 1; count--) {
    const chosen = platforms.slice(0, count);
    const weights = chosen.map((_, i) => WEIGHTS[(i + rotation) % WEIGHTS.length] ?? 1);
    const shares = splitMinor(input.totalBudgetMinor, weights);
    if (shares.every((share) => share > 0)) return { chosen, shares };
  }
  return { chosen: platforms.slice(0, 1), shares: [input.totalBudgetMinor] };
}

/** The Media Buyer's plan for the campaign. */
export function mockMediaPlan(input: MediaPlanInput): MediaPlanOutput {
  const { brief, brand, currency } = input;
  const goal = goalOf(input);
  const enabled = brand.platforms.filter((platform) => brief.platforms.includes(platform));
  const candidates = enabled.length > 0 ? enabled : brand.platforms;
  const { chosen, shares } = splitFor(input, candidates.length > 0 ? candidates : brief.platforms);
  const audience = brief.audience?.trim() ?? "";

  const platforms: MediaPlatformPlan[] = chosen.map((platform, index) => {
    const budgetMinor = shares[index] ?? 0;
    return {
      platform,
      budgetMinor,
      reason:
        index === 0
          ? `${PLATFORM_LABEL[platform]} gets the largest share because it is where this campaign's posts are strongest.`
          : `${PLATFORM_LABEL[platform]} gets a smaller share to reach people the first platform does not.`,
      audiences: [
        {
          name: audience ? clip(audience, 70) : `People who might buy from ${brand.name}`,
          kind: "BROAD",
          description: audience
            ? sentence(audience)
            : "Adults in the client's market. The brief names no audience, so start broad and narrow it after the first week.",
        },
        {
          name: `People who already watched ${brand.name}`,
          kind: "RETARGETING",
          description:
            "Anyone who watched at least half of a video or opened the page in the last 30 days.",
        },
      ],
      placements: PLACEMENTS[platform],
      flightStart: brief.window.start,
      flightEnd: brief.window.end,
      kpi: kpiFor(goal, budgetMinor),
    };
  });
  const budgetOf = new Map(platforms.map((entry) => [entry.platform, entry.budgetMinor]));

  // Posts inside the window, video first, then by date: the first few get money.
  const eligible = input.posts
    .filter((post) => post.targetDate >= brief.window.start && post.targetDate <= brief.window.end)
    .sort(
      (a, b) =>
        Number(b.type === "REEL" || b.type === "TIKTOK") -
          Number(a.type === "REEL" || a.type === "TIKTOK") ||
        a.targetDate.localeCompare(b.targetDate) ||
        a.ref.localeCompare(b.ref),
    )
    .slice(0, MAX_BOOSTS);
  const perPlatform = new Map<Platform, number>();
  const picks: { postRef: string; platform: Platform; angle: string; hook: string | null }[] = [];
  for (const post of eligible) {
    for (const platform of post.platforms) {
      const used = perPlatform.get(platform) ?? 0;
      if (!budgetOf.has(platform) || used >= MAX_BOOSTS_PER_PLATFORM) continue;
      perPlatform.set(platform, used + 1);
      picks.push({ postRef: post.ref, platform, angle: post.angle, hook: post.hook });
    }
  }
  const boostedPosts: MediaBoostedPost[] = [];
  for (const pick of picks) {
    const platformBudget = budgetOf.get(pick.platform) ?? 0;
    const each = Math.floor((platformBudget * BOOST_SHARE) / (perPlatform.get(pick.platform) ?? 1));
    if (each < 1) continue;
    boostedPosts.push({
      postRef: pick.postRef,
      platform: pick.platform,
      budgetMinor: each,
      reason: pick.angle.trim()
        ? `Its angle, "${clip(pick.angle.trim(), 60)}", fits the ${MEDIA_GOAL_LABEL[goal].toLowerCase()} goal.`
        : `It goes out inside the campaign window and fits the ${MEDIA_GOAL_LABEL[goal].toLowerCase()} goal.`,
    });
  }

  const tests: MediaTest[] = [];
  platforms.forEach((entry, index) => {
    const budgetMinor = Math.floor(entry.budgetMinor * TEST_SHARE);
    if (budgetMinor < 1) return;
    tests.push(
      index === 0
        ? {
            name: "Opening hook",
            platform: entry.platform,
            hypothesis:
              "A post that opens on the product holds attention better than one that opens on a person.",
            variable: "The first three seconds",
            variants: ["Opens on the product", "Opens on a person"],
            budgetMinor,
            successMeasure:
              "The lower cost per result after about three days at the same spend. Keep the winner and stop the other.",
          }
        : {
            name: "Call to action",
            platform: entry.platform,
            hypothesis: "A direct call to action brings more results than a soft one.",
            variable: "The call to action button",
            variants: ["Learn more", "Shop now"],
            budgetMinor,
            successMeasure:
              "The higher click-through rate after about three days at the same spend.",
          },
    );
  });

  const adCopy: MediaAdCopy[] = boostedPosts.map((boost) => {
    const pick = picks.find((p) => p.postRef === boost.postRef && p.platform === boost.platform);
    const angle = pick?.angle.trim() || brief.objective;
    return {
      postRef: boost.postRef,
      platform: boost.platform,
      variants: [
        {
          headline: clip(pick?.hook?.trim() || angle, 40),
          primaryText: clip(sentence(angle), 125),
          callToAction: "Learn more",
        },
        {
          headline: clip(brief.title, 40),
          primaryText: clip(sentence(brief.objective), 125),
          callToAction: goal === "SALES" ? "Shop now" : "Find out more",
        },
      ],
    };
  });

  const feedback = input.request.includes(MEDIA_PLAN_FEEDBACK_MARK)
    ? input.request
        .split(MEDIA_PLAN_FEEDBACK_MARK)
        .pop()
        ?.replace(/^[^:]*:/, "")
        .trim()
    : null;
  const assumptions = [
    "Targets are planning figures from typical costs in this market. Check them after the first week and adjust.",
    "The brief gives no daily cap, so each flight covers the whole campaign window.",
    ...(feedback ? [`Feedback applied: "${clip(feedback, 140)}"`] : []),
  ];

  const split = joinList(
    platforms.map(
      (entry) => `${formatMinor(entry.budgetMinor, currency)} on ${PLATFORM_LABEL[entry.platform]}`,
    ),
  );
  const output: MediaPlanOutput = {
    summary: `${formatMinor(input.totalBudgetMinor, currency)} for ${brand.name}: ${split}. Flights run ${brief.window.start} to ${brief.window.end}. ${boostedPosts.length} boosted ${boostedPosts.length === 1 ? "post" : "posts"} and ${tests.length} ${tests.length === 1 ? "test" : "tests"} use part of each platform's budget; the rest is held for what performs. A person sets this up by hand in the ad accounts.`,
    goal,
    objective: sentence(`${MEDIA_GOAL_LABEL[goal]}: ${clip(brief.objective.trim(), 160)}`),
    platforms,
    boostedPosts,
    tests,
    adCopy,
    assumptions,
  };
  return scrubBannedWords(output, compileBannedWords(brand.bannedWords), [
    "platform",
    "postRef",
    "kind",
    "goal",
    "metric",
  ]);
}

/** What MockLlm "thought" while planning it, for the activity drawer. */
export function narrateMediaPlan(input: MediaPlanInput, output: object): string {
  const plan = output as Partial<MediaPlanOutput>;
  const platforms = (plan.platforms ?? []).map((entry) => PLATFORM_LABEL[entry.platform]);
  return [
    `Planning ${formatMinor(input.totalBudgetMinor, input.currency)} for ${input.brand.name}, campaign window ${input.brief.window.start} to ${input.brief.window.end}.`,
    platforms.length > 0
      ? `Splitting it across ${joinList(platforms)}. The parts have to add up to the budget exactly, so I will check the sum.`
      : "",
    `${(plan.boostedPosts ?? []).length} posts to boost and ${(plan.tests ?? []).length} tests.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}
