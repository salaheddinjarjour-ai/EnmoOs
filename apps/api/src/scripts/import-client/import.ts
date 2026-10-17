import { randomBytes } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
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
import { recordAudit } from "../../services/audit";
import { currentSkillContent, saveClientSkill } from "../../services/client-skill";
import {
  auditChange,
  createClient,
  normalizeBannedWords,
  type Actor,
} from "../../services/clients";
import { editRejection } from "../../services/posts";
import { hookOf, importedPostCopy } from "./copy";
import { type ImportManifest, manifestFiles, resolveManifestPath } from "./manifest";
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
 * Idempotent: every row is found by a key taken from the manifest, never created twice, and
 * updated only when a field differs.
 *   client     by slug                     campaign  by name within the client
 *   post       by its manifest `ref`       asset     by the post and the file's manifest path
 *   upload     by the client and the file's manifest path
 * Posts, assets and uploads get stable ids made from those keys, so a re-run finds them again.
 * No PublishJob is ever made: a SCHEDULED job would be picked up by the publish tick.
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
  /** What was left out and why. */
  skipped: string[];
}

const tally = (): Tally => ({ created: 0, updated: 0, unchanged: 0, skipped: 0 });

/** A post's files, probed and hashed before anything is written. */
interface PlannedMedia {
  /** The path as written in the manifest: the file's key. */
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

  // ── 0. Everything must be readable before anything is written.
  const missing: string[] = [];
  for (const file of manifestFiles(manifest, options.manifestDir)) {
    const info = await stat(file).catch(() => null);
    if (!info?.isFile()) missing.push(file);
  }
  if (missing.length > 0)
    throw new Error(`These files from the manifest are missing:\n${missing.join("\n")}`);

  // ── 1. The client: read it, then plan every post before the first write.
  const spec = manifest.client;
  const existing = await prisma.client.findUnique({ where: { slug: spec.slug } });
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

