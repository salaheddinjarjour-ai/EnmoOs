import { createHash, randomBytes } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { DbClient, Prisma } from "@enmo/db";
import {
  assetStorageKey,
  assertStorageKey,
  putFootageFile,
  statFootage,
  uploadStorageKey,
  type Storage,
} from "@enmo/providers";
import {
  ClientDiscovery,
  CreateClientRequest,
  SaveClientSkillRequest,
  Shot,
  VisualStyleTokens,
  aspectRatioOf,
  refuseUpload,
  type AspectRatio,
  type Platform,
} from "@enmo/shared";
import sharp from "sharp";
import { recordAudit } from "../../services/audit";
import { saveClientSkill } from "../../services/client-skill";
import {
  auditChange,
  createClient,
  normalizeBannedWords,
  type Actor,
} from "../../services/clients";
import { editRejection } from "../../services/posts";
import { hookOf, importedPostCopy } from "./copy";
import { type ImportManifest, manifestFiles, manifestRoot, resolveManifestPath } from "./manifest";
import {
  mimeTypeOfFile,
  posterBytes,
  probeMedia,
  sha256File,
  stableId,
  type FfTools,
  type MediaInfo,
} from "./media";

/*
 * Imports one client and the work already made for it, from a validated manifest. It writes with
 * Prisma and the app's own storage driver (local disk now, R2 on the live system), the way the
 * seed does, because no endpoint makes a finished post or asset from an existing file.
 *
 * Idempotent: every row is found by a key taken from the manifest, never created twice.
 *   client    by slug (an existing one needs --existing)    campaign  by a stable id of client + name
 *   post      by a stable id of campaign + manifest `ref`    asset     by post + slot (scene or slide)
 *   upload    by client + the file's manifest path
 * No PublishJob is ever made: a SCHEDULED job would be picked up by the publish tick.
 *
 * A re-run never overwrites what a person did in the app. The script remembers what it last wrote
 * (a hash per post, the value of each client field, in the `client.import` audit row) and changes
 * only what still equals that. A post is touched only while it is APPROVED with no edits, revision,
 * approval round or variant; a client field, the skill file or the logo only while nobody changed
 * it; a campaign only while it is ACTIVE or COMPLETED. Everything left alone is reported.
 * Rows written by the first version of the script have no remembered state: they are adopted if
 * they pass the same safety checks.
 *
 * Known limits: an upload is compared by size, not content; a post that was skipped as edited stays
 * skipped until its edit is undone; imported posts have no approval round, so the app shows them as
 * unscheduled slots on their date; the remembered state lives in the audit log (no schema change).
 */

export interface ImportContext {
  prisma: DbClient;
  storage: Storage;
  actor: Actor;
  tools: FfTools;
  /** UPLOAD_MAX_BYTES */
  uploadMaxBytes: number;
  now(): Date;
  log(line: string): void;
}

export interface ImportOptions {
  dryRun: boolean;
  /** The folder the manifest lives in (relative paths start here unless the manifest has baseDir). */
  manifestDir: string;
  /** The client is expected to exist already (a re-run or an update); without it a taken slug is refused. */
  existing: boolean;
}

export interface Tally {
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
}

export interface ImportReport {
  dryRun: boolean;
  clientId: string | null;
  client: "created" | "updated" | "unchanged";
  logo: "set" | "unchanged" | "none";
  skill: "saved" | "unchanged" | "none";
  campaigns: Tally;
  posts: Tally;
  assets: Tally;
  uploads: Tally;
  /** What was left alone or out, and why. */
  skipped: string[];
}

const tally = (): Tally => ({ created: 0, updated: 0, unchanged: 0, skipped: 0 });

/** What the last import wrote, kept in the audit row of that run. */
interface ImportState {
  client: Record<string, unknown>;
  posts: Record<string, string>;
  campaigns: Record<string, string>;
}

/** A post's files, probed and hashed before anything is written. */
interface PlannedMedia {
  /** The path as written in the manifest. */
  key: string;
  file: string;
  poster?: string;
  info: MediaInfo;
  sha256: string;
}

type ManifestPostEntry = ImportManifest["campaigns"][number]["posts"][number];

interface PlannedPost {
  campaignName: string;
  post: ManifestPostEntry;
  copy: ReturnType<typeof importedPostCopy>;
  media: PlannedMedia[];
}

