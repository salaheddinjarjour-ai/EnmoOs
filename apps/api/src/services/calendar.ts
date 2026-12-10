import type { DbClient, Prisma } from "@enmo/db";
import {
  AssetParams,
  calendarGhostId,
  compareShotPosition,
  Platform,
  SlotSource,
  variantFormat,
  type CalendarGhostItem,
  type CalendarItemDto,
  type CalendarJobItem,
  type CalendarProposalItem,
  type CalendarQuery,
  type CalendarResponse,
  type PublishStatus,
  type ShotPosition,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { calendarDay, DAY_MS } from "../lib/clock";
import { notFound } from "../lib/errors";
import { parseStored } from "../lib/stored";
import { dateFromIsoDate, isoDate } from "../orchestrator/context";
import { refNumber } from "../orchestrator/progress";
import { ANYONE, withinScope, type Viewer } from "./client-access";

/*
 * The calendar read model (DESIGN §E "calendar", §G MonthGrid). Each client's items sit on its own
 * calendar days: a job on the client-local day of its scheduledFor, a suggested time waiting for
 * approval (milestone 7) on the client-local day of its slotStart, a ghost (a planned post's
 * platform with no job and no suggested time yet) on the post's targetDate. A CANCELLED job doesn't
 * hold its day: the platform shows as a ghost again, since nothing will go out unless it is
 * scheduled anew.
 *
 * Prisma reads each level of an include with its own query, one after another, and the live
 * database is a round trip of tens of milliseconds away. So the five reads (the clients, the jobs,
 * the suggested times, the planned posts, the takes) don't wait on each other, and none goes deeper
 * than three levels: the clients' names and zones are read once, not under every post, and the
 * takes are found by the same filters as the posts instead of by the ids the other reads return.
 */

/** Jobs that are (or were) really going out; a cancelled one leaves its platform unscheduled. */
const CALENDAR_JOB_STATUSES: readonly PublishStatus[] = [
  "SCHEDULED",
  "QUEUED",
  "PUBLISHING",
  "PUBLISHED",
  "FAILED",
];

/** The post fields every calendar item is labelled from (its client's from clientsOf). */
const POST_LABEL_SELECT = {
  id: true,
  ref: true,
  type: true,
  hook: true,
  angle: true,
  campaignId: true,
  clientId: true,
} as const satisfies Prisma.PostSelect;

type LabelledPost = Prisma.PostGetPayload<{ select: typeof POST_LABEL_SELECT }>;

interface CalendarClient {
  name: string;
  timezone: string;
}

function titleOf(post: Pick<LabelledPost, "hook" | "angle" | "ref">): string {
  return post.hook?.trim() || post.angle?.trim() || post.ref;
}

function baseOf(
  post: LabelledPost,
  client: CalendarClient,
  platform: Platform,
  date: string,
  thumbUrl: string | null,
) {
  return {
    postId: post.id,
    campaignId: post.campaignId,
    clientId: post.clientId,
    clientName: client.name,
    platform,
    postType: post.type,
    date,
    timezone: client.timezone,
    title: titleOf(post),
    thumbUrl,
  };
}

/** The name and zone of every client the range can show (archived ones keep their jobs), by id. */
async function clientsOf(
  db: DbClient,
  query: CalendarQuery,
  viewer: Viewer,
): Promise<Map<string, CalendarClient>> {
  const clients = await db.client.findMany({
    // Every item is placed by its client: one the person doesn't see is left out with it.
    where: withinScope(viewer, query.clientId ? { id: query.clientId } : {}, "id"),
    select: { id: true, name: true, timezone: true },
  });
  return new Map(clients.map(({ id, ...client }) => [id, client]));
}

/** The range widened by a day each side, since every UTC offset fits in that. */
function widenedRange(query: CalendarQuery) {
  return {
    gte: new Date(dateFromIsoDate(query.from).getTime() - DAY_MS),
    lt: new Date(dateFromIsoDate(query.to).getTime() + 2 * DAY_MS),
  };
}

/**
 * Jobs that may fall on one of the range's days: its widened range. Each is placed on its
 * client-local day once the clients are read.
 */
function jobWhere(query: CalendarQuery): Prisma.PublishJobWhereInput {
  return {
    status: { in: [...CALENDAR_JOB_STATUSES] },
    scheduledFor: widenedRange(query),
  };
}

/** Suggested times waiting for approval that may fall on one of the range's days, placed like jobs. */
function proposalWhere(query: CalendarQuery): Prisma.ScheduleProposalWhereInput {
  return {
    status: "PROPOSED",
    slotStart: widenedRange(query),
    ...(query.clientId ? { clientId: query.clientId } : {}),
  };
}

/** A post whose campaign and client aren't archived (a suggested time's post must be one). */
const LIVE_POST = {
  campaign: { status: { not: "ARCHIVED" } },
  client: { archivedAt: null },
} as const satisfies Prisma.PostWhereInput;

/** Posts planned inside the range, whose campaign and client aren't archived. */
function plannedWhere(query: CalendarQuery): Prisma.PostWhereInput {
  return {
    targetDate: { gte: dateFromIsoDate(query.from), lte: dateFromIsoDate(query.to) },
    ...LIVE_POST,
    ...(query.clientId ? { clientId: query.clientId } : {}),
  };
}

const TAKE_SELECT = {
  id: true,
  postId: true,
  shotId: true,
  sceneIndex: true,
  params: true,
  kind: true,
  url: true,
  posterUrl: true,
} as const satisfies Prisma.AssetSelect;

/** Ready current takes of the posts `post` matches. */
function readyTakes(db: DbClient, post: Prisma.PostWhereInput) {
  return db.asset.findMany({
    where: { role: "SHOT", isCurrent: true, status: "READY", url: { not: null }, post },
    select: TAKE_SELECT,
  });
}

/** Each post's first take, as the URL a cell shows (the poster for a video). */
function firstTakes(
  takes: readonly Prisma.AssetGetPayload<{ select: typeof TAKE_SELECT }>[],
): Map<string, string> {
  const first = new Map<string, { position: ShotPosition; url: string | null }>();
  for (const take of takes) {
    if (!take.postId) continue;
    const params = parseStored(AssetParams, take.params, `Asset ${take.id}.params`);
    const position: ShotPosition = {
      shotId: take.shotId,
      sceneIndex: take.sceneIndex,
      slideIndex: params.shot?.slideIndex ?? null,
    };
    const best = first.get(take.postId);
    if (!best || compareShotPosition(position, best.position) < 0) {
      // A video brought in from Design has no poster frame; its file is not a picture.
      const url = take.posterUrl ?? (take.kind === "IMAGE" ? take.url : null);
      first.set(take.postId, { position, url });
    }
  }
  const thumbs = new Map<string, string>();
  for (const [postId, { url }] of first) if (url) thumbs.set(postId, url);
  return thumbs;
}

/** Each post's first ready current take, as the URL a cell shows (the poster for a video). */
export async function thumbsOf(
  db: DbClient,
  postIds: readonly string[],
): Promise<Map<string, string>> {
  if (postIds.length === 0) return new Map();
  return firstTakes(await readyTakes(db, { id: { in: [...new Set(postIds)] } }));
}

/**
 * The first ready current take of every post the range can show, by post: one planned in it, one
 * with a job near it, or one with a suggested time near it.
 */
async function thumbsInRange(db: DbClient, query: CalendarQuery): Promise<Map<string, string>> {
  const ofClient = query.clientId ? { clientId: query.clientId } : {};
  return firstTakes(
    await readyTakes(db, {
      OR: [
        plannedWhere(query),
        { ...ofClient, variants: { some: { publishJob: { is: jobWhere(query) } } } },
        { ...LIVE_POST, scheduleProposals: { some: proposalWhere(query) } },
      ],
    }),
  );
}

function jobsNearRange(db: DbClient, query: CalendarQuery) {
  return db.publishJob.findMany({
    where: {
      ...jobWhere(query),
      ...(query.clientId ? { variant: { post: { clientId: query.clientId } } } : {}),
    },
    include: { variant: { select: { post: { select: POST_LABEL_SELECT } } } },
  });
}

function proposalsNearRange(db: DbClient, query: CalendarQuery) {
  return db.scheduleProposal.findMany({
    where: { ...proposalWhere(query), post: LIVE_POST },
    include: {
      post: { select: POST_LABEL_SELECT },
      createdBy: { select: { id: true, name: true } },
    },
  });
}

function postsPlannedInRange(db: DbClient, query: CalendarQuery) {
  return db.post.findMany({
    where: plannedWhere(query),
    select: {
      ...POST_LABEL_SELECT,
      status: true,
      platforms: true,
      targetDate: true,
      variants: {
        select: {
          platform: true,
          publishJob: { select: { status: true } },
          scheduleProposals: { where: { status: "PROPOSED" }, select: { id: true }, take: 1 },
        },
      },
    },
  });
}

type PlannedPost = Awaited<ReturnType<typeof postsPlannedInRange>>[number];

/**
 * The post's platforms that take its type but have no job that counts, nor a time waiting for
 * approval, as ghost slots.
 */
function ghostsOf(
  post: PlannedPost,
  client: CalendarClient,
  thumbUrl: string | null,
): CalendarGhostItem[] {
  if (!post.targetDate) return [];
  const date = isoDate(post.targetDate);
  return post.platforms.flatMap((platform) => {
    if (variantFormat(post.type, platform) === null) return [];
    const variant = post.variants.find((candidate) => candidate.platform === platform);
    const job = variant?.publishJob;
    if (job && job.status !== "CANCELLED") return [];
    if ((variant?.scheduleProposals.length ?? 0) > 0) return [];
    return [
      {
        ...baseOf(post, client, platform, date, thumbUrl),
        kind: "ghost" as const,
        id: calendarGhostId(post.id, platform),
        postStatus: post.status,
      },
    ];
  });
}

const PLATFORM_ORDER = new Map(Platform.options.map((platform, index) => [platform, index]));

/** An item with the post ref it sorts by (the DTO doesn't carry the ref). */
interface Placed {
  item: CalendarItemDto;
  ref: string;
}

/** When a timed item goes (a job's slot, a suggestion's time); null for a ghost. */
function timeOf(item: CalendarItemDto): number | null {
  if (item.kind === "job") return Date.parse(item.scheduledFor);
  if (item.kind === "proposal") return Date.parse(item.slotStart);
  return null;
}

/**
 * By day; a day's timed items (jobs and suggested times) by time, jobs first at the same time,
 * then its ghosts; then client, post and platform.
 */
function compareItems({ item: a, ref: refA }: Placed, { item: b, ref: refB }: Placed): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  const timeA = timeOf(a);
  const timeB = timeOf(b);
  if ((timeA === null) !== (timeB === null)) return timeA === null ? 1 : -1;
  if (timeA !== null && timeB !== null && timeA !== timeB) return timeA - timeB;
  if (a.kind !== b.kind) return a.kind === "job" ? -1 : 1;
  return (
    a.clientName.localeCompare(b.clientName) ||
    a.campaignId.localeCompare(b.campaignId) ||
    refNumber(refA) - refNumber(refB) ||
    (PLATFORM_ORDER.get(a.platform) ?? 0) - (PLATFORM_ORDER.get(b.platform) ?? 0) ||
    a.id.localeCompare(b.id)
  );
}

