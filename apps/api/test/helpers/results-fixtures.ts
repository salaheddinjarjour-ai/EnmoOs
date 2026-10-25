import type { Client, PerformanceMetric, PostVariant } from "@enmo/db";
import type { Platform, PostType } from "@enmo/shared";
import { testDb } from "./db";
import { seedPublishPost } from "./publish-fixtures";

/*
 * Rows for the Results, monitor-alert and report tests (Phase 2, unit E), written straight
 * through Prisma: a post published on one platform at a given instant, with the captures it has
 * and the baselines its account is measured against.
 */

export interface SeedCapture {
  ageHours: number;
  /** Engagement rate; the counts below are whatever the test needs to add up. */
  rate: number | null;
  views?: number | null;
  reach?: number | null;
  likes?: number | null;
  comments?: number | null;
  shares?: number | null;
  saves?: number | null;
  capturedAt?: Date;
}

export interface SeedPublishedInput {
  createdBy: { id: string };
  client: Client;
  campaignId?: string;
  ref: string;
  type?: PostType;
  platform?: Platform;
  publishedAt: Date;
  hook?: string | null;
  captures?: readonly SeedCapture[];
  /** PUBLISHED unless told otherwise. */
  status?: "PUBLISHED" | "SCHEDULED";
}

export interface SeededPublished {
  postId: string;
  campaignId: string;
  variant: PostVariant;
  metrics: PerformanceMetric[];
}

/** One post on one platform, published at `publishedAt`, with its captures. */
export async function seedPublished(input: SeedPublishedInput): Promise<SeededPublished> {
  const platform = input.platform ?? "INSTAGRAM";
  const published = input.status !== "SCHEDULED";
  const seeded = await seedPublishPost({
    createdBy: input.createdBy,
    client: input.client,
    ...(input.campaignId ? { campaignId: input.campaignId } : {}),
    ref: input.ref,
    type: input.type ?? "REEL",
    platforms: [platform],
    status: published ? "LIVE" : "SCHEDULED",
    ...(input.hook === undefined ? {} : { hook: input.hook }),
    jobs: [
      {
        platform,
        status: published ? "PUBLISHED" : "SCHEDULED",
        scheduledFor: input.publishedAt,
        publishedAt: published ? input.publishedAt : null,
        liveUrl: published ? `https://dryrun.enmo.test/${input.ref}` : null,
      },
    ],
  });
  const variant = seeded.variants[platform]!;
  const metrics: PerformanceMetric[] = [];
  for (const capture of input.captures ?? []) {
    metrics.push(
      await testDb().performanceMetric.create({
        data: {
          variantId: variant.id,
          platform,
          ageHours: capture.ageHours,
          capturedAt:
            capture.capturedAt ??
            new Date(input.publishedAt.getTime() + capture.ageHours * 3_600_000),
          views: capture.views ?? 1000,
          reach: capture.reach ?? 800,
          likes: capture.likes ?? 40,
          comments: capture.comments ?? 5,
          shares: capture.shares ?? 3,
          saves: capture.saves ?? 2,
          engagements:
            (capture.likes ?? 40) +
            (capture.comments ?? 5) +
            (capture.shares ?? 3) +
            (capture.saves ?? 2),
          engagementRate: capture.rate,
          source: "synthetic",
        },
      }),
    );
  }
  return { postId: seeded.post.id, campaignId: seeded.campaignId, variant, metrics };
}

/** The account's baseline on a platform, as the weekly Analyst would have stored it. */
export async function seedBaseline(
  client: Pick<Client, "id">,
  platform: Platform,
  engagementRate: number,
  computedAt = new Date("2026-10-01T00:00:00Z"),
): Promise<void> {
  await testDb().accountBaseline.create({
    data: {
      clientId: client.id,
      platform,
      engagementRate,
      sampleSize: 12,
      source: "platform_history",
      computedAt,
    },
  });
}
