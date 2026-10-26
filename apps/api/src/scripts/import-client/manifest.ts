import path from "node:path";
import {
  BannedWords,
  BrandVoice,
  ClientDiscovery,
  ClientName,
  EnabledPlatforms,
  HttpsUrl,
  Platform,
  PostType,
  SKILL_MAX_CHARS,
  Slug,
  TimeZone,
  VisualStyleTokens,
} from "@enmo/shared";
import { z } from "zod";

/*
 * The import manifest: one JSON file describing one client and the work already done for it.
 * Paths are relative to the manifest's own folder (or to `baseDir`) unless absolute. Everything is
 * validated here, before the importer touches the database or the storage.
 */

/** Campaign statuses an import may use: delivered work is running or finished, never a draft. */
export const IMPORT_CAMPAIGN_STATUSES = ["ACTIVE", "COMPLETED"] as const;

/** A path inside the manifest; resolved against the base folder by resolveManifestPaths. */
const FilePath = z.string().trim().min(1).max(1024);

const Hashtags = z
  .union([z.string(), z.array(z.string())])
  .transform((value) =>
    (Array.isArray(value) ? value.join(" ") : value).split(/\s+/u).filter((tag) => tag !== ""),
  );

export const ManifestMedia = z.object({
  /** The delivered image or video. */
  file: FilePath,
  /** A video's poster (JPEG); without one the first frame is cut with ffmpeg. */
  poster: FilePath.optional(),
});
export type ManifestMedia = z.infer<typeof ManifestMedia>;

export const ManifestSlide = z.object({
  headline: z.string().trim().min(1).max(200),
  body: z.string().trim().max(2000).default(""),
});

export const ManifestPost = z.object({
  /** Stable key of the post inside its campaign: never reuse or rename it once imported. */
  ref: z.string().trim().min(1).max(60),
  type: PostType,
  platforms: EnabledPlatforms,
  /** YYYY-MM-DD, the day the content calendar plans it for. */
  targetDate: z.iso.date().nullable().default(null),
  /** What the post is about, one line (shown as its angle). */
  angle: z.string().trim().max(300).optional(),
  pillar: z.string().trim().max(120).optional(),
  /** The line a video opens on; defaults to the caption's first line. */
  hook: z.string().trim().max(300).optional(),
  caption: z.string().trim().min(1).max(2200),
  /** Captions that differ per platform; the others get `caption`. */
  platformCaptions: z.partialRecord(Platform, z.string().trim().min(1).max(2200)).optional(),
  hashtags: Hashtags.default([]),
  cta: z.string().trim().max(300).optional(),
  altText: z.string().trim().max(500).optional(),
  /** STATIC and STORY: the words on the image; defaults to the hook. */
  onScreenText: z.string().trim().max(500).optional(),
  /** CAROUSEL: one entry per slide, in order. */
  slides: z.array(ManifestSlide).max(10).optional(),
  /** Free text kept with the post (qaNotes): e.g. a caption for a channel EnmoOS has no platform for. */
  notes: z.string().trim().max(5000).optional(),
  /** The files, in order: one for a reel, post or story; one per slide for a carousel. */
  media: z.array(ManifestMedia).min(1).max(10),
});
export type ManifestPost = z.infer<typeof ManifestPost>;

export const ManifestCampaign = z.object({
  /** The campaign is found by this name within the client. */
  name: z.string().trim().min(1).max(200),
  status: z.enum(IMPORT_CAMPAIGN_STATUSES).default("ACTIVE"),
  posts: z.array(ManifestPost).max(300).default([]),
});
export type ManifestCampaign = z.infer<typeof ManifestCampaign>;

export const ManifestUpload = z.object({
  file: FilePath,
  /** The Footage shelf only: never FOOTAGE or VOICE_NOTE, which are transcribed. */
  kind: z.enum(["REFERENCE", "BRAND_FILE"]).default("REFERENCE"),
  note: z.string().trim().max(1000).default(""),
  /** Attach it to one of this manifest's campaigns, by name. */
  campaign: z.string().trim().min(1).optional(),
});
export type ManifestUpload = z.infer<typeof ManifestUpload>;

