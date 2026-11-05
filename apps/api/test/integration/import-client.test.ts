import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createStorage } from "@enmo/providers";
import type { CopywriterOutput } from "@enmo/shared";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { storageConfigFrom } from "../../src/deps";
import { shotGaps } from "../../src/orchestrator/takes";
import {
  importClient,
  type ImportContext,
  type ImportOptions,
} from "../../src/scripts/import-client/import";
import { parseManifest } from "../../src/scripts/import-client/manifest";
import { ffTools } from "../../src/scripts/import-client/media";
import { saveClientSkill } from "../../src/services/client-skill";
import { createTempStorageDir, testConfig, type TempStorageDir } from "../helpers/app";
import { testDb } from "../helpers/db";
import { createUser } from "../helpers/factories";

/*
 * The client import script, against a tiny fixture (one client, a reel, a carousel, a static post,
 * a story, a PDF). A re-run must find every row again and write nothing, must repair rows the
 * script itself wrote wrongly, and must never overwrite what a person changed in the app.
 */

let sandbox: string;
let outside: string;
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
const COLORS = ["#ff0000", "#00ff00", "#0000ff", "#ffff00", "#00ffff", "#ff00ff"];

beforeAll(async () => {
  sandbox = await mkdtemp(path.join(tmpdir(), "enmo-import-"));
  outside = await mkdtemp(path.join(tmpdir(), "enmo-import-outside-"));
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
  const png = (dir: string, name: string, color: string, height = 135) =>
    sharp({ create: { width: 108, height, channels: 3, background: color } })
      .png()
      .toFile(path.join(dir, name));
  await png(path.join(sandbox, "files"), "logo.png", "#0A3E9E");
  for (const [i, color] of COLORS.entries()) {
    await png(path.join(sandbox, "files"), `s${i + 1}.png`, color, i === 4 ? 192 : 135);
  }
  await png(outside, "secret.png", "#123456");
  await symlink(path.join(outside, "secret.png"), path.join(sandbox, "files", "link.png"));
  await writeFile(path.join(sandbox, "files", "deck.pdf"), PDF);
  await writeFile(path.join(sandbox, "files", "notes.txt"), "not an image");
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
  await rm(outside, { recursive: true, force: true });
  await storageDir.remove();
});

const slide = (n: number) => `files/s${n}.png`;

interface Variant {
  caption?: string;
  timezone?: string;
  brandVoice?: string;
  skill?: string;
  slides?: number[];
  extraPost?: boolean;
  campaignName?: string;
  logo?: string;
}

function rawManifest(v: Variant = {}) {
  const reel = ffmpegAvailable
    ? [
        {
          ref: "reel",
          type: "REEL",
          platforms: ["INSTAGRAM"],
          targetDate: "2026-10-13",
          caption: v.caption ?? "A reel caption.\nWrite to us.",
          hashtags: "#demo",
          media: [{ file: "files/reel.mp4" }],
        },
      ]
    : [];
  const order = v.slides ?? [1, 2, 3];
  return {
    version: 1,
    client: {
      slug: "import-demo",
      name: "Import Demo",
      timezone: v.timezone ?? "Africa/Cairo",
      brandVoice: v.brandVoice ?? "Plain and direct.",
      enabledPlatforms: ["INSTAGRAM", "FACEBOOK"],
      visualStyle: { palette: { primary: "#0A3E9E" }, typography: { display: "TAJAWAL" } },
      logo: v.logo ?? path.join(sandbox, "files", "logo.png"),
      skill: { content: v.skill ?? "# Import Demo\nServices and rules.", note: "Imported by test" },
    },
    campaigns: [
      {
        name: v.campaignName ?? "Wave 1",
        status: "ACTIVE",
        posts: [
          ...reel,
          {
            ref: "carousel",
            type: "CAROUSEL",
            platforms: ["INSTAGRAM", "FACEBOOK"],
            targetDate: "2026-10-14",
            caption: "A carousel caption.",
            slides: order.map((n) => ({ headline: `Slide ${n}` })),
            media: order.map((n) => ({ file: slide(n) })),
          },
          {
            ref: "static",
            type: "STATIC",
            platforms: ["INSTAGRAM", "FACEBOOK"],
            targetDate: "2026-10-15",
            caption: "A static caption.",
            media: [{ file: slide(4) }],
          },
          {
            ref: "story",
            type: "STORY",
            platforms: ["INSTAGRAM"],
            targetDate: "2026-10-15",
            caption: "A story caption.",
            media: [{ file: slide(5) }],
          },
          ...(v.extraPost
            ? [
                {
                  ref: "extra",
                  type: "STATIC",
                  platforms: ["INSTAGRAM"],
                  caption: "An extra post.",
                  media: [{ file: slide(6) }],
                },
              ]
            : []),
        ],
      },
    ],
    uploads: [
      { file: "files/deck.pdf", kind: "REFERENCE", campaign: v.campaignName ?? "Wave 1" },
      { file: "files/sheet.xlsx", kind: "REFERENCE" },
    ],
  };
}

