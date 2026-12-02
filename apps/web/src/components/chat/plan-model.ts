import { t } from "@/i18n";
import { Platform, type PlannedPost, type PostType, type TaskGraphDto } from "@enmo/shared";
import { PLATFORM_LABEL } from "@/i18n/shared";
import { formatCalendarDay, formatCalendarRange } from "@/components/post/format";

/*
 * The plan as a checklist (UI revision R13): what gets delivered on each platform, what comes out
 * of it, and when it posts, week by week. Pure, so it is unit-tested.
 */

/** A plan's status as a badge, wherever a plan is shown. */
export const PLAN_STATUS_BADGE: Readonly<
  Record<TaskGraphDto["status"], { label: string; tone: "muted" | "neutral" | "positive" }>
> = {
  PROPOSED: { label: t("Awaiting approval"), tone: "neutral" },
  APPROVED: { label: t("Approved"), tone: "positive" },
  COMPLETED: { label: t("Completed"), tone: "positive" },
  SUPERSEDED: { label: t("Superseded"), tone: "muted" },
  REJECTED: { label: t("Rejected"), tone: "muted" },
};

const TYPE_NOUN: Readonly<Record<PostType, readonly [string, string]>> = {
  REEL: ["reel", "reels"],
  TIKTOK: [t("TikTok video"), t("TikTok videos")],
  CAROUSEL: ["carousel", "carousels"],
  STATIC: [t("static post"), t("static posts")],
  STORY: ["story", "stories"],
};

/** The order types are listed in: video first, then the stills. */
const TYPE_ORDER: readonly PostType[] = ["REEL", "TIKTOK", "CAROUSEL", "STATIC", "STORY"];

const VIDEO: ReadonlySet<PostType> = new Set(["REEL", "TIKTOK"]);

/** Whether a post of this type is a video (a reel or a TikTok video). */
export function isVideoPost(type: PostType): boolean {
  return VIDEO.has(type);
}

function counted(count: number, [one, many]: readonly [string, string]): string {
  return `${count} ${count === 1 ? one : many}`;
}

function listed(parts: readonly string[]): string {
  if (parts.length <= 1) return parts.join("");
  return t("{parts} and {at}", { parts: parts.slice(0, -1).join(", "), at: parts.at(-1) });
}

export interface Deliverable {
  platform: Platform;
  label: string;
  /** "4 reels, 2 carousels and 1 story" */
  items: string;
  count: number;
}

/** What each platform gets, in the app's platform order; a post on two platforms counts on both. */
export function deliverables(
  posts: readonly Pick<PlannedPost, "type" | "platforms">[],
): Deliverable[] {
  return Platform.options.flatMap((platform) => {
    const mine = posts.filter((post) => post.platforms.includes(platform));
    if (mine.length === 0) return [];
    const parts = TYPE_ORDER.flatMap((type) => {
      const count = mine.filter((post) => post.type === type).length;
      return count > 0 ? [counted(count, TYPE_NOUN[type])] : [];
    });
    return [
      { platform, label: PLATFORM_LABEL[platform], items: listed(parts), count: mine.length },
    ];
  });
}

/**
 * "4 videos and 2 image posts": what the posts are, counted by kind. `videoNoun` words a post
 * planned as video where a finished video can't be promised ("post planned as video").
 */
export function outputMix(
  posts: readonly Pick<PlannedPost, "type">[],
  videoNoun: readonly [string, string] = ["video", "videos"],
): string {
  const videos = posts.filter((post) => VIDEO.has(post.type)).length;
  const stories = posts.filter((post) => post.type === "STORY").length;
  const images = posts.length - videos - stories;
  const parts = [
    videos > 0 ? counted(videos, videoNoun) : null,
    images > 0 ? counted(images, [t("image post"), t("image posts")]) : null,
    stories > 0 ? counted(stories, ["story", "stories"]) : null,
  ].filter((part): part is string => part !== null);
  return listed(parts);
}

/** "6 posts: 4 videos and 2 image posts, written for each platform and cut to its formats." */
export function expectedOutput(posts: readonly Pick<PlannedPost, "type">[]): string {
  return t(
    "{counted}: {outputMix}, with captions written for each platform and every visual cut to the formats it runs in.",
    { counted: counted(posts.length, ["post", "posts"]), outputMix: outputMix(posts) },
  );
}

export interface TimelineWeek {
  /** The Monday the week starts on, YYYY-MM-DD. */
  monday: string;
  /** "Week of 2 Mar" */
  label: string;
  count: number;
}

export interface Timeline {
  /** "2 Mar – 29 Mar 2027", or null without posts. */
  range: string | null;
  weeks: TimelineWeek[];
}

function mondayOf(isoDate: string): string {
  const day = new Date(`${isoDate}T00:00:00Z`);
  const offset = (day.getUTCDay() + 6) % 7;
  day.setUTCDate(day.getUTCDate() - offset);
  return day.toISOString().slice(0, 10);
}

/** When the posts go out: the whole window, then how many fall in each week (Monday first). */
export function postingTimeline(posts: readonly Pick<PlannedPost, "targetDate">[]): Timeline {
  if (posts.length === 0) return { range: null, weeks: [] };
  const dates = posts.map((post) => post.targetDate).sort();
  const counts = new Map<string, number>();
  for (const date of dates) {
    const monday = mondayOf(date);
    counts.set(monday, (counts.get(monday) ?? 0) + 1);
  }
  return {
    range: formatCalendarRange(dates[0]!, dates.at(-1)!),
    weeks: [...counts].map(([monday, count]) => ({
      monday,
      label: t("Week of {calendarDay}", { calendarDay: formatCalendarDay(monday) }),
      count,
    })),
  };
}