export const ManifestClient = z.object({
  slug: Slug,
  /** Required to create the client; an existing client keeps its name when omitted. */
  name: ClientName.optional(),
  timezone: TimeZone.optional(),
  brandVoice: BrandVoice.optional(),
  visualStyle: VisualStyleTokens.optional(),
  bannedWords: BannedWords.optional(),
  enabledPlatforms: EnabledPlatforms.optional(),
  website: HttpsUrl.nullable().optional(),
  /** An image copied into the client's own storage and set as its logo. */
  logo: FilePath.optional(),
  discovery: ClientDiscovery.optional(),
  /** The skill file (services, language rules, claims): markdown, inline or from a file. */
  skill: z
    .object({
      file: FilePath.optional(),
      content: z.string().max(SKILL_MAX_CHARS).optional(),
      note: z.string().trim().max(300).default("Imported from the delivery manifest"),
    })
    .refine((skill) => (skill.file === undefined) !== (skill.content === undefined), {
      message: "Give the skill either `file` or `content`",
    })
    .optional(),
});
export type ManifestClient = z.infer<typeof ManifestClient>;

export const ImportManifest = z
  .object({
    version: z.literal(1),
    /** Where relative paths start; defaults to the manifest's own folder. */
    baseDir: FilePath.optional(),
    client: ManifestClient,
    campaigns: z.array(ManifestCampaign).max(50).default([]),
    uploads: z.array(ManifestUpload).max(200).default([]),
  })
  .superRefine((manifest, ctx) => {
    const names = new Set<string>();
    manifest.campaigns.forEach((campaign, i) => {
      if (names.has(campaign.name)) {
        ctx.addIssue({
          code: "custom",
          path: ["campaigns", i, "name"],
          message: "Duplicate campaign name",
        });
      }
      names.add(campaign.name);
      const refs = new Set<string>();
      campaign.posts.forEach((post, j) => {
        if (refs.has(post.ref)) {
          ctx.addIssue({
            code: "custom",
            path: ["campaigns", i, "posts", j, "ref"],
            message: `Duplicate post ref "${post.ref}" in this campaign`,
          });
        }
        refs.add(post.ref);
        if (post.type === "CAROUSEL") {
          const slides = post.slides?.length ?? 0;
          if (slides !== post.media.length) {
            ctx.addIssue({
              code: "custom",
              path: ["campaigns", i, "posts", j, "slides"],
              message: `A carousel needs one slide text per image (${post.media.length} images, ${slides} slides)`,
            });
          }
        } else if (post.media.length !== 1) {
          ctx.addIssue({
            code: "custom",
            path: ["campaigns", i, "posts", j, "media"],
            message: `A ${post.type} post takes exactly one file`,
          });
        }
      });
    });
    manifest.uploads.forEach((upload, i) => {
      if (upload.campaign !== undefined && !names.has(upload.campaign)) {
        ctx.addIssue({
          code: "custom",
          path: ["uploads", i, "campaign"],
          message: `No campaign named "${upload.campaign}" in this manifest`,
        });
      }
    });
  });
export type ImportManifest = z.output<typeof ImportManifest>;

/** Parses manifest JSON text; throws one readable error listing every problem. */
export function parseManifest(text: string): ImportManifest {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new Error(
      `The manifest is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const parsed = ImportManifest.safeParse(json);
  if (!parsed.success)
    throw new Error(`The manifest is invalid:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

/** An absolute path for a manifest path: `baseDir` (itself relative to the manifest) is the root. */
export function resolveManifestPath(
  manifestDir: string,
  baseDir: string | undefined,
  file: string,
) {
  const root = baseDir === undefined ? manifestDir : path.resolve(manifestDir, baseDir);
  return path.resolve(root, file);
}

/** The folder every relative path of the manifest starts in, and may not leave. */
export function manifestRoot(manifest: Pick<ImportManifest, "baseDir">, manifestDir: string) {
  return manifest.baseDir === undefined ? manifestDir : path.resolve(manifestDir, manifest.baseDir);
}

export interface ManifestFile {
  /** Absolute. */
  file: string;
  /** The logo may be an explicit absolute path outside the base folder; nothing else may. */
  logo: boolean;
  /** Written as an absolute path in the manifest. */
  explicit: boolean;
}

/** Every file the manifest names, for the up-front checks (they exist, stay inside the base folder). */
export function manifestFiles(manifest: ImportManifest, manifestDir: string): ManifestFile[] {
  const at = (file: string) => resolveManifestPath(manifestDir, manifest.baseDir, file);
  const entry = (file: string, logo = false): ManifestFile => ({
    file: at(file),
    logo,
    explicit: path.isAbsolute(file),
  });
  const files: ManifestFile[] = [];
  if (manifest.client.logo) files.push(entry(manifest.client.logo, true));
  if (manifest.client.skill?.file) files.push(entry(manifest.client.skill.file));
  for (const campaign of manifest.campaigns) {
    for (const post of campaign.posts) {
      for (const media of post.media) {
        files.push(entry(media.file));
        if (media.poster) files.push(entry(media.poster));
      }
    }
  }
  for (const upload of manifest.uploads) files.push(entry(upload.file));
  return files;
}
