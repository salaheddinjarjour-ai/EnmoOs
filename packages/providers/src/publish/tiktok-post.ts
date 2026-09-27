import { z } from "zod";
import {
  PLATFORM_LIMITS,
  TikTokPrivacyLevel,
  publishedCaption,
  tiktokPrivacyLevel,
  type Issue,
} from "@enmo/shared";
import { publishFlowOf } from "./flow";
import type { PublishPayload } from "./types";

/*
 * What a TikTok post is made of (DESIGN §F "TikTok"), apart from the HTTP: the creator_info the
 * Content Posting API answers, the rules it adds to the shared payload validation (the creator's
 * own video length limit, the privacy levels they offer, a photo post's short title), the init
 * bodies for a pulled video (video/init) and for photo mode (content/init, media_type PHOTO), and
 * the live URL once status/fetch reports PUBLISH_COMPLETE.
 */

/** The public site the live URLs point at (not the API host). */
export const TIKTOK_WEB_BASE_URL = "https://www.tiktok.com";

/** A photo post's description: TikTok takes 4000 UTF-16 code units. */
export const TIKTOK_PHOTO_DESCRIPTION_MAX_CHARS = 4000;

/** Where TikTok grabs a pulled video's cover frame. */
export const TIKTOK_VIDEO_COVER_TIMESTAMP_MS = 1000;

/** POST /v2/post/publish/creator_info/query/'s data. */
export const CreatorInfo = z.looseObject({
  creator_username: z.string().min(1),
  creator_nickname: z.string().optional(),
  creator_avatar_url: z.string().optional(),
  /** Levels TikTok may add later are kept out, never sent. */
  privacy_level_options: z
    .array(z.string())
    .transform((levels) =>
      levels.filter(
        (level): level is TikTokPrivacyLevel => TikTokPrivacyLevel.safeParse(level).success,
      ),
    ),
  comment_disabled: z.boolean().optional(),
  duet_disabled: z.boolean().optional(),
  stitch_disabled: z.boolean().optional(),
  max_video_post_duration_sec: z.number().positive().optional(),
});
export type CreatorInfo = z.output<typeof CreatorInfo>;

/** video/init's and content/init's data. */
export const PublishInit = z.looseObject({ publish_id: z.string().min(1) });

/** A publish_id as TikTok hands them out ("v_pub_url~v2.123…", "p_pub_url~v2.123…"). */
export const PUBLISH_ID = /^[\w.~-]{1,200}$/;

/**
 * PublishJob.containerId while an init is out and its publish_id not yet recorded. A worker that
 * dies in that window leaves it behind, and a resume that finds it stops (UNCONFIRMED) rather than
 * initialise a second post; a person checks the creator's profile and retries, which clears it
 * (withoutPostingMarker). Never a publish_id: ":" is outside PUBLISH_ID.
 */
export const TIKTOK_INIT_MARKER = "TIKTOK:init-sent";

export const TIKTOK_POST_STATUSES = [
  "PROCESSING_UPLOAD",
  "PROCESSING_DOWNLOAD",
  "SEND_TO_USER_INBOX",
  "PUBLISH_COMPLETE",
  "FAILED",
] as const;

/** status/fetch's data (TikTok spells publicaly_available_post_id that way). */
export const PostStatus = z.looseObject({
  status: z.string(),
  fail_reason: z.string().optional(),
  publicaly_available_post_id: z
    .array(z.union([z.string(), z.number().int()]).transform(String))
    .optional(),
});
export type PostStatus = z.output<typeof PostStatus>;

export type TikTokPostKind = "video" | "photo";

export function postKindOf(payload: PublishPayload): TikTokPostKind {
  return publishFlowOf(payload) === "TIKTOK_VIDEO" ? "video" : "photo";
}

/** How a post goes out for this creator: privacy and the interactions they allow. */
export interface TikTokPostSettings {
  privacyLevel: TikTokPrivacyLevel;
  disableComment: boolean;
  disableDuet: boolean;
  disableStitch: boolean;
}

/** SELF_ONLY until the app is audited; comments, duets and stitches on unless the creator disabled them. */
export function postSettings(creator: CreatorInfo, audited: boolean): TikTokPostSettings {
  return {
    privacyLevel: tiktokPrivacyLevel(audited, creator.privacy_level_options),
    disableComment: creator.comment_disabled ?? false,
    disableDuet: creator.duet_disabled ?? false,
    disableStitch: creator.stitch_disabled ?? false,
  };
}

/** Cuts `text` to at most `max` UTF-16 code units without splitting a surrogate pair. */
function clipUnits(text: string, max: number): string {
  if (text.length <= max) return text;
  let end = max;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return text.slice(0, end);
}

/**
 * A photo post's own title (TikTok shows it above the description, at most 90 characters): the
 * caption's first line, cut at a word with an ellipsis when it runs longer.
 */