/** GET /calendar. NOT_FOUND for an unknown `clientId`. */
export async function listCalendar(
  deps: Pick<Deps, "prisma">,
  query: CalendarQuery,
  viewer: Viewer = ANYONE,
): Promise<CalendarResponse> {
  const db = deps.prisma;
  const [clients, jobs, proposals, posts, thumbs] = await Promise.all([
    clientsOf(db, query, viewer),
    jobsNearRange(db, query),
    proposalsNearRange(db, query),
    postsPlannedInRange(db, query),
    thumbsInRange(db, query),
  ]);
  if (query.clientId && !clients.has(query.clientId)) throw notFound("Client");
  const thumbOf = (postId: string) => thumbs.get(postId) ?? null;
  const inRange = (date: string) => date >= query.from && date <= query.to;

  // Every post's client is among `clients`, but for one added after that read began: the next read
  // shows its items.
  const placed: Placed[] = [
    ...jobs.flatMap((job): Placed[] => {
      const { post } = job.variant;
      const client = clients.get(post.clientId);
      if (!client) return [];
      const date = calendarDay(job.scheduledFor, client.timezone);
      if (!inRange(date)) return [];
      const item: CalendarJobItem = {
        ...baseOf(post, client, job.platform, date, thumbOf(post.id)),
        kind: "job",
        id: job.id,
        variantId: job.variantId,
        status: job.status,
        scheduledFor: job.scheduledFor.toISOString(),
        publishedAt: job.publishedAt?.toISOString() ?? null,
        liveUrl: job.liveUrl,
        dryRun: job.dryRun,
        slotSource: parseStored(SlotSource, job.slotSource, `PublishJob ${job.id}.slotSource`),
        slotReason: job.slotReason,
        lastError: job.lastError,
      };
      return [{ item, ref: post.ref }];
    }),
    ...proposals.flatMap((proposal): Placed[] => {
      const { post } = proposal;
      const client = clients.get(post.clientId);
      if (!client) return [];
      const date = calendarDay(proposal.slotStart, client.timezone);
      if (!inRange(date)) return [];
      const item: CalendarProposalItem = {
        ...baseOf(post, client, proposal.platform, date, thumbOf(post.id)),
        kind: "proposal",
        id: proposal.id,
        variantId: proposal.variantId,
        slotStart: proposal.slotStart.toISOString(),
        version: proposal.version,
        slotSource: parseStored(
          SlotSource,
          proposal.source,
          `ScheduleProposal ${proposal.id}.source`,
        ),
        reason: proposal.reason,
        confidence: proposal.confidence,
        confidenceNote: proposal.confidenceNote,
        createdBy: proposal.createdBy,
      };
      return [{ item, ref: post.ref }];
    }),
    ...posts.flatMap((post) => {
      const client = clients.get(post.clientId);
      if (!client) return [];
      return ghostsOf(post, client, thumbOf(post.id)).map((item): Placed => ({
        item,
        ref: post.ref,
      }));
    }),
  ];
  return {
    from: query.from,
    to: query.to,
    items: placed.sort(compareItems).map(({ item }) => item),
  };
}