const manifest = (v: Variant = {}) => parseManifest(JSON.stringify(rawManifest(v)));
const opts = (o: Partial<ImportOptions> = {}): ImportOptions => ({
  dryRun: false,
  manifestDir: sandbox,
  existing: true,
  ...o,
});
const first = (v: Variant = {}) => importClient(ctx, manifest(v), opts({ existing: false }));

const POSTS = ffmpegAvailable ? 4 : 3;
const ASSETS = ffmpegAvailable ? 6 : 5;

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

const postOfType = (type: "REEL" | "CAROUSEL" | "STATIC" | "STORY") =>
  testDb().post.findFirstOrThrow({ where: { type } });
const params = (asset: { params: unknown }) =>
  asset.params as { import: { path: string }; shot: { slideIndex: number | null } };
const withStaticCaption = (caption: string) => {
  const m = rawManifest();
  m.campaigns[0]!.posts.find((p) => p.ref === "static")!.caption = caption;
  return parseManifest(JSON.stringify(m));
};

describe("import-client", () => {
  it("dry-run writes nothing", async () => {
    const report = await importClient(ctx, manifest(), opts({ dryRun: true, existing: false }));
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

  it("imports the fixture, maps every file to its slide, and a second run changes nothing", async () => {
    const created = await first();
    expect(created.client).toBe("created");
    expect(created.posts.created).toBe(POSTS);
    expect(created.assets.created).toBe(ASSETS);
    // The spreadsheet is a brand file since the onboarding readers (roadmap item 2) read .xlsx.
    expect(created.skipped).toHaveLength(0);
    const after = await counts();
    expect(after).toEqual({
      clients: 1,
      skills: 1,
      campaigns: 1,
      posts: POSTS,
      assets: ASSETS,
      uploads: 2,
      jobs: 0,
    });

    const stored = await testDb().post.findMany({ include: { assets: true } });
    expect(stored.every((row) => row.status === "APPROVED")).toBe(true);
    // Slide i holds file s(i+1), in that order: check the stored bytes, not just the labels.
    const carousel = stored.find((row) => row.type === "CAROUSEL")!;
    const bySlide = [...carousel.assets].sort(
      (a, b) => params(a).shot.slideIndex! - params(b).shot.slideIndex!,
    );
    expect(bySlide.map((a) => params(a).shot.slideIndex)).toEqual([0, 1, 2]);
    for (const [i, asset] of bySlide.entries()) {
      const source = await readFile(path.join(sandbox, slide(i + 1)));
      expect((await ctx.storage.get(asset.storageKey!))!.body.equals(source)).toBe(true);
      expect(params(asset).import.path).toBe(slide(i + 1));
    }
    if (ffmpegAvailable) {
      const video = (await testDb().asset.findMany({ where: { kind: "VIDEO" } }))[0]!;
      expect(video.posterUrl).toBeTruthy();
      expect(video).toMatchObject({ width: 108, height: 192, mimeType: "video/mp4" });
      expect(video.sceneIndex).toBe(0);
    }

    const second = await importClient(ctx, manifest(), opts());
    expect(second).toMatchObject({ client: "unchanged", skill: "unchanged", logo: "unchanged" });
    for (const tally of [second.campaigns, second.posts, second.assets, second.uploads]) {
      expect(tally.created + tally.updated).toBe(0);
    }
    expect(await counts()).toEqual(after);
  });

  it("updates an unedited post in place and adds only a new item", async () => {
    await first();
    if (ffmpegAvailable) {
      const changed = await importClient(
        ctx,
        manifest({ caption: "A new caption.\nWrite to us." }),
        opts(),
      );
      expect(changed.posts.updated).toBe(1);
    }
    const before = await counts();
    const added = await importClient(ctx, manifest({ extraPost: true }), opts());
    expect(added.posts.created).toBe(1);
    expect(added.assets.created).toBe(1);
    expect(added.campaigns.created).toBe(0);
    expect(await counts()).toEqual({
      ...before,
      posts: before.posts + 1,
      assets: before.assets + 1,
    });
  });

  it("writes nothing when a post's copy would be refused", async () => {
    await first();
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
                media: [{ file: slide(1) }],
              },
            ],
          },
        ],
      }),
    );
    const before = await counts();
    await expect(importClient(ctx, bad, opts())).rejects.toThrow(/Nothing was written/);
    expect(await counts()).toEqual(before);
  });

  /* ── H1: a re-run never overwrites what a person changed ── */

  it("leaves a post edited in the app alone, and says so", async () => {
    await first();
    const post = await postOfType("STATIC");
    const edited = { ...(post.copy as CopywriterOutput), caption: "Edited by a person." };
    await testDb().post.update({
      where: { id: post.id },
      data: { copy: edited, humanEditCount: 1 },
    });

    const report = await importClient(
      ctx,
      withStaticCaption("A different static caption."),
      opts(),
    );
    expect(report.posts.updated).toBe(0);
    expect(report.posts.skipped).toBe(1);
    expect(report.skipped.join("\n")).toMatch(/static/);
    const after = await testDb().post.findUniqueOrThrow({ where: { id: post.id } });
    expect((after.copy as CopywriterOutput).caption).toBe("Edited by a person.");
  });

  it("leaves a post that moved on in the app alone", async () => {
    await first();
    const post = await postOfType("STATIC");
    await testDb().post.update({ where: { id: post.id }, data: { status: "PENDING_APPROVAL" } });
    const report = await importClient(
      ctx,
      withStaticCaption("A different static caption."),
      opts(),
    );
    expect(report.posts.updated).toBe(0);
    expect(report.posts.skipped).toBe(1);
    const after = await testDb().post.findUniqueOrThrow({ where: { id: post.id } });
    expect((after.copy as CopywriterOutput).caption).toBe("A static caption.");
  });

  it("leaves client fields, the skill file and the logo that people changed alone", async () => {
    await first();
    const client = await testDb().client.findUniqueOrThrow({ where: { slug: "import-demo" } });
    await testDb().client.update({
      where: { id: client.id },
      data: { brandVoice: "Rewritten by the team.", logoUrl: "https://example.com/other.png" },
    });
    await saveClientSkill(
      testDb(),
      client.id,
      { content: "# Team skill", note: "by hand", baseVersion: null },
      ctx.actor,
    );

    const report = await importClient(
      ctx,
      manifest({
        brandVoice: "A new import voice.",
        timezone: "Asia/Riyadh",
        skill: "# New import skill",
        logo: path.join(sandbox, "files", "s1.png"),
      }),
      opts(),
    );
    const after = await testDb().client.findUniqueOrThrow({ where: { id: client.id } });
    expect(after.brandVoice).toBe("Rewritten by the team."); // edited: kept
    expect(after.timezone).toBe("Asia/Riyadh"); // untouched since the import: updated
    expect(after.logoUrl).toBe("https://example.com/other.png");
    const latest = await testDb().clientSkill.findFirstOrThrow({
      where: { clientId: client.id },
      orderBy: { version: "desc" },
    });
    expect(latest.content).toBe("# Team skill");
    const said = report.skipped.join("\n");
    expect(said).toMatch(/brandVoice/);
    expect(said).toMatch(/skill/i);
    expect(said).toMatch(/logo/i);
  });

  /* ── H2: single images take the single-image slot ── */

  it("gives a static post and a story the single-image slot, and repairs rows that have another", async () => {
    await first();
    for (const type of ["STATIC", "STORY"] as const) {
      const post = await testDb().post.findFirstOrThrow({
        where: { type },
        include: { assets: true },
      });
      expect(post.assets[0]!.sceneIndex).toBeNull();
      expect(await shotGaps(testDb(), post, post.copy as CopywriterOutput)).toEqual([]);
    }
    // A row written by the first version of the script (scene 0) is repaired by a re-run.
    const staticPost = await postOfType("STATIC");
    await testDb().asset.updateMany({ where: { postId: staticPost.id }, data: { sceneIndex: 0 } });
    expect(await shotGaps(testDb(), staticPost, staticPost.copy as CopywriterOutput)).not.toEqual(
      [],
    );
    const report = await importClient(ctx, manifest(), opts());
    expect(report.assets.updated).toBe(1);
    expect(await shotGaps(testDb(), staticPost, staticPost.copy as CopywriterOutput)).toEqual([]);
    if (ffmpegAvailable) {
      const reel = await testDb().asset.findFirstOrThrow({ where: { kind: "VIDEO" } });
      expect(reel.sceneIndex).toBe(0);
    }
  });

  /* ── M1: campaigns ── */

  it("gives an imported campaign its chat thread, and adds one to a campaign imported without it", async () => {
    await first();
    const campaign = await testDb().campaign.findFirstOrThrow();
    expect(await testDb().chatThread.count({ where: { campaignId: campaign.id } })).toBe(1);

    // The first version of the script wrote campaigns without a thread, which the API needs to
    // list the campaign at all.
    await testDb().chatThread.deleteMany({ where: { campaignId: campaign.id } });
    const repaired = await importClient(ctx, manifest(), opts());
    expect(repaired.campaigns).toMatchObject({ created: 0, updated: 1 });
    expect(await testDb().chatThread.count({ where: { campaignId: campaign.id } })).toBe(1);

    const again = await importClient(ctx, manifest(), opts());
    expect(again.campaigns).toMatchObject({ created: 0, updated: 0, unchanged: 1 });
  });

  it("repairs a missing thread the API's self-heal added meanwhile without failing", async () => {
    await first();
    const campaign = await testDb().campaign.findFirstOrThrow();
    await testDb().chatThread.deleteMany({ where: { campaignId: campaign.id } });
    // The import finds no thread; before it writes one, a teammate opens the campaign list and
    // the API gives the campaign its thread (services/campaigns.ts).
    const selfHealing = new Proxy(ctx.prisma, {
      get(target, key) {
        const value: unknown = Reflect.get(target, key, target);
        if (key !== "chatThread") {
          return typeof value === "function" ? (value.bind(target) as unknown) : value;
        }
        const threads = value as typeof target.chatThread;
        return {
          ...threads,
          create: threads.create.bind(threads),
          createMany: threads.createMany.bind(threads),
          findUnique: async (args: Parameters<typeof threads.findUnique>[0]) => {
            const found = await threads.findUnique(args);
            await testDb().chatThread.createMany({
              data: [{ campaignId: campaign.id }],
              skipDuplicates: true,
            });
            return found;
          },
        };
      },
    });
    const repaired = await importClient({ ...ctx, prisma: selfHealing }, manifest(), opts());
    expect(repaired.campaigns).toMatchObject({ created: 0, updated: 1 });
    expect(await testDb().chatThread.count({ where: { campaignId: campaign.id } })).toBe(1);
  });

  it("refuses to adopt a campaign the import didn't create", async () => {
    await first();
    const client = await testDb().client.findUniqueOrThrow({ where: { slug: "import-demo" } });
    await testDb().campaign.create({
      data: {
        clientId: client.id,
        name: "Made in the app",
        status: "PRODUCING",
        createdById: ctx.actor.id,
      },
    });
    const before = await counts();
    await expect(
      importClient(ctx, manifest({ campaignName: "Made in the app" }), opts()),
    ).rejects.toThrow(/didn't create/);
    expect(await counts()).toEqual(before);
    expect(
      (await testDb().campaign.findFirstOrThrow({ where: { name: "Made in the app" } })).status,
    ).toBe("PRODUCING");
  });

  it("skips a campaign archived in the app instead of making a second one", async () => {
    await first();
    await testDb().campaign.updateMany({ data: { status: "ARCHIVED" } });
    const before = await counts();
    const report = await importClient(ctx, manifest({ extraPost: true }), opts());
    expect(await counts()).toEqual(before);
    expect(report.skipped.join("\n")).toMatch(/archived/i);
    expect((await testDb().campaign.findFirstOrThrow()).status).toBe("ARCHIVED");
  });

  /* ── M2: assets are keyed by post and slot ── */

  it("re-orders slides in place, replaces a changed slide, and retires the old take", async () => {
    await first();
    const post = await postOfType("CAROUSEL");
    const slideFiles = async () => {
      const takes = await testDb().asset.findMany({ where: { postId: post.id, isCurrent: true } });
      const out: Record<number, string> = {};
      for (const take of takes) out[params(take).shot.slideIndex!] = params(take).import.path;
      return out;
    };
    expect(await slideFiles()).toEqual({ 0: slide(1), 1: slide(2), 2: slide(3) });

    // Swap slides 1 and 2, and put a different picture in slide 3.
    await importClient(ctx, manifest({ slides: [2, 1, 4] }), opts());
    expect(await slideFiles()).toEqual({ 0: slide(2), 1: slide(1), 2: slide(4) });
    expect(await testDb().asset.count({ where: { postId: post.id, isCurrent: true } })).toBe(3);
    const retired = await testDb().asset.findMany({ where: { postId: post.id, isCurrent: false } });
    expect(retired.map((a) => params(a).import.path)).toContain(slide(3));
    // Every current take holds the bytes of the file the manifest names for its slot.
    for (const take of await testDb().asset.findMany({
      where: { postId: post.id, isCurrent: true },
    })) {
      const source = await readFile(path.join(sandbox, params(take).import.path));
      expect((await ctx.storage.get(take.storageKey!))!.body.equals(source)).toBe(true);
    }
    const again = await importClient(ctx, manifest({ slides: [2, 1, 4] }), opts());
    expect(again.assets.created + again.assets.updated).toBe(0);
  });

  /* ── L1 / L2 ── */

  it("refuses a taken slug unless --existing is given, and --existing for an unknown slug", async () => {
    await first();
    await expect(importClient(ctx, manifest(), opts({ existing: false }))).rejects.toThrow(
      /already exists/,
    );
    const other = rawManifest();
    other.client.slug = "nobody-here";
    await expect(
      importClient(ctx, parseManifest(JSON.stringify(other)), opts({ existing: true })),
    ).rejects.toThrow(/no client/i);
  });

  it("keeps files inside the base folder and the logo an image", async () => {
    // By ref, not by position: the reel is only in the manifest where ffmpeg is (not on CI).
    const postByRef = (manifest: ReturnType<typeof rawManifest>, ref: string) =>
      manifest.campaigns[0]!.posts.find((post) => post.ref === ref)!;
    const escaping = rawManifest();
    postByRef(escaping, "carousel").media = [
      { file: "../enmo-escape.png" },
      { file: slide(2) },
      { file: slide(3) },
    ];
    await expect(
      importClient(ctx, parseManifest(JSON.stringify(escaping)), opts({ existing: false })),
    ).rejects.toThrow(/outside/);
    const linked = rawManifest();
    postByRef(linked, "static").media = [{ file: "files/link.png" }];
    await expect(
      importClient(ctx, parseManifest(JSON.stringify(linked)), opts({ existing: false })),
    ).rejects.toThrow(/outside/);
    await expect(
      importClient(
        ctx,
        manifest({ logo: path.join(sandbox, "files", "notes.txt") }),
        opts({ existing: false }),
      ),
    ).rejects.toThrow(/image/);
    expect((await counts()).clients).toBe(0);
  });
});