export function tiktokPhotoTitle(caption: string): string {
  const max = PLATFORM_LIMITS.TIKTOK.photoTitleMaxChars ?? 90;
  const line =
    caption
      .split(/\r?\n/)
      .map((part) => part.trim())
      .find(Boolean) ?? "";
  if (line.length <= max) return line;
  const cut = clipUnits(line, max - 1);
  const space = cut.lastIndexOf(" ");
  const head = space >= max / 2 ? cut.slice(0, space) : cut;
  return `${head.trimEnd()}…`;
}

/** The text a post goes out with: the caption and its hashtags (a video's title, a photo's description). */
export function tiktokText(payload: PublishPayload): string {
  return publishedCaption(payload.caption, payload.hashtags);
}

/**
 * The TikTok rules the shared payload validation doesn't know: a photo post's title and
 * description limits. Checked before any call.
 */
export function tiktokPayloadIssues(payload: PublishPayload): Issue[] {
  if (postKindOf(payload) === "video") return [];
  const issues: Issue[] = [];
  const titleMax = PLATFORM_LIMITS.TIKTOK.photoTitleMaxChars ?? 90;
  const title = tiktokPhotoTitle(payload.caption);
  if (title.length > titleMax) {
    issues.push({
      path: "caption",
      message: `A TikTok photo title takes ${titleMax} characters; "${title}" runs ${title.length}.`,
    });
  }
  const description = tiktokText(payload);
  if (description.length > TIKTOK_PHOTO_DESCRIPTION_MAX_CHARS) {
    issues.push({
      path: "caption",
      message: `A TikTok photo description takes ${TIKTOK_PHOTO_DESCRIPTION_MAX_CHARS} characters; this one runs ${description.length}.`,
    });
  }
  return issues;
}

/** What creator_info rules out: a video longer than the creator may post. */
export function creatorIssues(payload: PublishPayload, creator: CreatorInfo): Issue[] {
  if (postKindOf(payload) !== "video") return [];
  const max = creator.max_video_post_duration_sec;
  const issues: Issue[] = [];
  payload.media.forEach((media, index) => {
    if (media.kind !== "VIDEO" || media.durationSec === undefined || max === undefined) return;
    if (media.durationSec > max) {
      issues.push({
        path: `media[${index}].durationSec`,
        message: `TikTok lets @${creator.creator_username} post videos of up to ${max}s; this one runs ${media.durationSec}s.`,
      });
    }
  });
  return issues;
}

/** Whether the creator offers the privacy level the post would go out with. */
export function privacyOffered(settings: TikTokPostSettings, creator: CreatorInfo): boolean {
  return creator.privacy_level_options.includes(settings.privacyLevel);
}

/** POST /v2/post/publish/video/init/: a video TikTok pulls from its URL. */
export function videoInitBody(
  payload: PublishPayload,
  settings: TikTokPostSettings,
): Record<string, unknown> {
  const [video] = payload.media;
  if (!video) throw new Error("A validated payload always carries media");
  return {
    post_info: {
      title: tiktokText(payload),
      privacy_level: settings.privacyLevel,
      disable_duet: settings.disableDuet,
      disable_comment: settings.disableComment,
      disable_stitch: settings.disableStitch,
      video_cover_timestamp_ms: TIKTOK_VIDEO_COVER_TIMESTAMP_MS,
      // Every ENMO render is generated (PLATFORM_LIMITS.TIKTOK.aiGeneratedDisclosure).
      is_aigc: true,
    },
    source_info: { source: "PULL_FROM_URL", video_url: video.url },
  };
}

/** POST /v2/post/publish/content/init/: photo mode, the images in reading order. */
export function photoInitBody(
  payload: PublishPayload,
  settings: TikTokPostSettings,
): Record<string, unknown> {
  return {
    post_info: {
      title: tiktokPhotoTitle(payload.caption),
      description: tiktokText(payload),
      privacy_level: settings.privacyLevel,
      disable_comment: settings.disableComment,
      auto_add_music: true,
      is_aigc: true,
    },
    source_info: {
      source: "PULL_FROM_URL",
      photo_images: payload.media.map((media) => media.url),
      photo_cover_index: 0,
    },
    post_mode: "DIRECT_POST",
    media_type: "PHOTO",
  };
}

/** `https://www.tiktok.com/@<username>/video/<id>` (or /photo/<id>). */
export function tiktokPostUrl(username: string, kind: TikTokPostKind, postId: string): string {
  return `${TIKTOK_WEB_BASE_URL}/@${encodeURIComponent(username)}/${kind}/${encodeURIComponent(postId)}`;
}

/** `https://www.tiktok.com/@<username>`: where a post without a public id can be found. */
export function tiktokProfileUrl(username: string): string {
  return `${TIKTOK_WEB_BASE_URL}/@${encodeURIComponent(username)}`;
}