function aspectOf(width: number, height: number): AspectRatio {
  const exact = aspectRatioOf(width, height);
  if (exact) return exact;
  return height / width > 1.6 ? "9:16" : height > width ? "4:5" : "1:1";
}

/** A calendar day as the @db.Date value Prisma wants. */
function dateOnly(day: string | null): Date | null {
  return day === null ? null : new Date(`${day}T00:00:00.000Z`);
}

function json(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

/** JSON with sorted keys: a jsonb column hands keys back in its own order. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

const hashOf = (value: unknown) => createHash("sha256").update(canonical(value)).digest("hex");

/** What identifies a post's imported content, whether read from a row or planned from the manifest. */
function postContent(v: {
  type: string;
  platforms: readonly string[];
  targetDate: Date | null;
  angle: string | null;
  hook: string | null;
  pillar: string | null;
  qaNotes: string | null;
  copy: unknown;
}) {
  return hashOf({
    type: v.type,
    platforms: [...v.platforms],
    targetDate: v.targetDate?.toISOString().slice(0, 10) ?? null,
    angle: v.angle,
    hook: v.hook,
    pillar: v.pillar,
    qaNotes: v.qaNotes,
    copy: v.copy,
  });
}

/** The client fields the import manages, as stored. */
function clientValues(row: {
  name: string;
  timezone: string;
  brandVoice: string;
  visualStyle: unknown;
  bannedWords: string[];
  enabledPlatforms: string[];
  website: string | null;
  discovery: unknown;
}): Record<string, unknown> {
  return {
    name: row.name,
    timezone: row.timezone,
    brandVoice: row.brandVoice,
    visualStyle: VisualStyleTokens.parse(row.visualStyle),
    bannedWords: row.bannedWords,
    enabledPlatforms: row.enabledPlatforms,
    website: row.website,
    discovery: row.discovery === null ? null : ClientDiscovery.parse(row.discovery),
  };
}

async function readState(
  prisma: DbClient,
  clientId: string,
): Promise<{ state: ImportState; prior: boolean; hasState: boolean }> {
  const rows = await prisma.auditLog.findMany({
    where: { action: "client.import", entityType: "Client", entityId: clientId },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { data: true },
  });
  for (const row of rows) {
    const state = (row.data as { state?: Partial<ImportState> } | null)?.state;
    if (state) {
      return {
        prior: true,
        hasState: true,
        state: {
          client: state.client ?? {},
          posts: state.posts ?? {},
          campaigns: state.campaigns ?? {},
        },
      };
    }
  }
  return {
    prior: rows.length > 0,
    hasState: false,
    state: { client: {}, posts: {}, campaigns: {} },
  };
}

export async function importClient(
  ctx: ImportContext,
  manifest: ImportManifest,
  options: ImportOptions,
): Promise<ImportReport> {
  const { prisma, storage } = ctx;
  const write = !options.dryRun;
  const at = (file: string) => resolveManifestPath(options.manifestDir, manifest.baseDir, file);
  const say = (verb: string, what: string) =>
    ctx.log(`${options.dryRun ? "[dry-run] would " : ""}${verb} ${what}`);
  const report: ImportReport = {
    dryRun: options.dryRun,
    clientId: null,
    client: "unchanged",
    logo: "none",
    skill: "none",
    campaigns: tally(),
    posts: tally(),
    assets: tally(),
    uploads: tally(),
    skipped: [],
  };
  const leave = (tallyOf: Tally | null, line: string) => {
    if (tallyOf) tallyOf.skipped += 1;
    report.skipped.push(line);
    ctx.log(`skip ${line}`);
  };

  // ── 0. Everything must be readable, and inside the base folder, before anything is written.
  const root = manifestRoot(manifest, options.manifestDir);
  const rootReal = await realpath(root).catch(() => root);
  const inside = (file: string, base: string) => file === base || file.startsWith(base + path.sep);
  const fileProblems: string[] = [];
  for (const entry of manifestFiles(manifest, options.manifestDir)) {
    const exempt = entry.logo && entry.explicit;
    if (!exempt && !inside(entry.file, root)) {
      fileProblems.push(`${entry.file} is outside the base folder ${root}`);
      continue;
    }
    const info = await stat(entry.file).catch(() => null);
    if (!info?.isFile()) {
      fileProblems.push(`${entry.file} is missing`);
      continue;
    }
    if (!exempt && !inside(await realpath(entry.file), rootReal)) {
      fileProblems.push(`${entry.file} points outside the base folder ${root}`);
    }
    if (entry.logo) {
      const meta = await sharp(entry.file)
        .metadata()
        .catch(() => null);
      if (!meta?.width) fileProblems.push(`${entry.file}: the logo must be an image`);
    }
  }
  if (fileProblems.length > 0) {
    throw new Error(
      `Nothing was written. Problems with the manifest's files:\n${fileProblems.join("\n")}`,
    );
  }

  // ── 1. The client: read it, then plan everything before the first write.
  const spec = manifest.client;
  const existing = await prisma.client.findUnique({ where: { slug: spec.slug } });
  if (existing && !options.existing) {
    throw new Error(
      `A client with the slug "${spec.slug}" already exists. Pass --existing to update it (a re-run does).`,
    );
  }
  if (!existing && options.existing) {
    throw new Error(
      `There is no client with the slug "${spec.slug}" to update: drop --existing to create it.`,
    );
  }
  if (existing?.archivedAt)
    throw new Error(`Client "${spec.slug}" is archived; unarchive it first`);
  if (!existing && !spec.name)
    throw new Error(`Client "${spec.slug}" doesn't exist yet: the manifest needs its name`);

  const effectivePlatforms: Platform[] =
    spec.enabledPlatforms ??
    existing?.enabledPlatforms ??
    CreateClientRequest.parse({ name: "x" }).enabledPlatforms;
  const effectiveBanned = spec.bannedWords ?? existing?.bannedWords ?? [];
  let clientId: string | null = existing?.id ?? null;
  const remembered = clientId
    ? await readState(prisma, clientId)
    : {
        state: { client: {}, posts: {}, campaigns: {} },
        prior: false,
        hasState: false,
      };
  const oldState = remembered.state;
  const newState: ImportState = {
    client: { ...oldState.client },
    posts: { ...oldState.posts },
    campaigns: { ...oldState.campaigns },
  };

  const plans: PlannedPost[] = [];
  const problems: string[] = [];

  // Campaigns: found by a stable id (or, for the first version's rows, by name among those that
  // hold imported posts). A campaign of that name the import didn't create is never adopted.
  const campaignRows = new Map<
    string,
    { id: string | null; row: Prisma.CampaignGetPayload<object> | null }
  >();
  for (const campaign of manifest.campaigns) {
    const id = clientId ? stableId("campaign", clientId, campaign.name) : null;
    let row = id ? await prisma.campaign.findUnique({ where: { id } }) : null;
    if (!row && clientId) {
      row = await prisma.campaign.findFirst({
        where: { clientId, name: campaign.name, posts: { some: { id: { startsWith: "imp" } } } },
        orderBy: { createdAt: "asc" },
      });
    }
    if (!row && clientId) {
      const clash = await prisma.campaign.findFirst({ where: { clientId, name: campaign.name } });
      if (clash) {
        problems.push(
          `Campaign "${campaign.name}" already exists and the import didn't create it: rename it in the manifest`,
        );
      }
    }
    campaignRows.set(campaign.name, { id: row?.id ?? id, row });
  }

  // Posts: probe, hash, build and validate every post's copy.
  for (const campaign of manifest.campaigns) {
    for (const post of campaign.posts) {
      const unsupported = post.platforms.filter(
        (platform) => !effectivePlatforms.includes(platform),
      );
      if (unsupported.length > 0) {
        problems.push(
          `${campaign.name} / ${post.ref}: ${unsupported.join(", ")} isn't one of the client's platforms`,
        );
        continue;
      }
      const media: PlannedMedia[] = [];
      for (const item of post.media) {
        const file = at(item.file);
        media.push({
          key: item.file,
          file,
          ...(item.poster !== undefined && { poster: at(item.poster) }),
          info: await probeMedia(file, ctx.tools),
          sha256: await sha256File(file),
        });
      }
      const wantsVideo = post.type === "REEL" || post.type === "TIKTOK";
      if (media.some((item) => (item.info.kind === "VIDEO") !== wantsVideo)) {
        problems.push(
          `${campaign.name} / ${post.ref}: a ${post.type} post takes ${wantsVideo ? "a video" : "images"}`,
        );
        continue;
      }
      const copy = importedPostCopy({
        type: post.type,
        platforms: post.platforms,
        caption: post.caption,
        ...(post.platformCaptions !== undefined && { platformCaptions: post.platformCaptions }),
        hashtags: post.hashtags,
        ...(post.cta !== undefined && { cta: post.cta }),
        ...(post.altText !== undefined && { altText: post.altText }),
        ...(post.hook !== undefined && { hook: post.hook }),
        ...(post.onScreenText !== undefined && { onScreenText: post.onScreenText }),
        ...(post.slides !== undefined && { slides: post.slides }),
        durationSec: media[0]?.info.durationSec ?? null,
      });
      const rejection = editRejection(
        {
          ref: "p1",
          type: post.type,
          platforms: post.platforms,
          targetDate: dateOnly(post.targetDate),
          createdAt: ctx.now(),
          angle: post.angle ?? null,
          hook: hookOf(post),
          pillar: post.pillar ?? null,
          targetHookSec: null,
          minHookSec: null,
        },
        effectiveBanned,
        copy,
      );
      if (rejection) {
        problems.push(`${campaign.name} / ${post.ref}: ${rejection.message}`);
        continue;
      }
      plans.push({ campaignName: campaign.name, post, copy, media });
    }
  }

  // Uploads: type and size rules are the upload endpoint's own.
  const uploadPlans: {
    spec: ImportManifest["uploads"][number];
    file: string;
    mimeType: string;
    bytes: number;
  }[] = [];
  for (const upload of manifest.uploads) {
    const file = at(upload.file);
    const mimeType = mimeTypeOfFile(file);
    const { size } = await stat(file);
    const refusal = refuseUpload(upload.kind, mimeType, size, ctx.uploadMaxBytes);
    if (refusal) {
      leave(
        report.uploads,
        `${upload.file}: ${refusal.message} (${path.extname(file) || "no extension"} is not an allowed upload type)`,
      );
      continue;
    }
    uploadPlans.push({ spec: upload, file, mimeType, bytes: size });
  }
  if (problems.length > 0)
    throw new Error(`Nothing was written. Fix these first:\n${problems.join("\n")}`);

  // ── 2. The client row.
  if (!existing) {
    const input = CreateClientRequest.parse({
      name: spec.name,
      slug: spec.slug,
      ...(spec.timezone !== undefined && { timezone: spec.timezone }),
      ...(spec.brandVoice !== undefined && { brandVoice: spec.brandVoice }),
      ...(spec.visualStyle !== undefined && { visualStyle: spec.visualStyle }),
      ...(spec.bannedWords !== undefined && { bannedWords: spec.bannedWords }),
      ...(spec.enabledPlatforms !== undefined && { enabledPlatforms: spec.enabledPlatforms }),
      ...(spec.website !== undefined && { website: spec.website }),
      ...(spec.discovery !== undefined && { discovery: spec.discovery }),
    });
    say("create", `client ${spec.slug} (${input.name})`);
    report.client = "created";
    if (write) {
      const created = await createClient(prisma, input, ctx.actor);
      clientId = created.id;
      const row = await prisma.client.findUniqueOrThrow({ where: { id: created.id } });
      const values = clientValues(row);
      for (const key of [
        "name",
        "timezone",
        "brandVoice",
        "visualStyle",
        "bannedWords",
        "enabledPlatforms",
        "website",
        "discovery",
      ] as const) {
        const given =
          key === "name" || (spec as unknown as Record<string, unknown>)[key] !== undefined;
        if (given) newState.client[key] = values[key];
      }
    }
  } else {
    const current = clientValues(existing);
    const wanted: Record<string, unknown> = {
      name: spec.name,
      timezone: spec.timezone,
      brandVoice: spec.brandVoice,
      visualStyle: spec.visualStyle,
      bannedWords:
        spec.bannedWords === undefined ? undefined : normalizeBannedWords(spec.bannedWords),
      enabledPlatforms: spec.enabledPlatforms,
      website: spec.website,
      discovery: spec.discovery,
    };
    const patch: Record<string, unknown> = {};
    const changed: string[] = [];
    for (const [key, value] of Object.entries(wanted)) {
      if (value === undefined) continue;
      if (isDeepStrictEqual(current[key], value)) {
        newState.client[key] = value;
        continue;
      }
      const mine =
        key in oldState.client
          ? isDeepStrictEqual(oldState.client[key], current[key])
          : remembered.prior && !remembered.hasState;
      if (!mine) {
        leave(null, `client ${key}: changed in the app (or not set by the import), left as it is`);
        continue;
      }
      patch[key] = key === "visualStyle" || key === "discovery" ? json(value) : value;
      newState.client[key] = value;
      changed.push(key);
    }
    if (changed.length > 0) {
      say("update", `client ${spec.slug}: ${changed.join(", ")}`);
      report.client = "updated";
      if (write) {
        await prisma.$transaction(async (tx) => {
          await tx.client.update({
            where: { id: existing.id },
            data: patch,
          });
          await auditChange(
            tx,
            ctx.actor,
            "client.update",
            { type: "Client", id: existing.id },
            { fields: changed, via: "import" },
          );
        });
      }
    }
  }
  report.clientId = clientId;

  // ── 3. The logo, copied into the client's own storage (so isOwnLogoUrl accepts it).
  if (spec.logo) {
    const file = at(spec.logo);
    const sha = await sha256File(file);
    const ext = path.extname(file).slice(1).toLowerCase() || "png";
    const key = clientId
      ? assertStorageKey(`clients/${clientId}/assets/logo-${sha.slice(0, 12)}.${ext}`)
      : null;
    const url = key ? storage.publicUrl(key) : null;
    const current = existing?.logoUrl ?? null;
    if (key && url && current === url && (await storage.exists(key))) {
      report.logo = "unchanged";
    } else if (current !== null && !current.includes("/assets/logo-")) {
      leave(null, "logo: the client's logo was set in the app, left as it is");
      report.logo = "unchanged";
    } else {
      say("set", `the logo of ${clientId ?? "(new client)"} from ${spec.logo}`);
      report.logo = "set";
      if (write && key && url) {
        await storage.putFile(key, file, mimeTypeOfFile(file));
        await prisma.client.update({ where: { id: clientId! }, data: { logoUrl: url } });
      }
    }
  }

  // ── 4. The skill file: a new version only on top of one the import made.
  if (spec.skill) {
    const content = spec.skill.content ?? (await readFile(at(spec.skill.file!), "utf8"));
    const body = SaveClientSkillRequest.parse({ content, note: spec.skill.note });
    const latest = clientId
      ? await prisma.clientSkill.findFirst({ where: { clientId }, orderBy: { version: "desc" } })
      : null;
    if (latest?.content === body.content) {
      report.skill = "unchanged";
    } else if (latest && latest.note !== body.note) {
      leave(null, "skill file: a newer version was saved by a person, left as it is");
      report.skill = "unchanged";
    } else {
      say("save", `the skill file (${body.content.length} characters)`);
      report.skill = "saved";
      if (write) await saveClientSkill(prisma, clientId!, body, ctx.actor);
    }
  }

  // ── 5. Campaigns, posts, assets.
  const campaignIds = new Map<string, string | null>();
  for (const campaignSpec of manifest.campaigns) {
    const found = campaignRows.get(campaignSpec.name)!;
    const campaign = found.row;
    const campaignId: string | null =
      found.id ?? (clientId ? stableId("campaign", clientId, campaignSpec.name) : null);
    campaignIds.set(campaignSpec.name, campaign?.status === "ARCHIVED" ? null : campaignId);
    // The first version of the script wrote campaigns without their chat thread, and the API
    // needs the thread to list a campaign at all: such a campaign gets one on the next run.
    const threadMissing =
      campaign !== null &&
      campaign.status !== "ARCHIVED" &&
      (await prisma.chatThread.findUnique({
        where: { campaignId: campaign.id },
        select: { id: true },
      })) === null;
    if (!campaign) {
      say("create", `campaign "${campaignSpec.name}" (${campaignSpec.status})`);
      report.campaigns.created += 1;
      if (write) {
        await prisma.campaign.create({
          data: {
            id: campaignId!,
            clientId: clientId!,
            name: campaignSpec.name,
            status: campaignSpec.status,
            createdById: ctx.actor.id,
            briefLockedAt: ctx.now(),
            // Every campaign has its chat thread from birth, as the Brief makes it.
            thread: { create: {} },
          },
        });
        newState.campaigns[campaignId!] = campaignSpec.status;
      }
    } else if (campaign.status === "ARCHIVED") {
      leave(
        report.campaigns,
        `campaign "${campaignSpec.name}": archived in the app, its posts are left alone`,
      );
      continue;
    } else if (campaign.status === campaignSpec.status) {
      if (threadMissing) report.campaigns.updated += 1;
      else report.campaigns.unchanged += 1;
      newState.campaigns[campaign.id] = campaign.status;
    } else {
      const mine =
        ["ACTIVE", "COMPLETED"].includes(campaign.status) &&
        (newState.campaigns[campaign.id] === undefined ||
          newState.campaigns[campaign.id] === campaign.status);
      if (!mine) {
        leave(
          report.campaigns,
          `campaign "${campaignSpec.name}": status ${campaign.status} was set in the app, left as it is`,
        );
      } else {
        say(
          "update",
          `campaign "${campaignSpec.name}": status ${campaign.status} -> ${campaignSpec.status}`,
        );
        report.campaigns.updated += 1;
        if (write) {
          await prisma.campaign.update({
            where: { id: campaign.id },
            data: { status: campaignSpec.status },
          });
          newState.campaigns[campaign.id] = campaignSpec.status;
        }
      }
    }
    if (campaign && threadMissing) {
      say("repair", `campaign "${campaignSpec.name}": add the chat thread it was imported without`);
      // The API gives such a campaign its thread too when someone lists it (services/campaigns.ts):
      // one it added since the check above is the same repair, not a conflict.
      if (write) {
        await prisma.chatThread.createMany({
          data: [{ campaignId: campaign.id }],
          skipDuplicates: true,
        });
      }
    }

    for (const plan of plans.filter((candidate) => candidate.campaignName === campaignSpec.name)) {
      const spec = plan.post;
      const postId = campaignId ? stableId("post", campaignId, spec.ref) : null;
      const row = postId ? await prisma.post.findUnique({ where: { id: postId } }) : null;
      const fields = {
        type: spec.type,
        platforms: spec.platforms,
        targetDate: dateOnly(spec.targetDate),
        angle: spec.angle ?? null,
        hook: hookOf(spec),
        pillar: spec.pillar ?? null,
        qaNotes: spec.notes ?? null,
      };
      const planned = postContent({ ...fields, copy: plan.copy });
      /** Whether this run may touch the post's assets: it made the post, or the post is still the import's. */
      let managed = true;
      if (!row) {
        say(
          "create",
          `post ${spec.ref} (${spec.type}, ${spec.targetDate ?? "no date"}, ${spec.platforms.join("+")})`,
        );
        report.posts.created += 1;
        if (write) {
          const refs = await prisma.post.findMany({
            where: { campaignId: campaignId! },
            select: { ref: true },
          });
          const next =
            Math.max(0, ...refs.map((item) => Number(item.ref.replace(/^p/, "")) || 0)) + 1;
          await prisma.post.create({
            data: {
              id: postId!,
              campaignId: campaignId!,
              clientId: clientId!,
              ref: `p${next}`,
              status: "APPROVED",
              approvedAt: ctx.now(),
              copy: json(plan.copy),
              ...fields,
            },
          });
          newState.posts[postId!] = planned;
        }
      } else if (postContent(row) === planned) {
        report.posts.unchanged += 1;
        newState.posts[row.id] = planned;
      } else {
        const [rounds, variants] = await Promise.all([
          prisma.approvalRequest.count({ where: { postId: row.id } }),
          prisma.postVariant.count({ where: { postId: row.id } }),
        ]);
        const untouched =
          row.status === "APPROVED" &&
          row.humanEditCount === 0 &&
          row.revision === 0 &&
          rounds === 0 &&
          variants === 0;
        const recorded = newState.posts[row.id];
        const mine = recorded === undefined || recorded === postContent(row);
        if (!untouched || !mine) {
          managed = false;
          leave(
            report.posts,
            `post ${spec.ref}: ${untouched ? "its content was changed in the app" : "it has moved on in the app (status, edits, approval or variants)"}, left as it is`,
          );
        } else {
          say("update", `post ${spec.ref}`);
          report.posts.updated += 1;
          if (write) {
            await prisma.post.update({
              where: { id: row.id },
              data: { ...fields, copy: json(plan.copy) },
            });
            newState.posts[row.id] = planned;
          }
        }
      }
      if (!managed) continue;

      // Assets, by post and slot. The post's takes must all be the import's: a person's
      // regenerate (another provider) means the pictures are theirs now.
      const importAssets = postId
        ? await prisma.asset.findMany({ where: { postId, provider: "import" } })
        : [];
      const foreign = postId
        ? await prisma.asset.count({
            where: { postId, role: "SHOT", isCurrent: true, NOT: { provider: "import" } },
          })
        : 0;
      if (foreign > 0) {
        leave(
          report.assets,
          `post ${spec.ref}: a take was replaced in the app, its pictures are left as they are`,
        );
        continue;
      }
      const used = new Set<string>();
      const importOf = (asset: { params: unknown }) =>
        (asset.params as { import?: { path?: string; sha256?: string; slot?: number } } | null)
          ?.import ?? {};
      for (const [index, media] of plan.media.entries()) {
        const scene = spec.type === "REEL" || spec.type === "TIKTOK" ? 0 : null;
        const slideIndex = spec.type === "CAROUSEL" ? index : null;
        const match =
          importAssets.find(
            (asset) =>
              !used.has(asset.id) &&
              importOf(asset).sha256 === media.sha256 &&
              (importOf(asset).slot === index ||
                (importOf(asset).slot === undefined && importOf(asset).path === media.key)),
          ) ?? null;
        if (match) used.add(match.id);
        const assetId =
          match?.id ?? (postId ? stableId("asset", postId, `slot${index}`, media.sha256) : null);
        const key =
          clientId && assetId
            ? assetStorageKey({ clientId, assetId, mimeType: media.info.mimeType })
            : null;
        const posterKey =
          clientId && assetId && media.info.kind === "VIDEO"
            ? assetStorageKey({ clientId, assetId, mimeType: "image/jpeg", poster: true })
            : null;
        const shotParams = match?.params as { shot?: { slideIndex?: number | null } } | null;
        const intact =
          match !== null &&
          match.status === "READY" &&
          match.isCurrent &&
          match.postId === postId &&
          match.kind === media.info.kind &&
          match.shotId === `s${index + 1}` &&
          match.sceneIndex === scene &&
          (shotParams?.shot?.slideIndex ?? null) === slideIndex &&
          importOf(match).slot === index &&
          key !== null &&
          (await storage.exists(key)) &&
          (posterKey === null || (await storage.exists(posterKey)));
        if (intact) {
          report.assets.unchanged += 1;
          continue;
        }
        say(
          match ? "update" : "create",
          `asset ${media.key} (${media.info.kind}, ${media.info.width}x${media.info.height}) for post ${spec.ref}, slot ${index}`,
        );
        report.assets[match ? "updated" : "created"] += 1;
        if (!write) continue;

        const shot = Shot.parse({
          shotId: `s${index + 1}`,
          sceneIndex: scene,
          slideIndex,
          kind: media.info.kind,
          aspectRatio: aspectOf(media.info.width, media.info.height),
          durationSec: media.info.durationSec,
          prompt: `Imported: ${path.basename(media.file)}`,
          negativePrompt: "",
          cameraNote: "",
          seed: null,
          referenceIds: [],
        });
        const { url } = await storage.putFile(key!, media.file, media.info.mimeType);
        let posterUrl: string | null = null;
        if (posterKey) {
          const bytes = await posterBytes(media.file, media.poster, ctx.tools);
          posterUrl = (await storage.put(posterKey, bytes, "image/jpeg")).url;
        }
        const data = {
          clientId: clientId!,
          campaignId: campaignId!,
          postId: postId!,
          role: "SHOT" as const,
          rootAssetId: assetId!,
          version: 1,
          isCurrent: true,
          kind: media.info.kind,
          status: "READY" as const,
          provider: "import",
          prompt: shot.prompt,
          params: json({ shot, import: { path: media.key, sha256: media.sha256, slot: index } }),
          shotId: shot.shotId,
          sceneIndex: shot.sceneIndex,
          storageKey: key!,
          url,
          posterUrl,
          mimeType: media.info.mimeType,
          width: media.info.width,
          height: media.info.height,
          durationSec: media.info.durationSec,
          bytes: media.info.bytes,
        };
        await prisma.asset.upsert({
          where: { id: assetId! },
          create: { id: assetId!, ...data, createdById: ctx.actor.id },
          update: data,
        });
        used.add(assetId!);
      }
      // Takes the manifest no longer has: retired, not deleted.
      for (const stale of importAssets.filter((asset) => !used.has(asset.id) && asset.isCurrent)) {
        say(
          "retire",
          `asset ${importOf(stale).path ?? stale.id} of post ${spec.ref} (no longer in the manifest)`,
        );
        report.assets.updated += 1;
        if (write)
          await prisma.asset.update({ where: { id: stale.id }, data: { isCurrent: false } });
      }
    }
  }

  // ── 6. Private uploads (the Footage shelf). Only the file is repaired: what a person did to
  // the entry (a note, taking it off the shelf) stays.
  for (const plan of uploadPlans) {
    const uploadId = clientId ? stableId("upload", clientId, plan.spec.file) : null;
    const row = uploadId ? await prisma.upload.findUnique({ where: { id: uploadId } }) : null;
    const campaignId = plan.spec.campaign ? (campaignIds.get(plan.spec.campaign) ?? null) : null;
    if (
      plan.spec.campaign &&
      campaignId === null &&
      campaignRows.get(plan.spec.campaign)?.row?.status === "ARCHIVED"
    ) {
      leave(report.uploads, `${plan.spec.file}: its campaign is archived in the app, left alone`);
      continue;
    }
    if (row?.archivedAt) {
      leave(report.uploads, `${plan.spec.file}: taken off the shelf in the app, left alone`);
      continue;
    }
    const key =
      row?.storageKey ??
      (clientId && uploadId
        ? uploadStorageKey({
            clientId,
            uploadId,
            mimeType: plan.mimeType,
            random: randomBytes(16).toString("hex"),
          })
        : null);
    const intact =
      row !== null &&
      row.status === "READY" &&
      Number(row.bytes) === plan.bytes &&
      key !== null &&
      (await uploadObjectExists(storage, key));
    if (intact) {
      report.uploads.unchanged += 1;
      continue;
    }
    say(
      row ? "update" : "create",
      `upload ${plan.spec.file} (${plan.spec.kind}, ${plan.mimeType})`,
    );
    report.uploads[row ? "updated" : "created"] += 1;
    if (!write) continue;
    const { url } = await putFootageFile(storage, key!, plan.file, plan.mimeType);
    const data = {
      status: "READY" as const,
      mimeType: plan.mimeType,
      bytes: BigInt(plan.bytes),
      storageKey: key!,
      url,
      error: null,
    };
    await prisma.upload.upsert({
      where: { id: uploadId! },
      create: {
        id: uploadId!,
        clientId: clientId!,
        campaignId,
        kind: plan.spec.kind,
        fileName: path.basename(plan.file),
        note: plan.spec.note,
        createdById: ctx.actor.id,
        ...data,
      },
      update: data,
    });
  }

  // ── 7. One audit row for a run that changed something, carrying what the import now remembers.
  const changed = [report.campaigns, report.posts, report.assets, report.uploads].some(
    (t) => t.created + t.updated > 0,
  );
  const stateChanged = !isDeepStrictEqual(oldState, newState);
  if (
    write &&
    clientId &&
    (changed ||
      stateChanged ||
      report.client !== "unchanged" ||
      report.skill === "saved" ||
      report.logo === "set")
  ) {
    await recordAudit(prisma, {
      actorId: ctx.actor.id,
      ip: null,
      action: "client.import",
      entityType: "Client",
      entityId: clientId,
      data: {
        campaigns: { ...report.campaigns },
        posts: { ...report.posts },
        assets: { ...report.assets },
        uploads: { ...report.uploads },
        state: json(newState) as Prisma.InputJsonObject,
      },
    });
  }
  return report;
}

/** Whether a private upload's file is there (private space first, else the public one). */
async function uploadObjectExists(storage: Storage, key: string): Promise<boolean> {
  return (await statFootage(storage, key)) !== null;
}
