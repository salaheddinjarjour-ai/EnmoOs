import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createStorage } from "@enmo/providers";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { storageConfigFrom } from "../../src/deps";
import { importClient, type ImportContext } from "../../src/scripts/import-client/import";
import { parseManifest } from "../../src/scripts/import-client/manifest";
import { ffTools } from "../../src/scripts/import-client/media";
import { createTempStorageDir, testConfig, type TempStorageDir } from "../helpers/app";
import { testDb } from "../helpers/db";
import { createUser } from "../helpers/factories";

/*
 * The client import script: a tiny fixture (one client, one reel, one carousel, one PDF) imported
 * twice. The second run must find every row again and write nothing; a changed caption updates
 * in place; a new manifest item adds only itself.
 */

let sandbox: string;
let storageDir: TempStorageDir;
let ctx: ImportContext;
const tools = ffTools({});

function hasFfmpeg(): boolean {
  try {
    execFileSync(tools.ffmpeg, ["-version"], { stdio: "ignore" });
    execFileSync(tools.ffprobe, ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}
const ffmpegAvailable = hasFfmpeg();

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

beforeAll(async () => {
  sandbox = await mkdtemp(path.join(tmpdir(), "enmo-import-"));
  storageDir = await createTempStorageDir();

  const config = testConfig({ STORAGE_LOCAL_DIR: storageDir.path });
  ctx = {
    prisma: testDb(),
    storage: createStorage(storageConfigFrom(config)),
    actor: { id: "", ip: null },
    tools,
    uploadMaxBytes: config.UPLOAD_MAX_BYTES,
    now: () => new Date(),
    log: () => undefined,
  };
  await mkdir(path.join(sandbox, "files"), { recursive: true });
  const png = (name: string, color: string) =>
    sharp({ create: { width: 108, height: 135, channels: 3, background: color } })
      .png()
      .toFile(path.join(sandbox, "files", name));
  await png("logo.png", "#0A3E9E");
  await png("s1.png", "#ff0000");
  await png("s2.png", "#00ff00");
  await png("s3.png", "#0000ff");
  await png("s4.png", "#ffff00");
  await writeFile(path.join(sandbox, "files", "deck.pdf"), PDF);
  await writeFile(path.join(sandbox, "files", "sheet.xlsx"), "not really a spreadsheet");
  if (ffmpegAvailable) {
    execFileSync(tools.ffmpeg, [
      "-v",
      "error",
      "-y",
      "-f",
      "lavfi",
      "-i",
      "color=c=blue:s=108x192:d=4:r=10",
      "-pix_fmt",
      "yuv420p",
      path.join(sandbox, "files", "reel.mp4"),
    ]);
  }
});

beforeEach(async () => {
  // The suite empties every table before each test, so the acting admin is made per test.
  ctx.actor = { id: (await createUser({ role: "ADMIN" })).id, ip: null };
});

afterAll(async () => {
  await rm(sandbox, { recursive: true, force: true });
  await storageDir.remove();
});

function manifest(overrides: { caption?: string; extraPost?: boolean } = {}) {
  const reel = ffmpegAvailable
    ? [
        {
          ref: "reel",
          type: "REEL",
          platforms: ["INSTAGRAM"],
          targetDate: "2026-10-13",
          caption: overrides.caption ?? "A reel caption.\nWrite to us.",
          hashtags: "#demo",
          media: [{ file: "files/reel.mp4" }],
        },
      ]
    : [];
  const extra = overrides.extraPost
    ? [
        {
          ref: "post",
          type: "STATIC",
          platforms: ["INSTAGRAM", "FACEBOOK"],
          targetDate: "2026-10-15",
          caption: "A post caption.",
          media: [{ file: "files/s4.png" }],
        },
      ]
    : [];
  return parseManifest(
    JSON.stringify({
      version: 1,
      client: {
        slug: "import-demo",
        name: "Import Demo",
        timezone: "Africa/Cairo",
        enabledPlatforms: ["INSTAGRAM", "FACEBOOK"],
        visualStyle: { palette: { primary: "#0A3E9E" }, typography: { display: "TAJAWAL" } },
        logo: "files/logo.png",
        skill: { content: "# Import Demo\nServices and rules." },
      },
      campaigns: [
        {
          name: "Wave 1",
          status: "ACTIVE",
          posts: [
            ...reel,
            {
              ref: "carousel",
              type: "CAROUSEL",
              platforms: ["INSTAGRAM", "FACEBOOK"],
              targetDate: "2026-10-14",
              caption: "A carousel caption.",
              slides: [{ headline: "One" }, { headline: "Two" }, { headline: "Three" }],
              media: [{ file: "files/s1.png" }, { file: "files/s2.png" }, { file: "files/s3.png" }],
            },
            ...extra,
          ],
        },
      ],
      uploads: [
        { file: "files/deck.pdf", kind: "REFERENCE", campaign: "Wave 1" },
        { file: "files/sheet.xlsx", kind: "REFERENCE" },
      ],
    }),
  );
}

async function counts() {
  const db = testDb();
  const [clients, skills, campaigns, posts, assets, uploads, jobs] = await Promise.all([
    db.client.count(),
    db.clientSkill.count(),
    db.campaign.count(),
    db.post.count(),
    db.asset.count(),
    db.upload.count(),
    db.publishJob.count(),
  ]);
  return { clients, skills, campaigns, posts, assets, uploads, jobs };
}

describe("import-client", () => {
  const options = () => ({ dryRun: false, manifestDir: sandbox });

  it("dry-run writes nothing", async () => {
    const report = await importClient(ctx, manifest(), { ...options(), dryRun: true });
    expect(report.client).toBe("created");
    expect(await counts()).toEqual({
      clients: 0,
      skills: 0,
      campaigns: 0,
      posts: 0,
      assets: 0,
      uploads: 0,
      jobs: 0,
    });
  });

  it("imports the fixture, then a second run changes nothing", async () => {
    const first = await importClient(ctx, manifest(), options());
    const posts = ffmpegAvailable ? 2 : 1;
    const assets = ffmpegAvailable ? 4 : 3;
    expect(first.client).toBe("created");
    expect(first.posts.created).toBe(posts);
    expect(first.assets.created).toBe(assets);
    expect(first.uploads.created).toBe(1);
    expect(first.skipped).toHaveLength(1); // the spreadsheet isn't an allowed upload type
    const after = await counts();
    expect(after).toEqual({
      clients: 1,
      skills: 1,
      campaigns: 1,
      posts,
      assets,
      uploads: 1,
      jobs: 0,
    });

    const client = await testDb().client.findUniqueOrThrow({ where: { slug: "import-demo" } });
    expect(client.logoUrl).toContain(`clients/${client.id}/assets/logo-`);
    const stored = await testDb().post.findMany({
      include: { assets: true },
      orderBy: { ref: "asc" },
    });
    expect(stored.every((row) => row.status === "APPROVED")).toBe(true);
    const carousel = stored.find((row) => row.type === "CAROUSEL")!;
    expect(carousel.assets).toHaveLength(3);
    expect(
      carousel.assets.every(
        (asset) => asset.status === "READY" && asset.isCurrent && asset.role === "SHOT",
      ),
    ).toBe(true);
    expect(
      carousel.assets
        .map((asset) => (asset.params as { shot: { slideIndex: number } }).shot.slideIndex)
        .sort(),
    ).toEqual([0, 1, 2]);
    if (ffmpegAvailable) {
      const video = (await testDb().asset.findMany({ where: { kind: "VIDEO" } }))[0]!;
      expect(video.posterUrl).toBeTruthy();
      expect(video).toMatchObject({ width: 108, height: 192, mimeType: "video/mp4" });
      expect(video.durationSec).toBeGreaterThan(3);
      expect(await ctx.storage.exists(video.storageKey!)).toBe(true);
    }

    const second = await importClient(ctx, manifest(), options());
    expect(second.client).toBe("unchanged");
    expect(second.skill).toBe("unchanged");
    expect(second.logo).toBe("unchanged");
    for (const tally of [second.campaigns, second.posts, second.assets, second.uploads]) {
      expect(tally.created + tally.updated).toBe(0);
    }
    expect(await counts()).toEqual(after);
  });

  it("updates a changed caption in place and adds only a new item", async () => {
    await importClient(ctx, manifest(), options());
    const changed = await importClient(
      ctx,
      manifest({ caption: "A new caption.\nWrite to us." }),
      options(),
    );
    expect(changed.posts.updated).toBe(ffmpegAvailable ? 1 : 0);
    expect(changed.posts.created).toBe(0);

    const before = await counts();
    const added = await importClient(
      ctx,
      manifest({ caption: "A new caption.\nWrite to us.", extraPost: true }),
      options(),
    );
    expect(added.posts.created).toBe(1);
    expect(added.assets.created).toBe(1);
    expect(added.campaigns.created).toBe(0);
    expect(await counts()).toEqual({
      ...before,
      posts: before.posts + 1,
      assets: before.assets + 1,
    });
    const refs = (await testDb().post.findMany({ select: { ref: true } }))
      .map((row) => row.ref)
      .sort();
    expect(new Set(refs).size).toBe(refs.length);
  });

  it("writes nothing when a post's copy would be refused", async () => {
    await importClient(ctx, manifest(), options());
    const bad = parseManifest(
      JSON.stringify({
        version: 1,
        client: { slug: "import-demo", bannedWords: ["forbidden"] },
        campaigns: [
          {
            name: "Other wave",
            posts: [
              {
                ref: "x",
                type: "STATIC",
                platforms: ["INSTAGRAM"],
                caption: "A forbidden word.",
                media: [{ file: "files/s1.png" }],
              },
            ],
          },
        ],
      }),
    );
    const before = await counts();
    await expect(importClient(ctx, bad, options())).rejects.toThrow(/Nothing was written/);
    expect(await counts()).toEqual(before);
  });
});