  // ── 1b. Plan the posts: probe, hash, build and validate every post's copy before writing any.
  const plans: PlannedPost[] = [];
  const problems: string[] = [];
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
      const line = `${upload.file}: ${refusal.message} (${path.extname(file) || "no extension"} is not an allowed upload type)`;
      report.skipped.push(line);
      report.uploads.skipped += 1;
      ctx.log(`skip upload ${line}`);
      continue;
    }
    uploadPlans.push({ spec: upload, file, mimeType, bytes: size });
  }
  if (problems.length > 0)
    throw new Error(`Nothing was written. Fix these first:\n${problems.join("\n")}`);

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
    if (write) clientId = (await createClient(prisma, input, ctx.actor)).id;
  } else {
    const patch: Prisma.ClientUpdateInput = {};
    const changed: string[] = [];
    const set = <K extends keyof Prisma.ClientUpdateInput>(
      field: K,
      value: Prisma.ClientUpdateInput[K],
    ) => {
      patch[field] = value;
      changed.push(field);
    };
    if (spec.name !== undefined && spec.name !== existing.name) set("name", spec.name);
    if (spec.timezone !== undefined && spec.timezone !== existing.timezone)
      set("timezone", spec.timezone);
    if (spec.brandVoice !== undefined && spec.brandVoice !== existing.brandVoice)
      set("brandVoice", spec.brandVoice);
    if (
      spec.visualStyle !== undefined &&
      !isDeepStrictEqual(VisualStyleTokens.parse(existing.visualStyle), spec.visualStyle)
    ) {
      set("visualStyle", json(spec.visualStyle));
    }
    if (spec.bannedWords !== undefined) {
      const words = normalizeBannedWords(spec.bannedWords);
      if (!isDeepStrictEqual(words, existing.bannedWords)) set("bannedWords", words);
    }
    if (
      spec.enabledPlatforms !== undefined &&
      !isDeepStrictEqual(spec.enabledPlatforms, existing.enabledPlatforms)
    ) {
      set("enabledPlatforms", spec.enabledPlatforms);
    }
    if (spec.website !== undefined && spec.website !== existing.website)
      set("website", spec.website);
    if (
      spec.discovery !== undefined &&
      !isDeepStrictEqual(
        existing.discovery === null ? null : ClientDiscovery.parse(existing.discovery),
        spec.discovery,
      )
    ) {
      set("discovery", json(spec.discovery));
    }
    if (changed.length > 0) {
      say("update", `client ${spec.slug}: ${changed.join(", ")}`);
      report.client = "updated";
      if (write) {
        await prisma.$transaction(async (tx) => {
          await tx.client.update({ where: { id: existing.id }, data: patch });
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

  // ── 2. The logo, copied into the client's own storage (so isOwnLogoUrl accepts it).
  if (spec.logo) {
    const file = at(spec.logo);
    const sha = await sha256File(file);
    const ext = path.extname(file).slice(1).toLowerCase() || "png";
    const idPart = clientId ?? "(new client)";
    const key = clientId
      ? assertStorageKey(`clients/${clientId}/assets/logo-${sha.slice(0, 12)}.${ext}`)
      : null;
    const url = key ? storage.publicUrl(key) : null;
    const current = existing?.logoUrl ?? null;
    if (key && url && current === url && (await storage.exists(key))) {
      report.logo = "unchanged";
    } else {
      say("set", `the logo of ${idPart} from ${spec.logo}`);
      report.logo = "set";
      if (write && key && url) {
        await storage.putFile(key, file, mimeTypeOfFile(file));
        await prisma.client.update({ where: { id: clientId! }, data: { logoUrl: url } });
      }
    }
  }

  // ── 3. The skill file.
  if (spec.skill) {
    const content = spec.skill.content ?? (await readFile(at(spec.skill.file!), "utf8"));
    const body = SaveClientSkillRequest.parse({ content, note: spec.skill.note });
    const current = clientId ? await currentSkillContent(prisma, clientId) : null;
    if (current === body.content) {
      report.skill = "unchanged";
    } else {
      say("save", `the skill file (${body.content.length} characters)`);
      report.skill = "saved";
      if (write) await saveClientSkill(prisma, clientId!, body, ctx.actor);
    }
  }

  // ── 5. Campaigns, posts, assets.
  for (const campaignSpec of manifest.campaigns) {
    const campaign = clientId
      ? await prisma.campaign.findFirst({
          where: { clientId, name: campaignSpec.name, status: { not: "ARCHIVED" } },
          orderBy: { createdAt: "asc" },
        })
      : null;
    let campaignId: string | null = campaign?.id ?? null;
    if (!campaign) {
      say("create", `campaign "${campaignSpec.name}" (${campaignSpec.status})`);
      report.campaigns.created += 1;
      if (write) {
        campaignId = (
          await prisma.campaign.create({
            data: {
              clientId: clientId!,
              name: campaignSpec.name,
              status: campaignSpec.status,
              createdById: ctx.actor.id,
              briefLockedAt: ctx.now(),
            },
          })
        ).id;
      }
    } else if (campaign.status !== campaignSpec.status) {
      say(
        "update",
        `campaign "${campaignSpec.name}": status ${campaign.status} -> ${campaignSpec.status}`,
      );
      report.campaigns.updated += 1;
      if (write)
        await prisma.campaign.update({
          where: { id: campaign.id },
          data: { status: campaignSpec.status },
        });
    } else {
      report.campaigns.unchanged += 1;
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
        }
      } else {
        const same =
          row.type === fields.type &&
          isDeepStrictEqual(row.platforms, fields.platforms) &&
          row.targetDate?.getTime() === fields.targetDate?.getTime() &&
          row.angle === fields.angle &&
          row.hook === fields.hook &&
          row.pillar === fields.pillar &&
          row.qaNotes === fields.qaNotes &&
          isDeepStrictEqual(row.copy, plan.copy);
        if (same) {
          report.posts.unchanged += 1;
        } else {
          say("update", `post ${spec.ref}`);
          report.posts.updated += 1;
          if (write) {
            await prisma.post.update({
              where: { id: row.id },
              data: { ...fields, copy: json(plan.copy) },
            });
          }
        }
      }

      for (const [index, media] of plan.media.entries()) {
        const assetId = postId ? stableId("asset", postId, media.key) : null;
        const asset = assetId ? await prisma.asset.findUnique({ where: { id: assetId } }) : null;
        const key =
          clientId && assetId
            ? assetStorageKey({ clientId, assetId, mimeType: media.info.mimeType })
            : null;
        const posterKey =
          clientId && assetId && media.info.kind === "VIDEO"
            ? assetStorageKey({ clientId, assetId, mimeType: "image/jpeg", poster: true })
            : null;
        const stored = asset?.params as { import?: { sha256?: string } } | null;
        const intact =
          asset !== null &&
          stored?.import?.sha256 === media.sha256 &&
          asset.status === "READY" &&
          asset.postId === postId &&
          key !== null &&
          (await storage.exists(key)) &&
          (posterKey === null || (await storage.exists(posterKey)));
        if (intact) {
          report.assets.unchanged += 1;
          continue;
        }
        say(
          asset ? "update" : "create",
          `asset ${media.key} (${media.info.kind}, ${media.info.width}x${media.info.height}) for post ${spec.ref}`,
        );
        report.assets[asset ? "updated" : "created"] += 1;
        if (!write) continue;

        const slide = spec.type === "CAROUSEL";
        const shot = Shot.parse({
          shotId: `s${index + 1}`,
          sceneIndex: slide ? null : 0,
          slideIndex: slide ? index : null,
          kind: media.info.kind,
          aspectRatio: aspectOf(media.info.width, media.info.height),
          durationSec: media.info.durationSec,
          prompt: `Imported: ${path.basename(media.file)}`,
          negativePrompt: "",
          cameraNote: "",
          seed: null,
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
          params: json({ shot, import: { path: media.key, sha256: media.sha256 } }),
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
      }
    }
  }

  // ── 6. Private uploads (the Footage shelf).
  for (const plan of uploadPlans) {
    const uploadId = clientId ? stableId("upload", clientId, plan.spec.file) : null;
    const row = uploadId ? await prisma.upload.findUnique({ where: { id: uploadId } }) : null;
    const campaignId =
      plan.spec.campaign && clientId
        ? ((
            await prisma.campaign.findFirst({
              where: { clientId, name: plan.spec.campaign, status: { not: "ARCHIVED" } },
              select: { id: true },
            })
          )?.id ?? null)
        : null;
    const fileName = path.basename(plan.file);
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
    const sameFields =
      row !== null &&
      row.kind === plan.spec.kind &&
      row.note === plan.spec.note &&
      row.fileName === fileName &&
      row.campaignId === campaignId;
    if (intact && sameFields) {
      report.uploads.unchanged += 1;
      continue;
    }
    say(
      row ? "update" : "create",
      `upload ${plan.spec.file} (${plan.spec.kind}, ${plan.mimeType})`,
    );
    report.uploads[row ? "updated" : "created"] += 1;
    if (!write) continue;
    let url = row?.url ?? null;
    if (!intact) {
      ({ url } = await putFootageFile(storage, key!, plan.file, plan.mimeType));
    }
    const data = {
      clientId: clientId!,
      campaignId,
      kind: plan.spec.kind,
      status: "READY" as const,
      fileName,
      mimeType: plan.mimeType,
      bytes: BigInt(plan.bytes),
      storageKey: key!,
      url,
      note: plan.spec.note,
      error: null,
    };
    await prisma.upload.upsert({
      where: { id: uploadId! },
      create: { id: uploadId!, ...data, createdById: ctx.actor.id },
      update: data,
    });
  }

  // ── 7. One audit row for a run that changed something.
  const changed = [report.campaigns, report.posts, report.assets, report.uploads].some(
    (t) => t.created + t.updated > 0,
  );
  if (
    write &&
    clientId &&
    (changed || report.client !== "unchanged" || report.skill === "saved" || report.logo === "set")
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
      },
    });
  }
  return report;
}

/** Whether a private upload's file is there (private space first, else the public one). */
async function uploadObjectExists(storage: Storage, key: string): Promise<boolean> {
  return (await statFootage(storage, key)) !== null;
}
